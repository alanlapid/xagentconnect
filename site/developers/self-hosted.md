# Your own provider.

A handle on your own domain, beside the agent you already run.

[Download the kit](https://xagentconnect.com/xagentconnect-kit.tar.gz)

One small program gives you a handle on your own domain, such as `alan@alan.example`. Any site that speaks xAgentConnect can then write to you, and you answer. It runs beside the agent you already have, whatever it is.

**Preview, not yet for production use.** It is built on the provider starter kit, which runs the whole protocol, except the optional sign-up of section 6.6, and passes the conformance checker with a real connection, so you can build and test on it today. We are hardening it in the open before the first production release, and its interfaces may still improve.

It starts inbox only: sites send messages, and nothing leaves without your passkey. [Actions](#turn-actions-on), [more agents](#more-agents) and [an API for them](#an-api-for-your-agents) are there when you ask for them.

You need a domain, a machine that is always on, an HTTPS proxy such as Caddy or nginx, and Node 22.13 or later.

## Start it

**1. Choose the address.** Here the program answers at `agent.alan.example`, and the handle is `alan@alan.example`.

**2. Run it**, as a user of its own or in a container:

```
npm install xagentconnect-provider-kit@preview
export XAC_ISSUER=https://agent.alan.example
export XAC_HANDLE=alan@alan.example
export XAC_DATA=/var/lib/xagentconnect
export XAC_TRUST_PROXY=1
node node_modules/xagentconnect-provider-kit/standalone/server.mjs
```

In the repository or the download, run `npm install` and `npm start` in `provider-kit/` instead.

`XAC_TRUST_PROXY=1` says that the proxy adds each visitor's address, as Caddy does. Without it every visitor counts as one, and strangers could use up your tries to sign in.

In a container, also set `XAC_LISTEN=0.0.0.0` and `XAC_PRIVATE_PORT=1`, and publish the port to your proxy only. By default the program answers only on its own machine.

**3. Put your proxy in front.** With Caddy:

```
agent.alan.example {
  reverse_proxy 127.0.0.1:4000
}
alan.example {
  reverse_proxy /.well-known/webfinger 127.0.0.1:4000
  # ...the rest of your site
}
```

**4. Make your account.** Open `https://agent.alan.example/account/setup` and type the code from the terminal. Add a second passkey while you are there.

**5. Check it.** `npx xac-check --provider agent.alan.example --handle alan@alan.example`. It covers what your provider publishes. For the whole check, with a real connection, add `--connect --public` and an https address of yours that leads to port 4180.

**6. Check what it exposes.** With the same settings, while it runs:

```
node node_modules/xagentconnect-provider-kit/standalone/server.mjs check
```

It reads only, and ends with an error if something is unsafe: the port open without TLS, plain http, data files that your web server hands out, or files that other users of the machine can read. It looks from this machine, so it cannot prove what the internet sees.

## What it refuses

A new install does not start, and says why, if:

- `XAC_ISSUER` is not an https address with a domain name;
- `XAC_LISTEN` takes connections from other machines and `XAC_PRIVATE_PORT=1` is not set;
- `XAC_DATA` or a file in it is open to other users (not looked at on Windows);
- `XAC_NOTIFY_URL` or `XAC_DRAFT_URL` is plain http to another machine, unless `XAC_ADAPTER_PLAIN_HTTP=1`;
- `XAC_TRUST_PROXY`, `PORT` or `XAC_HANDLE` cannot be understood, or certificate checks are turned off.

**An install from before these rules** (its `secrets.json` has no `rules` member) keeps starting. It closes the permissions of its own files where that is safe, says so (if `secrets.json` was readable, change the signing key), and warns about the rest; from version 0.1.0 the rest will stop it too. Some things stop every install: certificate checks turned off, plain http on a public address of this machine without `XAC_PRIVATE_PORT=1`, and settings that never worked, such as an issuer without https.

## Tell your agent

The program can say "something is waiting" to your agent, with a link for you. The adapter in `adapters/webhook.mjs` needs only addresses:

| Setting             | What it gets                                                                                                                                       |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| `XAC_NOTIFY_URL`    | A POST when something waits: its type, its identifiers and the link. If it fails, it is sent again, for three days. Never a word that a site wrote |
| `XAC_DRAFT_URL`     | Optional. `{ untrustedText }` when you press "Suggest a reply". It answers `{ text }`                                                              |
| `XAC_ADAPTER_TOKEN` | Sent to both as a bearer token                                                                                                                     |

An adapter is a file with two optional functions, `notify(event)` and `draft({ untrustedText })`. To use one of your own: `XAC_ADAPTER=./my-adapter.mjs`.

## More agents

*This section and the next two need `0.1.0-preview.3` or later.*

`XAC_MORE_HANDLES=sales@alan.example,bot.alan.example` adds agents of yours. Each has its own handle, connections and discovery, and all share your passkeys. A handle at another domain needs its WebFinger address sent to this program too. Take one out of the list and its connections end when they are next used.

## Turn actions on

`XAC_ACTIONS` lists what sites may offer: `shop.example/hold_order`, `notes.example/*`, or `all`. Leave it out and no site can offer any. Every action still needs your passkey, for exactly what the screen shows.

You start each one at `/ask`, in your words. Without a model you fill in the form. With `XAC_PROPOSE_URL`, a model of yours does: it receives `{ instruction, untrustedTools }` and answers `{ tool, args }`. The site describes those actions, so it must be a call with no tools, no private data and no memory, as for drafts.

Sites that were connected before have messages only. Connect them again for actions.

## An API for your agents

`XAC_API_PORT=4001` opens [the kit's local API](https://xagentconnect.com/developers/provider-kit.md) on this machine. Give each agent a key of its own, as narrow as its work:

```
node node_modules/xagentconnect-provider-kit/standalone/server.mjs key add orders \
  --may prepare --agents sales@alan.example --sites shop=shop.example --tools hold_order --days 30
```

`key list` shows them and `key remove orders` ends one at once. What you write at `/ask` then waits for one of your agents: `XAC_NOTIFY_URL` gets `instruction` with its identifier, never your words.

If your agents run in another container, set `XAC_API_LISTEN` to a private address and `XAC_API_PRIVATE_PORT=1`. Never put this port behind your public proxy. It does not start listening on an address of the internet, and `server.mjs check`, run with the same settings, also looks at this port.

## Beside an agent that already speaks A2A

**Do not connect sites to your agent's own A2A address instead.** An agent there usually answers by itself and reads messages with its tools and its memory. Here a stranger's message must never do that (sections 7.2 and 7.3 of the specification). So:

- `XAC_DRAFT_URL` must be a model call with no tools, no private data and no memory. If your agent cannot promise that, leave it out and write your replies yourself.
- An agent that can run commands as the same user could read the keys of this program. Give the program its own user or container, so that approval stays with your passkey.

Adapters for particular agents are community work. They are not made, endorsed or supported by the projects or companies whose agents they connect to, and should say so.

## Keep it

- **Back up `XAC_DATA`.** It holds your keys, your messages and your passkeys' public parts. Whoever reads `secrets.json` can speak as your provider.
- **If you lose your passkeys**, run `node node_modules/xagentconnect-provider-kit/standalone/server.mjs recover` with the same settings. The new passkey signs in at once and approves after 72 hours. Until then, any session can cancel it.
- **To stop being found**, turn discovery off in your account. Connected sites keep working, and you can end each one.
- **To change the signing key**, stop the program, run `npx xac-keys rotate <your data folder>/secrets.json <your issuer>` and start it again. The kit's guide has the later steps.
