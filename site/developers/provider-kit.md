# Become a provider.

Code to start from, a guide of seven steps, and a check that tells you when it works.

[Download the kit](https://xagentconnect.com/xagentconnect-kit.tar.gz)

Give the people who use your agent a handle that any website can connect to. The kit is the provider side of xAgentConnect v0.1. You put it in front of the agent product you already have.

**Preview, not yet for production use.** The kit runs the whole protocol, and passes the conformance checker with a real connection, so you can build and test on it today. We are hardening it in the open before the first production release, and its interfaces may still improve.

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

`POSTGRES_SCHEMA`, in `src/store.mjs`, is the SQL for Postgres. Run it with your migrations. Its texts must take any character, because sites write them. For another database, write the seven functions described at the top of that file, then let the kit test them. The version of a record is opaque: a number, an ETag or a random text all do, as long as it is another one after every write.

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
// Express. Before any body parser, so that the kit reads the body itself.
app.use(provider.node);
provider.start();                                   // repeats lost calls, refreshes the lists of actions

// node:http. The third argument gets what is not the kit's: your own pages.
http.createServer((req, res) => provider.node(req, res, () => yourPages(req, res)));

// Next.js, Hono, Deno, Bun: a web Request in, a Response out (null: not one of the kit's addresses).
const response = await provider.fetch(request, { ip });
```

**Without that third argument, `provider.node` answers `404` to every address that is not the kit's**, so nothing can come after it. (`node` of the website kit is different: it answers `false` and leaves the response to you.)

Without a process that keeps running, call `provider.tick()` from a scheduled job every minute. Events, lost calls and lists of actions depend on it. Pass `ip`, the visitor's address, to `fetch`. Behind a proxy, pass `clientIp: req => ...`, so that limits count visitors and not your proxy.

### 6. Connect your agent

| When                                   | You call                                                                                                                                                                                                                                                                                                               |
|----------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| The owner asks for something at a site | Your **proposing model**, described below. Then `provider.actions.propose({ ownerId, connectionId, tool, args, instruction })`, which answers `{ id, url, deadline }`: `url` is the approval screen, and at `deadline` it is over for certain. `by`, optional, names which of your agents asked, and the owner sees it |
| Work waits for that decision           | `provider.actions.get(ownerId, id)`, or the `action` event                                                                                                                                                                                                                                                             |
| The agent has a reply to suggest       | `provider.messages.draft(ownerId, messageId, text)`. The owner sees it and decides                                                                                                                                                                                                                                     |
| You show messages in your own app      | `provider.messages.list(ownerId)`, with links to `/connections/messages/{id}`                                                                                                                                                                                                                                          |
| Someone changes or gives up a handle   | Nothing. Connections made under it end at their next use. `provider.connections.endAll(ownerId)` ends them at once                                                                                                                                                                                                     |
| Someone deletes the account            | `provider.eraseOwner(ownerId)`                                                                                                                                                                                                                                                                                         |

**Where `connectionId` comes from.** `await provider.connections.list(ownerId)` answers the live connections of that person, each as `{ id, host, handle, act, since }`: `id` is the `connectionId`, `host` is the site and `act` says whether the person let it offer actions. The `connected` event of `onEvent` brings it too, as `connectionId`.

**The proposing model is not your agent.** `provider.actions.tools(ownerId, connectionId)` answers names, descriptions and schemas that the site wrote. Any of them can hold instructions for a model, so they must never reach an agent that has tools, private data or memory (sections 7.3 and 8.2, rule 7). For each instruction, make a separate model call:

- It sees the owner's instruction, word for word, and the tools of that one site. Nothing else.
- It has no tools, no memory and no private data. All it can give back is the name of a tool and its arguments.
- Your own code hands those two to `propose`. Your agent gets the link, and nothing that the site or this model wrote.

The kit then checks the arguments, marks what the owner did not type, and waits for the passkey.

Orchestrator in another process or language? Use [the local API](#a-local-api) in place of these calls.

If you do not offer actions yet, pass `inboxOnly: true`. That is a complete form of the specification (section 12.1).

### 7. Check it

```
npx xac-check --provider agents.example --handle you@agents.example \
  --connect --public https://check.agents.example --report report.json
```

`--public` is an https address of yours that leads to port 4180 of the machine that runs the check. Then review by hand what the report lists under `notChecked`. [About the checker](https://xagentconnect.com/developers/conformance.md).

**While you develop, all of it runs on your machine.** Your provider keeps its real names (`https://agents.example`), and `local` says where they are here:

```
createProvider({ ...,                                         // as in step 4, with the same issuer
  development: true,                                          // `local` needs it, and it never works with NODE_ENV=production
  local: {
    browserOrigin: "http://localhost:4000",                   // where your provider answers on this machine
    origins: { "https://site.test": "http://localhost:4180" }, // the site of the checker
  },
});
```

```
npx xac-check --provider agents.example --handle you@agents.example \
  --connect --map https://agents.example=http://localhost:4000
```

- `browserOrigin` is the origin that you open in the browser. Use `localhost` and not `127.0.0.1`: passkeys need a name, and here they belong to `localhost`, so create the test account at that address.
- `origins` has one line for each site on this machine: its https origin, and the http origin where it is. The kit sends its own requests and the browser there. For a site of yours, add for example `"https://your-site.example": "http://localhost:3000"`. Every other address keeps the rules for the internet.
- `--listen` changes the port of the checker's site; change it in `origins` too.

## The interfaces

**`agents`.** `id` belongs to one agent for ever: never give it to somebody else. A new person needs a new `id`, also if the handle is the same. If it happens all the same, the kit protects the first person: for every site the new one is somebody new (section 6.4), with none of the messages, switches or connections of the one before. For that it keeps, for ever, a mark made with the pairwise secret, which names nobody. A kit from before the marks left none: see [Updating](#updating-from-a-kit-without-marks). `handle` is the normalized form, in lower case and without `@` in front. With `discoverable: false` nobody new can connect; tell the owner that existing connections keep working.

**`auth.owner`** answers who is signed in, or null. `session` is a value that belongs to this one session, such as its id. Your session cookie needs `Secure`, `HttpOnly` and `SameSite=Lax`.

**`auth.passkeys`** answers the passkeys that may approve. `id` is base64url. `publicKey` can be the bytes that SimpleWebAuthn stores, SPKI, PEM or a JWK. For a passkey added by account recovery, give `usableFrom`: at least 24 hours later, better 72. It is a number of milliseconds, a `Date` or an ISO 8601 text with its zone. Convert anything else first, such as the text that Postgres drivers make of a `bigint`: a passkey whose date cannot be read approves nothing. The passkeys belong to the host of the issuer. If yours belong to a parent domain, pass `auth.rpId`.

**`store`.** The kit writes tokens and codes as hashes only. Messages are plain text in it: use the encryption at rest of your database, and call `store.prune()` once a day.

**`keys`.** `createKeyRing`, or an object with the same three functions that signs in a KMS.

**`onEvent`** gets `{ id, type, ownerId, connectionId, at, url }` and the identifier of the message or proposal. Types: `connected`, `ended`, `message`, `proposal`, `action`, `closing`. There is never text of a site in it, so an agent with tools may read it. Events wait in your store, so a slow receiver holds nothing up. If yours throws or takes more than 30 seconds, it gets the event again, for three days: the same `id` is the same event. The first message of a site is announced at once; those of the next ten minutes share one `message` event with `more: true` and no `messageId`. `provider.notify({ type, ownerId })` sends an event of your own the same way.

**`draft({ untrustedText })`**, optional, adds a "Suggest a reply" button. It must be a model call without tools, private data or memory.

| Also                                  | Default                                                                                                                                                                                                                                        |
|---------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `inboxOnly`                           | `false`                                                                                                                                                                                                                                        |
| `handleDomains`                       | the host of the issuer                                                                                                                                                                                                                         |
| `domainProven(agent)`                 | handles in other people's domains are not served (section 3.3)                                                                                                                                                                                 |
| `blocked({ clientId, host, domain })` | nobody is blocked                                                                                                                                                                                                                              |
| `allowTool({ host, tool })`           | all; answer `false` for what you refuse, such as payments                                                                                                                                                                                      |
| `limits`                              | per minute: 20 messages for each connection, 100 for each owner, 1,200 for each site's domain. A message is accepted up to 64 KB, as v0.1 asks, and a larger one only if it has at most 20,000 characters, so shorten what you give to a model |
| `development`                         | `false`. With `true` the kit accepts the memory store and `local` ([its form](#7-check-it)), for work on your machine. Never with `NODE_ENV=production`                                                                                        |
| `experimental`                        | all off: see [Modules of v0.2](#modules-of-v02)                                                                                                                                                                                                |
| `keepDays`                            | messages are deleted 30 days after they close                                                                                                                                                                                                  |
| `recordDays`                          | approved actions, with the approval and the receipt, are deleted 30 days after they end. 30 to 3650: choose what you tell people                                                                                                               |
| `starts`                              | no agent can ask for an action: see [Agents that ask](#agents-that-ask-proposal-0005-experimental)                                                                                                                                             |
| `signUp`                              | nobody can create an account while connecting: see [Accounts created while connecting](#accounts-created-while-connecting)                                                                                                                     |
| `reuseAddresses`                      | `false`: [an address is given out once](#addresses-are-given-out-once). `true` only for tests on your machine                                                                                                                                  |
| `stylesheet`                          | an address on your own host, to give the screens your colours                                                                                                                                                                                  |

### Updating from a kit without marks

This is for a provider that already had connections when it took the version that keeps marks. For those, the mark is written when the site renews its token or when the connection ends. One that does neither stays without it, and a person who gets that agent id and connects through another `client_id` of the same host would be taken for the one before. So call this once, right after the update and before you let anybody connect. It can be repeated without harm:

```
for (const ownerId of everyOwner) await provider.connections.keepMarks(ownerId);
```

The same call notes which messages each connection has, so that no other site can push them out of [the export](#closing-your-service). Without it, that protects only messages that came after the update; those from before are gone 44 days later.

**What it cannot cover:** connections that ended more than 30 days before the call, and people you erased with the earlier kit. Nothing is left that says whose they were, so if their agent id passes to somebody else, sites take the new person for the one before. Only the rule above protects them: never give an `id` to somebody else.

## Modules of v0.2

Optional additions to the protocol, in [version 0.2](https://xagentconnect.com/spec/0.2/). Each is off until you turn it on, and a site that does not know them notices nothing.

**Two versions.** The kit announces `agent_profile_versions_supported: ["0.1"]`, and `["0.1", "0.2"]` once you turn on `playbook`, `bell`, `standing` or `starts`. With [`mandates` or `delegates`](#mandates-and-delegated-approvers-proposals-0016-and-0014-experimental) it announces `["0.1", "0.2", "0.3"]`: `0.3` is `0.2` plus those two, and is a draft. The site takes the highest version it shares, and it holds for that connection until the person connects again. `0.2` is v0.1 plus optional modules: [proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md) says which. The ID token of a connection of `0.2` names it, so that nobody on the way can change it. Turn the modules on here before sites do.

- `playbook`, `bell` and [`standing`](#standing-replies-proposal-0002-experimental) relax a rule of v0.1, so they work only on connections made under `0.2`, or under `0.3`, which has every rule of it. Under `0.1` a message that carries a move is an ordinary message, with the ordinary answer: nothing is prepared, no switch can be turned on, and the bell does not ring.
- `approvalProofs`, `receipts`, `revocationNotices`, `checkTime` and `field` work under both. `messageProofs` checks under both, and refuses a message only under `0.2`. None of them announces `0.2`.
- **People who connected before must connect that site again** to use the first three. The screens say so. If you turned `playbook` on with a release before this one, their switches stop working and what was waiting is cancelled.

```
createProvider({ ..., experimental: { approvalProofs: true, receipts: true, revocationNotices: true, checkTime: true, playbook: true, bell: true } });
```

| Option              | What the owner gets                                                                                                                                                                                                                                                                                                                                                                               | Proposal                                                                                                  |
|---------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| `approvalProofs`    | At a site that asks for it, a passkey for that site alone. It signs the exact action, and the site checks it before it runs anything                                                                                                                                                                                                                                                              | [0001](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md)  |
| `receipts`          | The site's signed statement of what it ran and for whom, compared with what was approved, on the page of the action                                                                                                                                                                                                                                                                               | [0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md)         |
| `revocationNotices` | The site is told when a connection ends. The owner sees, for each one, whether the site stopped, what had already run, or that it did not confirm                                                                                                                                                                                                                                                 | [0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md) |
| `checkTime`         | The call of an approved action states from when the provider's check of the grant counts (`authority_checked_at`). The provider's word, not evidence. Your `store` and `agents.byId` must read the current data, not a cache or a lagging replica, or the time overstates how fresh the check is. From 0.1.0-preview.5                                                                            | [0006](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md)    |
| `playbook`          | A site may start a few known moves: inform, ask for one datum, propose one of its actions (yes or no) or a choice of 2 or 3, withdraw. The owner turns each one on for each site with the passkey, and approves each action and each datum. From 0.1.0-preview.5                                                                                                                                  | [0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md)              |
| `bell`              | When the owner sends a reply or lends a datum, a site that takes the event `urn:agent-handle:event:task-updated` at its `agent_events_url` is told, with no content: at once on a server that keeps running, and otherwise at your next `tick()`. If the site asks to wait (`Retry-After`), the kit waits, up to an hour. Nothing rings for a refusal. The site still polls. From 0.1.0-preview.6 | [0009](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md)                   |
| `field`             | A site can say why it stops an action, for how long and where to object. The kit checks the signature, the published rule and the time, and shows it before the owner approves. From 0.1.0-preview.8                                                                                                                                                                                              | [0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md)      |
| `messageProofs`     | The site's signature on a message is checked and kept with it, for the owner to download. From 0.1.0-preview.8                                                                                                                                                                                                                                                                                    | [0011](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0011-signed-site-messages.md)       |
| `people`            | People write to people at other providers. A draft for v0.3, with settings of its own: see [People](#people-proposal-0015-experimental). From 0.1.0-preview.16                                                                                                                                                                                                                                    | [0015](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md)                     |

- The kit keeps the passkeys made for sites. Your sign-in never gets them, and must refuse a passkey it does not know, as it does today.
- The signature does not prove that the owner saw or read the text. Say "signed with the passkey registered for this connection". A receipt or an acknowledgement is the site's own statement.
- `provider.actions.record(ownerId, id)` answers both halves of the evidence, and the page of the action offers it as a download, while `approvalProofs` or `receipts` is on. It holds text of the site: for the owner, not for the agent.
- `provider.connections.ended(ownerId)` lists ended connections and what each site said. The notice goes to `agent_events_url` if the site lists `urn:agent-handle:event:connection-revoked` in `agent_events_accepted`, and otherwise to `agent_revocation_url`, the address it had before.
- `onEvent` gets two more types, `receipt` (only when one does not match) and `revocation`, with a `state` and no text of the site.
- With `playbook`, the owner turns moves on and off under `/connections/playbook/{connection id}`, linked from the list of connections, and answers questions under `/connections/asks/{id}`. Your code can call `provider.playbook.state(ownerId, connectionId)` and `.stop(ownerId, connectionId, { move, category })`, or without the last argument to stop everything, and `provider.asks.list(ownerId)` and `.get`. There is no call that turns a move on, approves or gives anything.
  - `onEvent` gets one more type, `ask`, with `askId` and `status`. The `ask` and `proposal` events, `actions.list` and the local API mark what a site started with `from: "site"`. No message text, argument or datum is in them. `playbook.state` holds categories, which are words of the site: not for an agent.
  - A message with a move causes no `message` event unless it is an `inform` that the owner turned on. It is in the inbox all the same.
  - Your timer matters: `tick()` reads the playbooks daily. Without it, nothing is prepared after two days.
  - Use `allowTool` to refuse actions, such as payments: the kit cannot recognise them, nor advertising, nor a question for a secret under a harmless label.
- With `field`, holds are shown under `/connections/holds` and on the page of each action, and `provider.holds.list(ownerId)` gives them to your screens.
  - **Only a notice that follows the site's own published rules stops an action here.** One that breaks them, does not verify or cannot be checked now is explained, and the owner can still approve. What a person needs to leave is always offered.
  - The kit remembers each call that it sent, by the hash of its body, for 60 days, and compares it with what a site counts. Calls from before that, or from before you had this version, it cannot compare: such a notice is shown as not checked, and stops nothing. A new version of a site's rules counts 7 days after the kit first saw it. **It cannot check what a site says is open (`quantity`) or what a person of it saw (`conduct`)**, nor whether a site shows other rules to other providers.
  - An action that is held answers `409` to whoever tries to propose or approve it. The site is told nothing.
  - Your timer matters: `tick()` reads the rules daily, and the list of tools hourly while a hold lasts, so that one lifted early ends soon.
  - `contact`, a list of 1 to 3 `mailto:` or `https:` addresses that a person of yours reads, is published as `agent_contact`. Sites may write there about your service as a whole.
  - `onEvent` gets one more type, `hold`, with `state`, `until` and `connectionId`, and no text of the site.
  - **If the site's rules name an arbiter**, its decision arrives at `{issuer}/decisions`, which the kit publishes as `agent_decisions_url`. Limit there how often one address on the network may call, as for any public address. Pass that address to the kit as you do the others: a `POST` without a session. It counts only for a case that you have, signed by the arbiter of the rules that the owner was shown. One that lifts ends the hold at once, and one that upholds changes nothing. `onEvent` gets `hold` with `decision`.
  - Under `/connections/holds/{connection}.{case}/file` the owner makes a signed file for the arbiter with the passkey, and takes it there. The kit sends it to nobody. It has hashes, times and signatures, and no message, argument or receipt. The kit reads the file as an arbiter would before it gives it: one that would not be read is refused with `409` and the reason in words. With `field`, each approved call carries a random value in `_meta` (`com.xagentconnect/nonce`), so that its hash does not let anybody guess the arguments. The hash of a short message can still be guessed, and the page says so. Two decisions that are opposed are shown as such, and `holds.list` says `opposed`.
  - The kit freezes what a case needs when its notice arrives, and deletes it 30 days after the hold ends. It shows 60 holds of a connection at most: a later one is explained as not checked, and stops nothing.
  - `readCase` in `provider-kit/src/case.mjs` is for an arbiter. It says what each piece shows, and decides nothing. It takes a notice under a changed key if the provider signs that it had checked it, and it says that a hold can be upheld only on what somebody else can check: for `quantity`, `form` and `conduct`, a piece with its signature. That the person was heard first is for the arbiter to see to (0010, 8.2). An arbiter that keeps cases passes each file with what it found out when it took it (`{ file, signed, rules, validUntil, field, provider }`), so that no side changes that by publishing something else later. `examples/fair-field/arbiter.mjs` shows how.
  - **Your keys.** When you retire a key with `retire`, the kit goes on publishing it apart, with its dates, at `agent_retired_keys_url`, so that an old call can still be checked. One that you retire with `compromise` is never there. If you wrote your own `keys`, add `retired()`; without it, a call signed with an old key is worth less to an arbiter.
- With `messageProofs`, turn it on here before sites promise to sign. A move without a valid signature gets `-32602` only if the connection is of `0.2` and that site promised it. The answer is the same whatever the owner allows. If the site's keys cannot be read, it is `503`.
- **Known limits.** A site that takes an action off its list after it proposed it can work out that the owner approved, because v0.1, 8.1 has the kit read that list just before it sends the call. And a site can learn that a visitor owns an address, or does not, if the visitor goes back to it: the kit shows a page of its own first, "This agent cannot be connected from your account", so that no site can try addresses unseen.
- **Kinds of record new in this version**, if your store handles each kind apart: `same` (what was asked for before, kept as long as the action), `sent`, `hold-used` and `case` (with `field`) and `task-of` (the messages of each connection). `eraseOwner` deletes them.
- After `eraseOwner`, a notice that has not been delivered is still tried for up to a day, and then deleted. If the site may still show a mandate or a delegation of that person as on, it is tried until the last end date, 90 days at most. What stays for that is the address of the site, its two identifiers for the connection, the number of the notice and the times: no name, address, message or action.

### A claim file

"Download the record" gives one file with both halves of an action. `xac-claim` (`bin/claim.mjs`) reads it for somebody who trusts neither side: it fetches the site's keys from the site, and those it has retired if it publishes them, checks both signatures and the dates, and says what they show and what they do not.

```
npx xac-claim action-record.json
```

**An independent time.** With `timestamp: "<URL of the authority>"` (a time-stamp authority you choose, RFC 3161), the provider asks it for a token over the site's receipt and the owner's signature, if there is one, and puts it in the record. The authority gets a hash and nothing else; many authorities answer only over http, and then others on the way can see that hash too. It is asked after the receipt is read, so the call does not wait for it; if it is away, it is asked again over some hours, and the record stands without it. A time counts only if the reader names the root that it trusts, best one that is used only for time-stamping:

```
npx xac-claim action-record.json --tsa-roots roots.pem
```

It shows that both existed no later than that time, not when the action ran. Revocation of the authority's certificate is not checked. A chain with limits on names is not trusted, and a token has to be in DER, signed over SHA-256 or stronger.

A prototype. A receipt stays the site's own statement.

## A local API

*From `0.1.0-preview.3`.*

For an orchestrator that runs apart from the provider, in any language. Each of your agents gets a key of its own, and a key only narrows: what it may do, for which handles, at which sites, with which actions, how often and until when.

```
import http from "node:http";
import { createLocalApi } from "xagentconnect-provider-kit/local-api";

const api = createLocalApi({ provider, store,
  choose: async ({ instruction, untrustedTools }) => ({ tool, args }),  // your proposing model, of step 6
  allow: async ({ key, ownerId, connectionId, instructionId }) => true, // optional: your permission system. Only true lets it pass
});
http.createServer(api.node).listen(4001, "127.0.0.1");                  // a port of its own, never on the internet

const key = await api.keys.add({ ownerId, name: "orders", may: ["prepare"], agents: ["ana@agents.example"],
  sites: { shop: "shop.example" }, tools: ["hold_order"], perHour: 20, days: 30 }); // shown once; the store keeps a hash
```

Send the key as `Authorization: Bearer ...`, and bodies as JSON.

| Call                                      | `may`                     | Answers                                                                 |
|-------------------------------------------|---------------------------|-------------------------------------------------------------------------|
| `GET /v1/me`                              | any                       | what this key reaches                                                   |
| `GET /v1/connections`                     | `read`                    | `{ id, agent, site, actions, since }`. `site` is your name for the host |
| `GET /v1/messages`                        | `read`                    | `{ id, connectionId, at, open, replies }`                               |
| `GET /v1/actions`                         | `read`                    | the newest 50: `{ id, connectionId, status, by, at, deadline, url }`    |
| `GET /v1/actions/{id}?wait=25`            | `read`, or it prepared it | the same, as soon as the status changes or after 25 seconds             |
| `GET /v1/instructions`                    | `prepare`                 | what the owner typed and nobody has taken: identifiers                  |
| `POST /v1/actions` `{ instructionId }`    | `prepare`                 | one action, waiting for the owner                                       |
| `POST /v1/messages/{id}/draft` `{ text }` | `draft`                   | a draft, waiting for the owner                                          |
| `POST /v1/connections/{id}/end` `{}`      | `end`                     | ends the connection. With `standing`, also `/end-run` and `/revoke`     |

- **No call approves.** A stolen key can do what its `may` allows: read identifiers, have something you typed prepared, leave a draft or end a connection. It cannot approve or send anything.
- **No words of a site come out**, not even its host or the names of its actions. An error is a code.
- **An action begins with the owner's words.** Take them on a screen of yours, with the owner signed in, and call `api.instructions.add({ ownerId, connectionId, text })`. It sends the event `instruction`, with an `instructionId`. Text from an agent is not an instruction (section 8.2, rule 7).
- **One instruction, one action.** The first agent takes it. If it cannot be prepared, it is free again.
- `api.keys.remove(ownerId, name)` works at once.

[A whole example](https://github.com/alanlapid/xagentconnect/tree/main/examples/multi-agent): an orchestrator with three agents, parked work and a message to another person's agent.

## Accounts created while connecting

From `0.1.0-preview.9`. Optional (section 6.6), and off unless you pass `signUp`. Somebody without an agent presses Connect Agent, chooses you, and comes back to the site with an account, a handle and the connection, in one visit. With it your metadata lists `create` in `prompt_values_supported`, which is what a site needs to offer you.

```
createProvider({ ...options, signUp: {
  at: "@agents.example",                       // what follows the name: "@" or "." and one of your handleDomains
  create: async ({ handle, passkey, ip }) => { // one transaction: the account, its agent and its passkey, or nothing
    const made = await db.createAccount({ handle, passkey });  // passkey: { id, publicKey, userHandle }
    if (!made) return null;                    // the handle was taken meanwhile. Only if you made nothing
    const session = await db.newSession(made.ownerId);
    return { ownerId: made.ownerId, session: session.id, setCookie: session.cookie };
  },
  allow: async ({ name, handle, ip }) => !reserved.has(name),  // optional: your words, your captcha. Only true lets it pass
  links: [{ text: "Terms", url: "https://agents.example/terms" }, { text: "Privacy", url: "https://agents.example/privacy" }],
} });
```

1.  The person chooses the name on a page of the kit. Nothing has been fetched or kept until they press.
2.  They see the handle, the site's host and what it may do, and create the passkey on that page. It counts as the consent for this one connection. Every other one asks for the passkey again.
3.  The kit calls your `create`, looks at what you made, and sends the person back to the site, signed in with you.

- **The account must be new.** The kit reads it back through `agents` and `auth`: it has this agent alone, which can be found, and this passkey alone, usable now. Otherwise nothing is connected. Read from the current data, not from a lagging copy.
- `session` is the value that `auth.owner` will answer as `session` for the cookie in `setCookie` (one text, or a list).
- **Keep all three members of `passkey`.** `publicKey` is COSE in base64url: `auth.passkeys` takes it as it is, and SimpleWebAuthn takes its bytes. `userHandle` is what the browser gives you when the person signs in without typing a name. Refuse an `id` that another account has.
- **Whoever has an account signs in instead.** The page has a link to your `signInUrl`. A person who is signed in never sees the form: they get the usual consent for their own agent, and choose if they have several.
- **Names**: `a-z`, `0-9` and hyphens, 63 at most. The kit refuses lookalikes of other alphabets (`xn--`), your own hosts and a short list such as `admin`. A name that somebody has, had, or may not have gets the same answer: taken.
- **An address is given once, under 0.1 too**: [the rule below](#addresses-are-given-out-once) holds from the moment that you turn this on. The kit keeps the name for this person while `create` runs, 5 minutes at most.
- **Limits**, by network, which is why `ip` must be the visitor's: `limits.signUpNames`, 10 names a minute and six times that in an hour, and `limits.signUps`, 10 accounts an hour. Each account uses up a name for ever, so put your own defence against machines in `allow`.

[What was considered, and what stays](https://github.com/alanlapid/xagentconnect/blob/main/provider-kit/SIGN-UP-THREATS.md).

## Agents that ask (proposal 0005, experimental)

From `0.1.0-preview.8`. Off unless you pass `starts`. It works only on connections made under 0.2. An agent of the owner (an assistant, a coordinator, a tool of your MCP server) asks for an action. The owner gets a link, sees the exact call and approves it with the passkey, or not. **Assume that the agent asks on behalf of an attacker**: it reads pages and mail that others wrote.

You write the catalogue, after reading the definition of each action. Do not put payments in it.

```
import { createProvider, toolHash } from "xagentconnect-provider-kit";

// Once, by hand: read the tool that the site serves, and note its hash. If the site changes a word of it, the entry is gone until you look again.
const [tool] = await provider.actions.tools(ownerId, connectionId); console.log(tool, toolHash(tool));

createProvider({ ...options, starts: { catalogue: [{
  site: "https://shop.example/.well-known/agent-client/client.json", name: "The shop", tool: "book_table", hash: "…", label: "Book a table",
  values: { people: { label: "How many", type: "integer", min: 1, max: 8, to: "party_size" },
            meal: { label: "Which meal", type: "choice", choices: { lunch: "LUNCH", dinner: "DINNER" } } },
  fixed: { source: "agent" } }] } });
```

`type` is `choice`, `integer`, `number` (with `decimals`) or `boolean`. There is no text, on purpose. An action that needs one has no entry. **Keep numbers in a narrow range**: an agent that was tricked can hide a little information in a wide one, and the person sees only a number.

| `provider.starts`                                                                                              |                                                                                                                                                                                                        |
|----------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `connect({ ownerId, name, days, perDay, key })`                                                                | `{ agentId, key }`: the secret, shown once. With `key`, a public JWK, the agent signs its requests instead (`signed(jws)`). `name` is what the approval screen shows: let the owner give or confirm it |
| `catalogue({ ownerId, agentId })`                                                                              | what it may ask for now, in your words                                                                                                                                                                 |
| `request({ ownerId, agentId, action_ref, values, request_id })`                                                | `{ id, status, url }`, or `{ refused }` with a word of a closed list. Hand `url` to the owner                                                                                                          |
| `status({ ownerId, agentId, id })`                                                                             | `pending`, `not_approved`, `approved`, `answered`, `answered_with_error`, `not_run` or `unknown`                                                                                                       |
| `delegate({ ownerId, agentId, actions, perDay, hours })`, `endHelper(…)`                                       | a helper, with a part of the actions and of the day's number                                                                                                                                           |
| `readsSiteText(ownerId, agentId)`                                                                              | ask before you give this agent the text of a site. `false`: it must not get it. `true`: it may, and can never ask for actions                                                                          |
| `stop(ownerId, { agentId, connectionId })`, `disconnect(ownerId, agentId)`, `list`, `records`, `byKey(secret)` |                                                                                                                                                                                                        |

- **You say who asks.** `ownerId` and `agentId` come from your own authentication, or from `byKey`, never from the model.
- The owner turns an agent on at `/connections/starts`, for one site, with the passkey. No function does it.
- **Tell your model what `unknown` means**: it may have been done, so do not ask again and send the person to the site. The kit refuses the same action and values anyway.
- Limits: 3 waiting for each site, 5 for each person, 10 a day, a pause after 3 in a row that were not approved. With `field`, an action that the site holds is refused with `held`, and one that ran out of time during a hold does not count for the pause, nor takes a place while it is held. An action that the site changed does not count either. `starts.limits` only lowers them. An agent and its helpers count together.
- Events carry `from: "agent"`. The one of type `proposal` leaves at most once in an hour, with `more: true` when it stands for several.
- Over HTTP, on the [local API](#a-local-api), with the secret as `Bearer`: `GET /v1/catalogue`, `POST /v1/requests`, `GET /v1/requests/{id}`, `POST /v1/helpers`, `POST /v1/helpers/{id}/end`.

## Addresses are given out once

Whoever held an address first is its only holder ([proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 6). From `0.1.0-preview.8`, and from the day that you announce 0.2 or turn `signUp` on, the kit applies it: an address of your domains that belonged to another `ownerId` is answered as one that does not exist. `eraseOwner` deletes the person's data, also that of `mandates` and `delegates` after you turned them off, and keeps the mark, which names nobody. If the person approved for somebody else (`delegates`), those delegations end and each site is told, also with `delegates` off. What they had typed, and the calls that they never approved, are deleted. The calls that they did approve stay with the holder, as the holder's record.

- `ownerId` must stay the same for a person for as long as the account exists.
- **Before you turn 0.2 or `signUp` on**, call `provider.addresses.reserve([...])` with the addresses that you have deleted, and `provider.addresses.claim(ownerId, handle)` for every account that exists: an address that was never served has no record of its own.
- In your own sign-up (not in `signUp.create`, where the kit does it), `await provider.addresses.claim(ownerId, handle)` before you create the agent: `false` means taken. Say "taken", and not why. `free(handle)` only looks.
- Call `eraseOwner` **before** you delete the account from your own tables: the kit reads the addresses from `agents.ofOwner`.
- For a person's own domain that has a new owner, call `addresses.newHolder(ownerId, handle)` after a new proof of control. Nothing passes over.

## Closing your service

1.  `provider.closing.announce({ at, owners })`, with a date at least 30 days away. From then on no new connection starts, the person's page says it and offers the download, and each owner gets the event `closing`. Write to them yourself too.
2.  People download their data at `/connections/export`, with the passkey. `provider.exportOwner(ownerId)` gives you the same object. It has the messages with what the site signed and asked for, the standing permissions with the passkey's signature, the instructions and the actions. Each site has room for its last 5,000 messages; what did not fit is named in `not_complete`. With `field` it has the holds that are on or ended in the last 30 days, with the signed notice, the key to check it, the number of the case and the address to object: that works at the site without you. The mandates and the delegations are there too, also after you turned `mandates` or `delegates` off. So is what `experimental.people` and `experimental.data` kept, also after you turned them off, and the list of a person who came from another provider. Somebody who approves for others gets their own calls, with what they typed and what they signed, and not what the site answered. It holds texts of sites: for the person, never for an agent.
3.  On the date, `provider.closing.end(ownerId)` for each owner. With `revocationNotices` each site is told and answers what it stopped.
4.  Keep `tick()` running for a day more. The notices are repeated until each site confirms. A site that had a mandate or a delegation, and has not confirmed, is asked until its end date.
5.  **Keep the domain.** Whoever has it next can publish keys under your name. Keep `/jwks.json` up while anybody may want to check a record.

## Standing replies (proposal 0002, experimental)

From `0.1.0-preview.3`. Off unless you pass `standing`. It is a [proposal](https://github.com/alanlapid/xagentconnect/tree/main/proposals), not part of v0.1: a connection made under v0.1 never gets a standing reply. Without the option nothing above changes.

With it, an owner can sign, with a passkey, up to three answers that are sent to one site without a new tap, for 7 days at most, within quotas and only during a run that they start. Actions are never covered. The screens are under `/connections/standing`.

```
standing: {
  version: "0.2",        // the only value: a connection made under 0.1 never gets a standing reply
  topics: { opening_hours: "Asks when the business is open" },  // your list, in the words the owner and the classifier read
  classify: async ({ untrustedText, topics }) => answer,
  // external: async ownerId => ask | null, refuseAnswer: async text => boolean, words: ["acme"], patterns: [/.../], classifyTimeout, externalTimeout
}
```

`classify` must be a model call without tools, private data or memory. It answers exactly `{ topic, other_request, money_or_credentials, personal_data, commitment, instructions, identity_or_permission }`: a topic of your list or `"none"`, and six booleans. Anything else holds the message.

- **Code decides.** The classifier names a topic of your list, which picks the signed answer. Anything it flags holds the message, and your permission system can only say no.
- **`external(ownerId)`** answers a function that puts an AuthZEN request to the system that this owner configured, or nothing. Your settings must ask for the passkey to turn it off or point it elsewhere.
- **An answer may use only words the kit knows**, a short list of plain English and Spanish about a business, or your own `words` (the name of the business, never of a person). Anything else is refused. This keeps out other languages and most names, but not a name that is also a word of the list, such as April.
- **The patterns for messages** are English and Spanish. Add your own with `patterns`.
- **Keep `provider.start()` or `provider.tick()` running**: it finishes decisions that a stopped process left.
- **Not included:** the pushed notice (`agent_events_url`), and the option in the self-hosted program.
- **Delete old records** with `store.prune()`, as for messages.

## Changing provider (proposal 0017, experimental)

Off unless you pass `experimental: { providerChange: true }`. It adds two pages under `/connections`: `leave`, where the owner takes the list of their connected sites with their passkey, and `arrive`, where somebody who comes from another provider pastes that list and reconnects each site. No connection and no permission moves by itself. The button of a site on `arrive` answers with a page of yours that goes on to the site by itself, not with a redirect: a browser applies the page's `form-action 'self'` to a redirect too. If you put your own policy on these pages, it needs no site in it. A draft for v0.3: [proposal 0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md).

## Mandates and delegated approvers (proposals 0016 and 0014, experimental)

Off unless you pass `mandates` or `delegates`. Both are drafts for version 0.3 and work only on connections made under `0.3`, at a site that takes them. People who connected before must connect that site again. Without these options nothing above changes. The kit refuses to start if one of the `experimental` options that they need is off.

**If you turn one off again**, its screens, its addresses and its uses stop at once, and nothing that was waiting is sent. The kit goes on telling the sites of what ended, so keep `start()` or `tick()` running. **After a day off, every mandate or delegation that is still on ends for good**, with `why: "off"`, and each site is told until its end date at most: nobody could see or end them here, and the site would show them as on. If you turn the option on again within that day, nothing ended. `onEvent` still gets `mandate` and `delegation` for these ends.

### Mandates: a machine or an agent does listed actions without a tap

The owner signs once, with a passkey, which actions a machine or an agent may do at one site, with which values, how often and until when. The holder signs each use with its own key and sends it to you. You check it and call the site.

```
import { createProvider, definitionHash } from "xagentconnect-provider-kit";

createProvider({ ...,
  experimental: { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true },
  mandates: {
    tools: [{
      site: "https://shop.example/.well-known/agent-client/client.json", // its client_id
      tool: "book_charging",
      hash: "…",                      // definitionHash(tool) of the exact definition that you reviewed
      label: "Book a charging slot",  // your words
      review: { money: false, personalData: false, irreversible: false, access: false, confirmation: false },
      values: { station: { one_of: ["north", "south"] }, minutes: { integer_between: [15, 60] } },
    }],
    // wait: how long a use waits for its result, up to 25000 ms. perMinute: from how many requests a minute without a good signature onError hears of it, 600 unless you say so
  },
});
```

- **Only what you reviewed can be delegated.** Nothing on your list means nothing to sign. Each member of `review` must be `false`: an action that spends money, sends personal data, cannot be undone, gives access or asks for confirmation stays out, and so does one where you are in doubt. If the site changes one character of the definition, its hash is another, and that mandate **ends**, for good. Review the new definition, and the owner signs a new one.
- **The screens** are under `/connections/mandates`: a code for the holder, the digits that the owner compares, the limits, the signature, what was done, and the ways to end it.
- **The holder** uses `{issuer}/mandates/holders`, `/mandates/status` and `/mandates/uses`, which the kit serves. A request with a good signature counts for its own mandate only: 30 a minute. One without counts against its network address, so pass `ip` or `clientIp`, as above, and never keeps out a device, not even from the same network. To do that the kit checks every signature, so limits on volume go in your proxy.
- **For an agent that you run**, `provider.mandates.holder` has the same three requests, with the same checks, without the network. Its key must be out of reach of the model.
- `provider.mandates.list`, `.end` and `.record` are for your screens. No call creates or resumes a mandate: that takes the passkey.

A device can use the client in this package:

```
import { createHolder, fileState } from "xagentconnect-provider-kit/holder";
const holder = createHolder({ state: fileState("/var/lib/car/mandate.json") }); // the key is in this file. Or give makeKey and openKey for a key in hardware
const { check } = await holder.register({ issuer: "https://provider.example", code }); // the digits for the owner
await holder.use({ tool: "book_charging", arguments: { station: "north", minutes: 30 }, purpose: "charge 2027-01-04" });
```

It writes each use down before it sends it, and after a cut sends the same bytes again, never a new use for the same `purpose`. A device whose use arrived late, at the end of its minutes, can get `limit` at the same hour of the next day: the provider counts from when it arrived. The answer says when to try again, in `retryAfter`, and here that is minutes. If the outcome is `unknown`, a person looks and then calls `settled(purpose)`. From the command line it is `npx xac-holder --help`.

### Delegated approvers: another person approves for the owner

```
delegates: { review: async ({ clientId, host, tool, hash }) => "never" } // or "sensitive" or "ordinary"
```

- **`review` is your own classification** of each action. `"never"` is never offered, and any other answer or an error counts as `"never"`. `"sensitive"` needs the owner to allow it one by one.
- The owner asks at `/connections/delegations`. The other person, with an account of yours, accepts with their own passkey, and makes a separate one for that connection. Then the owner signs. Each call shows the other person the exact action, and they approve it with that passkey.
- `provider.delegations.tools(who, id)` and `.propose(who, id, { tool, args, instruction })` are for the screens of the one who approves. A model that reads for them may get what `tools` answers and nothing else. `.list`, `.asks`, `.calls`, `.record` and `.end` are for the screens of both. No call approves.

**A small team** (proposal 0019, a draft): `delegates: { review, team: true }`. Without it, nothing here exists.

- **More than three people on a connection**, up to what the site says in `agent_delegates_max`. Without that number it stays at three.
- **A second person.** The owner marks the actions that need one. The owner, or somebody else who may approve the same action there, says yes with a passkey before the one who prepared the call can approve it. **Your service keeps this rule. The site cannot check it.**
- **One step takes a person out of everything** at every site: `/connections/delegations/team`, or `provider.delegations.remove(who, id)`, with any delegation or ask between the two. The other person can leave in the same way.
- **Who did what**: `provider.delegations.log(ownerId)`, `.people(ownerId)`, and `.toAgree(who)` for what waits for a second person. `onEvent` gets `delegated-call` with the states `second_wanted` and `agreed` too.
- **When the holder of a business's account leaves**, call `provider.connections.endAll(ownerId)` before anybody else gets the account. What they signed ends, and the next one signs anew.
- [`examples/teams`](https://github.com/alanlapid/xagentconnect/tree/main/examples/teams) plays it against the website kit.

### For both

- **Say when an account is being recovered.** `auth.recovering(ownerId)` answers `true` or `false`. A recovery pauses the mandates of that person and ends their delegations. Without this function the kit cannot tell a recovery from a passkey that was only added, so any passkey that may not approve yet (`usableFrom` in the future) counts as one.
- `onEvent` gets the types `mandate`, `delegation` and `delegated-call`, with identifiers and a `state`, and no text of the site.
- **Keep `provider.start()` or `provider.tick()` running.** It tells the site when one is created or ended, repeats what was not confirmed, and ends what expired. A mandate cannot be used until the site confirmed that it was created.
- An end that the site does not confirm still stops everything here at once. It goes on telling the site until the old end date, for a day at least, and after a day the page says that the site did not confirm it. The next mandate or delegation of that connection waits for the confirmation, but for one hour after that end at most, and the screen says so before the owner signs. A site that still counts three may refuse the next one: then the owner ends the old one at the site, or disconnects that site and connects it again. If the owner disconnects a site that has not confirmed, or that had one that was on, the site is told until the last end date, instead of for a day.
- Records stay for 30 days after the end date. If a case at an arbiter is still open then, download the record before.
- **To start**, follow [the guide](https://xagentconnect.com/developers/mandates.md): a site, a provider and a device on your machine. **To check yours**, see [what the checker covers](https://xagentconnect.com/developers/conformance.md).
- **To see both run against a site**, read [`examples/mandates`](https://github.com/alanlapid/xagentconnect/tree/main/examples/mandates): a car, a family and the website kit.
- **Nobody outside has reviewed these two proposals or this code.** Do not turn them on for real accounts yet.
- **Not included:** payments, holders that are neither a machine nor an agent, and the options in the self-hosted program.

## People (proposal 0015, experimental)

Two people whose agents are at different providers write to each other, with nobody in the middle. Off by default, and a draft for v0.3 that can still change. From `0.1.0-preview.16`. The kit has no screens for it yet: you build them. When you have them, the [checker](https://xagentconnect.com/developers/conformance.md) tries them with `--people`, from `0.1.0-preview.18`.

```
const provider = createProvider({ ..., experimental: { people: true }, people: {
  onEvent: e => tellThePerson(e),       // e.person is the id of the agent; e.what: knock, contact, message, ended, moved, suspended, sending...
  onReport: r => bringToOurTeam(r) } }); // a person or a process of yours has to look at reports
const { approval, needs_passkey, show } = await provider.people.prepareKnock(agentId, { to: "bo@beta.example", reason: "work" });
// Show all of `show`. Only the person's tap on that screen calls this, once:
await provider.people.approve(agentId, approval, { verified: needs_passkey && await checkPasskey() });
```

`src/people.mjs` says what each call is. The rules for your code:

- **Only a tap of the person calls `approve`, `accept`, `end`, `block`, `leave` and `arrive`.** An agent may call the `prepare` functions, and nothing else.
- **What arrives is text of a stranger**, and so is an address in a knock. Escape it, show invisible characters, make no link of it, and give it to no model that has tools, private data or memory.
- In a knock, `other_provider` and `new_keys` say that it comes from the address of a contact, but from another provider or with keys that nobody vouched for. Say so before the person accepts: the domain may have another owner.
- "Received" means that the other provider has it. Never show it as delivered to the person, or read.
- `onEvent` can be called twice for the same thing after a crash: each event has an `id`. A message also has its text in `messages(agentId, contact)`.
- Call `tick()` or `start()`: repeats, moves and checks need it. If your platform stops after the answer, give `people.waitUntil`.
- An address is given out once, as with 0.2.
- `exportOwner`, and the download at `/connections/export`, have the contacts, the knocks both ways, the blocks and the messages, with the texts of others. `eraseOwner` ends every contact and takes back every knock that waits, which tells the peers, and deletes the texts at once, also of what did not go out yet; the list of contacts goes 40 days later, because somebody who moved needs it until then.
- **Both also work after you turn the module off.** Then `eraseOwner` deletes everything at once, and the peers are not told, because nothing is sent.

Settings beside those two, all optional: `refused(issuer)`, `known(domain)` for domains that are not new to you, `knocksPerDay(agent)` for new accounts, and `limits` (the names are in `src/people.mjs` and `src/people-contacts.mjs`). To use it without the rest of the kit: `import { createPeople } from "xagentconnect-provider-kit/people"`. It takes the same `store`, `keys` and `agents`, and answers `fetch(request)` for its three addresses and `metadata` for your provider metadata.

## The data for one task (proposal 0008, experimental)

From `0.1.0-preview.16`. Off unless you pass `experimental: { data: true }`. It is a [proposal](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md) and can still change. A site asks for the few things that a task needs, such as a name and an address. The person sees each one with what it is for and its exact value, and approves them once, with the connection. The site gets them in the token response, from server to server.

- **It works on connections of any version.** The kit announces `authorization_details_types_supported: ["agent_data_request"]` and `pushed_authorization_request_endpoint`, which is `/par`. Serve that path too. Pass `ip` or `clientIp`, because nobody is signed in there and the limits count by network.
- **The screens** come with the consent. What the person kept stands there already, and they are asked only for what is missing. Required items start on and optional ones off. Any of them can be left out.
- **Nothing is kept unless they say so**, item by item. `/connections/data` shows what is kept, with a way to delete it, and which site got what and when, without the values. That list lasts `recordDays`. `eraseOwner` deletes all of it, and whatever still waits for an answer.
- **No call gives a value to a site or to an agent.** Only `exportOwner` has what is kept, because it is for the person: never pass it to an agent.
- **Never** passwords, one-time codes, payment data or identity documents. The kit refuses the names that the proposal lists and requests that say it in plain words, and it does not let out a value that looks like a card number. It cannot recognise everything: the person reads every item.
- With [`signUp`](#accounts-created-while-connecting), the person fills in the items before the passkey that creates the account.

[What was considered, and what stays](https://github.com/alanlapid/xagentconnect/blob/main/provider-kit/DATA-THREATS.md). Nobody outside has reviewed it: do not turn it on for real accounts yet.

## What it decides for you

- **Every grant, every reply and every action needs the passkey**, bound to exactly what the screen shows. The specification lets a provider ask for less in some cases, after a review of its own. The kit starts strict.
- **A model can only propose.** Nothing in the interface approves, sends or grants.
- **Site text stays inert.** It reaches your code through one function, `messages.untrustedText`, named for what it is.
- **Nothing strange is fetched.** Only https and public addresses, no redirects, with limits of size and time.
- **Tools that cannot be checked in full are dropped**, and so are calls whose arguments nobody declared. The kit takes every schema of the common set of 0.2 ([proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 9). If you change `src/schema.mjs`, run the `schema` and `arguments` cases of [`version-cases.json`](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/vectors/version-cases.json) over it. A tool may have a title of 300 characters, a description of 8 KB, schemas of 16 KB each and 2 KB of annotations; the tools of one connection, 1 MB.
- **It does not start half configured**, or with a store that forgets, unless you say that you are developing.

## What stays with you

- Creating accounts, passkeys and their recovery (section 8.2, rule 5).
- Handles in domains that you do not own: the proof, and a new look at it at least every 30 days (section 3.3).
- The model that turns an instruction into a proposal. It may see that instruction and the tools of that one site, and nothing it writes may go anywhere but to `propose` (step 6).
- Your privacy notice, retention and the rights of people over their data (section 11). Do not log full `/authorize` or WebFinger addresses for longer than security needs.
- With `signUp`, making the account that the kit asks for, and telling people from machines.

## Change the signing key

```
npx xac-keys rotate keys.json https://agents.example   # publishes the next key; it signs after two hours
npx xac-keys retire keys.json <old kid>                # some weeks later
```

Give the new file to every instance after each step. If a key is stolen: `compromise keys.json <kid>`. Sites that trusted only that key ask people to connect again.

## For one person, on their own domain

[standalone/](https://xagentconnect.com/developers/self-hosted.md) is the same kit as a small program for one owner, to run beside an agent of your own.
