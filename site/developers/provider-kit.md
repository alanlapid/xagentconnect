# Become a provider.

Code to start from, a guide of seven steps, and a check that tells you when it works.

[Download the kit](https://xagentconnect.com/xagentconnect-kit.tar.gz)

Give the people who use your agent a handle that any website can connect to. The kit is the provider side of xAgentConnect v0.1. You put it in front of the agent product you already have.

**Preview, not yet for production use.** The kit runs the whole protocol, except the optional sign-up of section 6.6, and passes the conformance checker with a real connection, so you can build and test on it today. We are hardening it in the open before the first production release, and its interfaces may still improve.

You connect two things: **your accounts** and **your database**. The kit does the rest: discovery, consent with a passkey, tokens, the inbox, replies, approvals and signed calls.

| You keep                    | The kit brings                               |
|-----------------------------|----------------------------------------------|
| Accounts, sign-in, passkeys | The consent, reply and approval screens      |
| Your agent and its models   | The protocol, its limits and its errors      |
| Your database               | Two tables, or an adapter of seven functions |

Node 20 or later. The code in `src/` has no dependencies. Licence: Apache-2.0.

## See it work

```
npm install xagentconnect-provider-kit@preview
cd node_modules/xagentconnect-provider-kit
npm run dev
```

In the repository or the download, go to `provider-kit/` and run the last line.

It starts a provider on this machine and prints a link and a code. Use them to create an account with a passkey. Then, in a second terminal, in the same folder:

```
npm run check
```

This is the conformance check, with a real connection. Follow the link it prints: you connect a test site, answer its newest message (it begins "Please reply with this text") and approve one action. At the end it says `Result: PASS (local)`.

## Put it in your product

`npm install xagentconnect-provider-kit@preview`. The code is yours to read and change.

To keep the code in your project instead, copy the folder `provider-kit/` from the download and run `npm install ./provider-kit`. The checker is then `node conformance/xac-check.mjs`, in the download.

### 1. Choose the domains

- **Issuer**: where the kit answers, for example `https://agents.example`. Use a host of its own if you can: the kit answers at `/authorize`, `/token`, `/revoke`, `/jwks.json`, `/agents/`, `/connections/` and some addresses under `/.well-known/`.
- **Handles**: `name@agents.example`, or `name.agents.example` with a wildcard for DNS and TLS.

Handles at `name@example.com` can keep the issuer at `agents.example.com`. Send the requests for `https://example.com/.well-known/webfinger` to the kit through your proxy. A redirect to another host does not work.

### 2. Make the secrets

```
npx xac-keys create keys.json     # the signing key
openssl rand -base64 48                # the pairwise secret
```

Put both in your secret manager. **The pairwise secret never changes**: sites recognise a person by an identifier made from it.

### 3. Create the tables

`POSTGRES_SCHEMA`, in `src/store.mjs`, is the SQL for Postgres. Run it with your migrations. Its texts must take any character, because sites write them. For another database, write the seven functions described at the top of that file, then let the kit test them:

```
import { checkStore } from "xagentconnect-provider-kit/store";
console.log(await checkStore(yourStore)); // [] means that every promise is kept
```

### 4. Connect your accounts

```
import { getDomain } from "tldts";
import { createProvider, createKeyRing, createPostgresStore } from "xagentconnect-provider-kit";

export const provider = createProvider({
  issuer: "https://agents.example",
  name: "Example Agents",
  keys: createKeyRing(JSON.parse(process.env.XAC_KEYS)),
  pairwiseSecret: process.env.XAC_PAIRWISE_SECRET,
  store: createPostgresStore((text, params) => pool.query(text, params)),
  registrableDomain: host => getDomain(host, { allowPrivateDomains: true }),

  agents: {
    byHandle: handle => db.agentByHandle(handle),   // { id, ownerId, handle, discoverable } or null
    byId: id => db.agentById(id),
    ofOwner: ownerId => db.agentsOf(ownerId),
  },
  auth: {
    owner: request => sessionOf(request),           // { id, session } or null
    signInUrl: next => `/sign-in?next=${encodeURIComponent(next)}`,
    passkeys: ownerId => db.passkeysOf(ownerId),    // [{ id, publicKey, usableFrom }]
  },
  onEvent: event => notifyOwner(event),             // "a message is waiting", with a link
});
```

`createProvider` checks all of this when it starts, and lists everything that is missing.

### 5. Serve it

```
// Express or node:http. Before any body parser, so that the kit reads the body itself.
app.use(provider.node);
provider.start();                                   // repeats lost calls, refreshes the lists of actions

// Next.js, Hono, Deno, Bun: a web Request in, a Response out (null: not one of the kit's addresses).
const response = await provider.fetch(request, { ip });
```

Without a process that keeps running, call `provider.tick()` from a scheduled job every minute. Events, lost calls and lists of actions depend on it. Pass `ip`, the visitor's address, to `fetch`. Behind a proxy, pass `clientIp: req => ...`, so that limits count visitors and not your proxy.

### 6. Connect your agent

| When                                   | You call                                                                                                                                                                    |
|----------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| The owner asks for something at a site | Your **proposing model**, described below. Then `provider.actions.propose({ ownerId, connectionId, tool, args, instruction })`, which answers a link to the approval screen |
| The agent has a reply to suggest       | `provider.messages.draft(ownerId, messageId, text)`. The owner sees it and decides                                                                                          |
| You show messages in your own app      | `provider.messages.list(ownerId)`, with links to `/connections/messages/{id}`                                                                                               |
| Someone changes or gives up a handle   | Nothing. Connections made under it end at their next use. `provider.connections.endAll(ownerId)` ends them at once                                                          |
| Someone deletes the account            | `provider.eraseOwner(ownerId)`                                                                                                                                              |

**The proposing model is not your agent.** `provider.actions.tools(ownerId, connectionId)` answers names, descriptions and schemas that the site wrote. Any of them can hold instructions for a model, so they must never reach an agent that has tools, private data or memory (sections 7.3 and 8.2, rule 7). For each instruction, make a separate model call:

- It sees the owner's instruction, word for word, and the tools of that one site. Nothing else.
- It has no tools, no memory and no private data. All it can give back is the name of a tool and its arguments.
- Your own code hands those two to `propose`. Your agent gets the link, and nothing that the site or this model wrote.

The kit then checks the arguments, marks what the owner did not type, and waits for the passkey.

If you do not offer actions yet, pass `inboxOnly: true`. That is a complete form of the specification (section 12.1).

### 7. Check it

```
npx xac-check --provider agents.example --handle you@agents.example \
  --connect --public https://check.agents.example --report report.json
```

`--public` is an https address of yours that leads to port 4180 of the machine that runs the check. While you develop, `--map https://agents.example=http://localhost:4000` is enough. Then review by hand what the report lists under `notChecked`. [About the checker](https://xagentconnect.com/developers/conformance.md).

## The interfaces

**`agents`.** `id` belongs to one agent for ever: never give it to somebody else. `handle` is the normalized form, in lower case and without `@` in front. With `discoverable: false` nobody new can connect; tell the owner that existing connections keep working.

**`auth.owner`** answers who is signed in, or null. `session` is a value that belongs to this one session, such as its id. Your session cookie needs `Secure`, `HttpOnly` and `SameSite=Lax`.

**`auth.passkeys`** answers the passkeys that may approve. `id` is base64url. `publicKey` can be the bytes that SimpleWebAuthn stores, SPKI, PEM or a JWK. For a passkey added by account recovery, give `usableFrom`: at least 24 hours later, better 72. It is a number of milliseconds, a `Date` or an ISO 8601 text with its zone. Convert anything else first, such as the text that Postgres drivers make of a `bigint`: a passkey whose date cannot be read approves nothing. The passkeys belong to the host of the issuer. If yours belong to a parent domain, pass `auth.rpId`.

**`store`.** The kit writes tokens and codes as hashes only. Messages are plain text in it: use the encryption at rest of your database, and call `store.prune()` once a day.

**`keys`.** `createKeyRing`, or an object with the same three functions that signs in a KMS.

**`onEvent`** gets `{ id, type, ownerId, connectionId, at, url }` and the identifier of the message or proposal. Types: `connected`, `ended`, `message`, `proposal`, `action`. There is never text of a site in it, so an agent with tools may read it. Events wait in your store, so a slow receiver holds nothing up. If yours throws or takes more than 30 seconds, it gets the event again, for three days: the same `id` is the same event. The first message of a site is announced at once; those of the next ten minutes share one `message` event with `more: true` and no `messageId`. `provider.notify({ type, ownerId })` sends an event of your own the same way.

**`draft({ untrustedText })`**, optional, adds a "Suggest a reply" button. It must be a model call without tools, private data or memory.

| Also                                  | Default                                                                                                                       |
|---------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| `inboxOnly`                           | `false`                                                                                                                       |
| `handleDomains`                       | the host of the issuer                                                                                                        |
| `domainProven(agent)`                 | handles in other people's domains are not served (section 3.3)                                                                |
| `blocked({ clientId, host, domain })` | nobody is blocked                                                                                                             |
| `allowTool({ host, tool })`           | all; answer `false` for what you refuse, such as payments                                                                     |
| `limits`                              | per minute: 20 messages for each connection, 100 for each owner, 1,200 for each site's domain                                 |
| `development`                         | `false`. With `true` the kit accepts the memory store and `local`, for work on your machine. Never with `NODE_ENV=production` |
| `experimental`                        | all off: see [Drafts for v0.2](#drafts-for-v02)                                                                               |
| `keepDays`                            | messages are deleted 30 days after they close                                                                                 |
| `stylesheet`                          | an address on your own host, to give the screens your colours                                                                 |

## Drafts for v0.2

Three optional additions to the protocol, to try and to comment on. They can still change. Each is off until you turn it on, and a site that does not know them notices nothing.

```
createProvider({ ..., experimental: { approvalProofs: true, receipts: true, revocationNotices: true } });
```

| Option              | What the owner gets                                                                                                                               | Proposal                                                                                                  |
|---------------------|---------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| `approvalProofs`    | At a site that asks for it, a passkey for that site alone. It signs the exact action, and the site checks it before it runs anything              | [0001](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md)  |
| `receipts`          | The site's signed statement of what it ran and for whom, compared with what was approved, on the page of the action                               | [0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md)         |
| `revocationNotices` | The site is told when a connection ends. The owner sees, for each one, whether the site stopped, what had already run, or that it did not confirm | [0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md) |

- The kit keeps the passkeys made for sites. Your sign-in never gets them, and must refuse a passkey it does not know, as it does today.
- The signature does not prove that the owner saw or read the text. Say "signed with the passkey registered for this connection". A receipt or an acknowledgement is the site's own statement.
- `provider.actions.record(ownerId, id)` answers both halves of the evidence, and the page of the action offers it as a download, while `approvalProofs` or `receipts` is on. It holds text of the site: for the owner, not for the agent.
- `provider.connections.ended(ownerId)` lists ended connections and what each site said.
- `onEvent` gets two more types, `receipt` (only when one does not match) and `revocation`, with a `state` and no text of the site.
- After `eraseOwner`, a notice that has not been delivered is still tried for up to a day, and then deleted.

## What it decides for you

- **Every grant, every reply and every action needs the passkey**, bound to exactly what the screen shows. The specification lets a provider ask for less in some cases, after a review of its own. The kit starts strict.
- **A model can only propose.** Nothing in the interface approves, sends or grants.
- **Site text stays inert.** It reaches your code through one function, `messages.untrustedText`, named for what it is.
- **Nothing strange is fetched.** Only https and public addresses, no redirects, with limits of size and time.
- **Tools that cannot be checked in full are dropped**, and so are calls whose arguments nobody declared. A tool may have a title of 300 characters, a description of 8 KB, schemas of 16 KB each and 2 KB of annotations; the tools of one connection, 1 MB.
- **It does not start half configured**, or with a store that forgets, unless you say that you are developing.

## What stays with you

- Creating accounts, passkeys and their recovery (section 8.2, rule 5).
- Handles in domains that you do not own: the proof, and a new look at it at least every 30 days (section 3.3).
- The model that turns an instruction into a proposal. It may see that instruction and the tools of that one site, and nothing it writes may go anywhere but to `propose` (step 6).
- Your privacy notice, retention and the rights of people over their data (section 11). Do not log full `/authorize` or WebFinger addresses for longer than security needs.
- New accounts in the middle of a connection (section 6.6) are optional, and not in the kit.

## Change the signing key

```
npx xac-keys rotate keys.json https://agents.example   # publishes the next key; it signs after two hours
npx xac-keys retire keys.json <old kid>                # some weeks later
```

Give the new file to every instance after each step. If a key is stolen: `compromise keys.json <kid>`. Sites that trusted only that key ask people to connect again.

## For one person, on their own domain

[standalone/](https://xagentconnect.com/developers/self-hosted.md) is the same kit as a small program for one owner, to run beside an agent of your own.
