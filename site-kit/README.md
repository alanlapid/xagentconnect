# Site starter kit

Let the people who use your website connect their own AI agent, from any provider. The kit is the website side of xAgentConnect v0.1. You put it in front of the Node server you already have.

**Preview, not yet for production use.** It runs on one machine against the two local providers of this repository, and the conformance checker reports `0 failed` with a real connection there. No independent review has been done, and it has not been tried against a provider on the internet.

You bring three things: **your accounts**, **your database** and **what agents may do**. The kit does the rest: your site's identity, finding the provider from a handle, consent and tokens, messages, and checking every call before your code runs.

Node 20 or later. No dependencies. Licence: Apache-2.0.

## From zero to 0 failed

This part uses the example shop, and needs **the whole repository**, not only this folder: the demo provider and the checker are in other folders of it. To start from the npm package in a project of your own, go to [Put it in your site](#put-it-in-your-site).

```sh
git clone https://github.com/alanlapid/xagentconnect && cd xagentconnect
```

From there, in three terminals:

```sh
# 1. A provider on this machine. It prints a setup link
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json

# 2. An example shop built on the kit
npm run dev --prefix site-kit
```

1. Open the setup link and create the account of the agent's owner. It saves a passkey for `provider.localhost`.
2. Open `http://localhost:3000`, press **Connect Agent**, type `alan@provider.test` and approve with the passkey.
3. Send a message. At `http://provider.localhost:4101/`, answer it, press **Prepare a proposal** and approve it.
4. Back at the shop, the order waits for your own confirmation, because cancelling cannot be undone.

Then the checker, with that connection. It runs a real action on the example shop:

```sh
# 3. The same as: npm run check --prefix site-kit
node conformance/xac-check.mjs site \
  https://your-site.example/.well-known/agent-client/client.json \
  --map https://your-site.example=http://localhost:3000 \
  --connection conn.json --call hold_order --args '{"order_id":"A-101"}'
```

The last lines say `0 failed` and `Result: PASS (local)`, and list what was not checked. Delete `conn.json` afterwards: it holds the test keys.

## Put it in your site

You need Node 20 or later and nothing else of this project. In your project, or in an empty folder to try it first:

The end notice (proposal 0003), the repeat of an unconfirmed Disconnect, `signIn` and `agents.confirm` are from website kit 0.1.0-preview.2 and later.

```sh
npm install xagentconnect-site-kit@preview
```

The code is yours to read and change.

### 1. Make your site's key

```sh
npx xac-site-keys create site-keys.json
```

It is a private key. Keep it in your secret manager, never in the repository.

### 2. Add the kit to your server

Two files. `server.mjs` is the part that you keep:

```js
import http from "node:http";
import { createSiteKit, ActionRefused } from "xagentconnect-site-kit";
import { store, accountOf, orders, pages } from "./my-site.mjs"; // yours

const agents = createSiteKit({
  origin: "https://shop.example",
  name: "Example Shop",
  keys: JSON.parse(process.env.XAC_SITE_KEYS),
  store,
  account: req => accountOf(req),          // the id of the signed-in account, or null
  actions: [{
    name: "hold_order",
    description: "Puts an order on hold so it does not ship yet. You can release it on the shop's page.",
    inputSchema: { type: "object", properties: { order_id: { type: "string", pattern: "^A-[0-9]{1,6}$" } },
      required: ["order_id"], additionalProperties: false },
    async run({ order_id }, { account }) {
      if (!await orders.hold(account, order_id)) throw new ActionRefused("There is no such order on this account.");
      return `Order ${order_id} is now on hold.`;
    },
  }],
  // Only while you try it on this machine. Take both out when you have a store that lasts (step 5)
  development: true,
  local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://localhost:4000" } },
});
agents.start();                            // keeps idle connections alive, repeats an unconfirmed end, and looks at your `providers`

http.createServer(async (req, res) => {
  if (await agents.node(req, res)) return; // before anything that reads the body
  await pages(req, res, agents);
}).listen(process.env.PORT);
```

`my-site.mjs` stands in for what your site has already: accounts, orders and pages. Write your own in its place:

```js
// my-site.mjs: a stand-in, to try the kit. Everything is lost when it stops
import { randomBytes } from "node:crypto";
import { createMemoryStore, inert } from "xagentconnect-site-kit";

export const store = createMemoryStore();  // for development only: see step 5

// A session: a random value in a cookie, which this server knows the account of
const sessions = new Map();
const sessionOf = req => /(?:^|; )session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
export const accountOf = req => sessions.get(sessionOf(req)) ?? null;

const list = [{ id: "A-101", account: "ann", state: "not shipped" }, { id: "A-102", account: "bob", state: "not shipped" }];
export const orders = {
  async hold(account, id) {                // only an order of this account
    const order = list.find(o => o.id === id && o.account === account);
    if (order) order.state = "on hold";
    return !!order;
  },
};

export async function pages(req, res, agents) {
  const send = (status, body, headers) => res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }).end(body);
  if (req.method === "POST" && req.url === "/sign-in") { // your site checks a password or a passkey here
    const id = randomBytes(32).toString("base64url"); sessions.set(id, "ann");
    return send(303, "", { location: "/", "set-cookie": `session=${id}; HttpOnly; SameSite=Lax; Path=/` }); // and Secure, on https
  }
  if (req.method !== "GET" || req.url !== "/") return send(404, "Not found");
  const account = accountOf(req);
  if (!account) return send(200, '<form method="post" action="/sign-in"><button>Sign in as Ann</button></form>');
  const agent = await agents.connection(account), live = agent && !agent.suspended;
  send(200, `<h1>Example Shop</h1>
${list.filter(o => o.account === account).map(o => `<p>Order ${o.id}: ${o.state}</p>`).join("")}
${agent ? `<p>Your agent: ${inert(agent.handle)}${live ? "" : " (the connection ended)"}</p>
<form method="post" action="/agent/disconnect"><button>Disconnect</button></form>` : ""}
${live ? "" : `<script src="/agent/connect-agent.js" defer></script>
<connect-agent action="/agent/connect"></connect-agent>
<noscript><a href="/agent/connect" translate="no">Connect Agent</a></noscript>`}`);
}
```

Start it, and open `http://localhost:3000`:

```sh
PORT=3000 XAC_SITE_KEYS="$(cat site-keys.json)" node server.mjs
```

To connect an agent to it, run a provider on this machine too. In a second terminal, in the same folder:

```sh
npm install xagentconnect-provider-kit@preview
SITE=https://shop.example=http://localhost:3000 npm run dev --prefix node_modules/xagentconnect-provider-kit
```

It prints a link and a code: make the account of the agent's owner there. Then sign in at your site, press **Connect Agent** and type `you@provider.test`. At `http://localhost:4000/ask`, choose `hold_order` with `{"order_id":"A-101"}` and approve it.

What the kit needs from your own code:

- **`account(req)`** answers an id of the account as text that never changes and never passes to somebody else: not an email address, and not the id of the session. `null` for whoever is not signed in. It can be `async`.
- **`run`** looks for the order among those of `account`, as `orders.hold` does. The id of an order comes from outside.
- **`pages`** comes after the kit, for every address that is not the kit's.

In Express: `app.use(agents.node)`, before any body parser.

### 3. Show the button

The page of step 2 has it already:

```html
<script src="/agent/connect-agent.js" defer></script>
<connect-agent action="/agent/connect"></connect-agent>
<noscript><a href="/agent/connect" translate="no">Connect Agent</a></noscript>
```

The button says only **Connect Agent**. Do not add a logo, a provider's name or other words ([Appendix A](../spec/xagentconnect-v0.1.md)). Once `agents.connection(account)` answers a connection, show its handle, and a form that posts to `/agent/disconnect`.

**People without an agent** (specification 6.6, optional). Name the providers you offer with `providers: [{ name, issuer }]`, and put `await agents.providers()` inside the button as `<data value="issuer">Name</data>`. It answers only those of your list that said they can create an agent when the kit last looked. The kit looks when you call `start()`, once an hour after that, and in `tick()`; never because somebody opens a page, so no provider learns of a visit. Before the first look the list is empty. The panel shows the address field first, preselects nobody, and the person returns connected. Offer more than one when you know more than one.

The person comes back from another site, so your session cookie must be `SameSite=Lax`. With `Strict`, `account(req)` finds nobody on the way back and the kit refuses the connection.

Browsers must send `Origin` with these forms, so do not serve the pages that hold them with `Referrer-Policy: no-referrer`. If your pages have a Content-Security-Policy with `form-action`, remember that it also covers the redirect to the provider, which can be any https address.

#### An address is not an identity

An address can pass to somebody else, as a telephone number does. Keep `sub` with `issuer` if you store who an agent is, never the handle ([proposal 0013](../proposals/0013-version-0.2.md), section 6). When an account connects an address that it knew with another agent behind, the kit shows a page that says so before it goes on to `after`, and `connection(account).addressChanged` stays `true` for that connection. To know it, the kit keeps two hashes for each of the last 20 addresses of an account, also after a disconnection: one record of the kind `address`, whose id is the base64url SHA-256 of the account id. Delete it with the account. Another account is told nothing: do not tell it either that somebody here had that address before.

### 4. Write to the agent

```js
const { id } = await agents.send(account, "Your order has shipped.");
const { replies, done, next } = await agents.replies(account, id); // [{ id, text, ai }]
```

A person decides about each reply, so it can take days or never come. Call `replies` whenever you show the page: the kit asks the provider at most every 30 seconds, and less often while nothing changes. Treat the text as input from a stranger: `inert(text)` prepares it for HTML. If `send` fails with the code `unknown`, `busy` or `unavailable`, try later with the same message: `agents.send(account, text, { messageId: error.messageId })`.

### Hear at once (proposal 0009)

Off unless you pass `experimental: { bell: true }` and `onUpdate`. It is a [module of v0.2](../proposals/0009-doorbell.md), not part of v0.1.

```js
const agents = createSiteKit({ ..., experimental: { bell: true }, onUpdate: ({ account, id, replies, given }) => tellThePage(account) });
```

A provider that supports it rings at `/agent/events` when your message has a reply or the person lent a datum. It works on connections made under version 0.2 ([which one](#which-version)). The kit checks the signature, asks the provider and calls `onUpdate` if there is something new, once. It takes 60 rings a minute for each connection, in each process, and tells a provider that sends more to wait; it says the same if your store cannot be reached. Showing it in an open browser page is your side. Keep calling `replies` as before: a ring can be lost, and other providers do not ring. The kit answers the provider before your function runs, so it needs a server that keeps running.

### Know at once when the person ends the connection (proposal 0003)

Without it your site finds out at its next request to the provider, so until then it goes on showing the agent as connected and keeps what was lent. Off unless you pass `experimental: { revocationNotices: true }` and `onEnded`. It is a [module of v0.2](../proposals/0003-revocation-acknowledgement.md) and works on connections of either version, made after you turn it on, with providers that support it.

```js
const agents = createSiteKit({ ..., experimental: { revocationNotices: true },
  async onEnded({ account, handle, actions, by, reconnected }) {   // actions: [{ approvalId, status }]
    await myQueue.cancel(actions.map(a => a.approvalId));      // what you do later because of the agent
    await myTables.deleteCopiedFromAgent(account);             // and what you copied
  } });
```

When the person disconnects, blocks your site or deletes their account, the provider sends a signed notice to `/agent/events`. The kit checks the signature with the keys it pinned for that connection, the site it is for, the time and that it was not used before. Then it ends that connection and no other, deletes what was lent, calls `onEnded` and answers with a signed statement of what became of each action: `stopped`, `already_executed`, or `received` while something is not settled, or when its record may be gone and the kit cannot tell any more. A notice that is not good changes nothing and gets one answer for every reason.

- **The provider shows that statement to the person, so it has to be true.** If `onEnded` throws, takes over 5 seconds or answers `false` (something still runs), the kit says `received`, and the provider comes again for a day. Your function can therefore be called more than once: make a repeat harmless. `reconnected: true` says that the account already has a newer connection: leave that one alone.
- **In `run`, ask just before the effect**: `if (!await stillConnected()) return;`. It is in the second argument. After `false`, do nothing: the kit records that nothing was done. An action that is running and never asks is `received` until it returns.
- **Return only when the effect has happened.** An action that hands its work to a queue and returns counts as done.
- **An action that waits for the person on your own page** says so with `ran({ status: "awaiting_confirmation", arguments, recipients: [] })`. When the person confirms, call `await agents.confirm(account, approvalId)` first and go on only if it is `true`. It is `true` once, for 31 days, and `false` when the connection has ended.
- **Your own Disconnect button calls `onEnded` too**, and so does `agents.disconnect(account)`, with `by: "site"`, also when the connection is of before you turned this on or the provider sends no notices. The provider sends no notice of an end that began at your site, so the kit tells your code itself. `actions` then has only those that were not settled. If your function fails or answers `false`, the person is disconnected all the same, and `start()` or `tick()` calls it again for about two days. Connecting another agent in the place of the first calls `onConnected`, not this. It can take up to 5 seconds longer while your function runs, and a repeat is possible, so make it harmless; if your code already cleans up around `agents.disconnect()`, remove the duplicate. From website kit 0.1.0-preview.4.
- The kit keeps the name of an ended connection, its account, its handle, the pinned keys and the outcome of its actions for about two days, only to answer repeats.

### A playbook (proposal 0007)

Off unless you pass `experimental: { playbook: true }` and a `playbook`. It is a [module of v0.2](../proposals/0007-site-playbook.md), not part of v0.1.

A playbook says in public what your site may start with a connected agent. The person turns on each part of it at their provider, or none. Start from the template for reservations, [`playbooks/reservations.json`](playbooks/reservations.json), and change its words: they are what people read before they turn it on. It needs an action called `move_booking`, which you write: the example has one. The kit adds your `client_id`, serves it at `/.well-known/agent-client/playbook.json`, and does not start if something in it is wrong.

```js
import playbook from "xagentconnect-site-kit/playbooks/reservations.json" with { type: "json" };

const moveBooking = {                              // the names that the template uses
  name: "move_booking",
  description: "Moves a booking you have to another time that is free.",
  inputSchema: { type: "object", properties: { booking_id: { type: "string", pattern: "^R-[0-9]{1,6}$" },
    slot: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$" } },
    required: ["booking_id", "slot"], additionalProperties: false },
  async run({ booking_id, slot }, { account }) {   // bookings.move is yours: only a booking of this account, only a free time
    if (!await bookings.move(account, booking_id, slot)) throw new ActionRefused("That booking or that time is not there any more.");
    return `Booking ${booking_id} is now at ${slot}.`;
  },
};
const agents = createSiteKit({ ..., actions: [moveBooking], playbook, experimental: { playbook: true } });

const at = slot => ({ action: "move_booking", args: { booking_id: "R-20", slot } });
const { operationId } = await agents.propose(account, { category: "slot_released", subject: "R-20",
  summary: "Two other tables became free for your booking R-20.", options: [at("2027-01-14T20:30"), at("2027-01-15T20:30")],
  ifIgnored: "nothing_changes", expires: Date.now() + 2 * 86400_000 });
await agents.withdraw(account, operationId);     // the tables are gone

const { id } = await agents.ask(account, { category: "arrival_time", subject: "R-20", summary: "What time will you arrive?" });
await agents.replies(account, id);               // { given: true } once the person lent it. Call it as for any message
await agents.lent(account);                      // [{ category, subject, name, form, value, keepUntil, operationId }]

await agents.inform(account, { category: "booking_status", subject: "R-20", text: "Your booking R-20 is confirmed." });
```

- **You ask, and that is all.** If the owner approves an option at their provider, your `run` is called as for any other action. If not, you hear nothing. No answer says whether the owner allows this, saw it or refused it, so never make a service depend on it.
- **Only about something the person already has with you.** No advertising, offers, prices or payments, and no questions for passwords, card or health data. Three in a row that are refused or left alone turn it off for you.
- **To change a proposal**, call it again with the same `operationId` and a higher `revision`. A newer one about the same `subject` replaces the older one too.
- **What is lent has an end.** The kit deletes it from its store when its time ends and when the connection ends. If the person ends it at their provider, the kit finds out within about a day, or at once with [notices](#know-at-once-when-the-person-ends-the-connection-proposal-0003). All of this needs `agents.start()`, or `tick()` at least hourly: `lent()` stops answering a datum the moment its time ends, and the next `tick` removes the record. Read it with `lent()` each time and **do not copy it** into your own tables or logs: a copy is yours to delete, at the same moment. `agents.forget(account, operationId)` deletes it earlier.
- `form` is `"less"` when the person gave the coarser form.
- **One option or a choice.** With one item in `options` the person answers yes or no, for example “your battery is low: charge the car?”. With 2 or 3 they choose. Send one only if it is all you have to propose, never an option that you do not mean, and never the same thing in pieces. A “no” is silent, and it counts in the three above.
- An error with the code `not_supported` means that the provider does not read playbooks, or takes no single option (`agent_playbook_single_option_supported` in its metadata), and nothing was sent: use `send`. After `unknown`, `busy` or `unavailable`, repeat the same call with the `messageId`, `operationId` and `revision` of the error.
- If you change an entry of the playbook, everybody who had turned it on has to do so again.

### Rules in the open (proposal 0010)

Off unless you pass `experimental: { field: true }` and `field`. It is a [module of v0.2](../proposals/0010-field-rules-and-holds.md). It works on connections of either version. You publish the rules that agents have to keep. When one is broken, the kit holds those actions for a while with a signed reason, and the person can object.

Write a draft with `rules`, `exit_tools` and `exit_url`, and make each version with `npx xac-site-rules https://shop.example draft.json rules`, which writes `rules/rules-1.json` first. Never change a file that it wrote: a change is a new version, and counts 7 days after you publish it. Pass every version; the kit leaves out by itself those that ended more than 90 days ago. A rule is for everybody alike, so with a sentence that names a host, an address or a handle the kit **does not start**, and says which rule it is. "Node.js courses" looks like one too: write it in other words. A provider reads such a file all the same.

```json
{ "exit_tools": ["cancel_booking"], "exit_url": "https://shop.example/bookings", "rules": [
  { "id": "open-bookings", "kind": "quantity", "tools": ["book_table"], "limit": 2, "per": "connection",
    "text": "At most two open bookings for each connection.", "then": "hold", "max_hold_hours": 24 } ] }
```

```js
const agents = createSiteKit({ ..., actions, experimental: { field: true }, field: {
  rules: [readFileSync("rules/rules-1.json", "utf8")],               // the exact text of every version
  open: { "open-bookings": ({ account }) => timesOfOpenBookings(account) }, // for each rule of the kind quantity
  staff: req => idOfSignedInEmployee(req),                          // or null
  onAppeal: c => tellTheTeam(c.caseId) } });

await agents.field.appeals();                                        // who waits for an answer. a.appeal.text is text of a stranger
await agents.field.answer(req, caseId, { outcome: "lifted", reason: "It was a change, not a new booking." });
await agents.field.hold(req, { account, rule: "no-shows", from });   // only for a rule of the kind conduct
await agents.field.confirm(req, caseId, { hours: 72 });              // somebody else of the team
await agents.field.lift(caseId);                                     // your program may do this
```

- **A program counts, or a person decides. Never a model.** `hold`, `confirm` and `answer` take the request of a form that a signed-in person of your team sent from your own pages. Do not call them from an agent.
- **Leaving is never held.** Put in `exit_tools` every action that cancels or undoes. No rule can name one. `exit_url` is a page where a person cancels without an agent: you make it.
- **A hold ends by itself**, after 24 hours or less. Longer, up to the `max_hold_hours` of the rule, needs two people, and an agent that is still connected. The same facts never start another. Who confirmed a hold cannot answer the appeal against it: that takes a third person, or the hold ends.
- The page of appeals is `/agent/appeals`. It asks for no account and no connection. **An appeal that nobody answers in 72 hours ends the hold.** A person can object until 30 days after a hold ended by itself, so `appeals()` can have cases that are over: your answer puts the record right and holds nothing. More than one person may object to a case; the later ones are in `appeal.more`.
- `open` answers when each thing that is open began, as a list of times. While an action with such a rule runs, other actions with one wait their turn in that connection. The turn is kept while your `run` works, for 15 minutes at most. After that, or a minute after your process stops, the next one goes on and could find a place that the first is about to take: let your own database have the last word on what is free.
- **An arbiter**, if your rules name one (`arbiter`, with its public keys). If it belongs to you, is paid by you or could gain by the outcome, `interest` has to say so: people see it beside its name. It can take a hold away, and never make it longer. Its decision comes by itself to `/agent/appeals`, and the kit applies it. `onDecision: c => ...` tells you. When somebody objected, `await agents.field.file(req, caseId)` gives you the signed file for the arbiter, for a signed-in person of your team to send, as `application/jwt`, to the `files_url` of the arbiter if it has one. The arbiter can ask you for it: `onFileRequest: c => ...` tells you, and then `file` works also if nobody objected. Nothing is sent by itself. It has hashes, times and signatures, and not what the person wrote or booked, but the `reason` that your team wrote is in it, and the arbiter reads it. The kit reads each file as an arbiter would before it gives it to you: one that would not be read is refused with an error that says why, and not sent. `opposed` in `appeals()` and `list()` says that two decisions contradict each other. Do not publish it.
- **What an arbiter can uphold** needs calls that the provider signed. A `rate` or `repeat` hold of this kit names them all. A `quantity` hold names only the call that was one too many, and a `conduct` hold only your own records, so an arbiter cannot uphold those: they go on until they end, or until it lifts them.
- **Never change a byte of a rules file that you published**, not even a space. Holds name its hash, and after a change they stop nothing at the provider. `rulesFile` makes the next version.
- For the arbiter the kit keeps the signed token of each call for as long as a rule counts it, and those of a case until 30 days after its end. They are a kind of record of their own, `piece`. Your own records stay with you: the file has an opaque reference of each, and `appeals()` and `list()` show which record it is.
- **To delete an account**, call `await agents.field.erase(account)` too. It deletes the cases that are over and all the signed calls. A hold in force goes on until it ends, without the name of the account, the words of the objection or your records.
- **Limit how often one address on the network may call `/agent/appeals`**, in your proxy or host. Checking a signature costs work, and the kit does not know who calls.
- Another company can sign for you: list it in `signers`, with its own key, and pass `signer: { id, kid, sign }`. You still answer for it.
- The kit has no list of accepted providers, and does not count for a whole provider (`per: "provider"`).

A whole example: [`examples/fair-field`](../examples/fair-field/README.md).

### Signed messages (proposal 0011)

`experimental: { messageProofs: "sign" }` signs each message for that person and that content, so that it can be shown later that you wrote it and that nobody changed it. `"promise"` also says so in your client metadata: from then on, a provider that checks refuses a move that comes without your signature on a connection of 0.2, so a stolen access token is not enough to send one. Deploy `"sign"` first and `"promise"` later. To stop, go back to `"sign"`, wait a few days, and then turn it off. [Proposal 0011](../proposals/0011-signed-site-messages.md).

### Checking that the person approved (proposal 0001)

In v0.1 a call proves that the provider sent it, not that the owner approved it. With this option the owner makes a passkey for your site when they connect, signs each action with it, and the kit checks the signature before `run` is called. It is a [module of v0.2](../proposals/0001-verifiable-owner-approval.md): off unless you turn it on, and it can still change.

```js
createSiteKit({ ..., actions, experimental: { approvalProofs: "required" } });
```

| Value | A provider with proofs | A provider without them |
|---|---|---|
| `"required"` | every action needs a valid proof | the person can connect and read messages; no actions |
| `"requested"` | every action needs a valid proof | actions work as in v0.1 |
| left out | v0.1 | v0.1 |

A provider that says it gives proofs, or gave a key for this person before, gets no actions on a connection without one.

`run` gets `approval` in its second argument: `"webauthn-1"` if the passkey registered for this connection signed this action, or `"provider_statement"`. `connection(account).approvalProof` says whether a key is recorded. `onConnected` gets `approvalKeyChanged: true` when a new connection brought another key: tell the account holder by a way the provider does not control.

**What it does not prove:** that the person saw what was signed, or that the key is theirs. A provider that is dishonest when the person connects can give a key of its own. Keep your own confirmation for what is irreversible or financial. Say "signed with the passkey registered for this connection", never "signed by the user".

Connections made before you turn on `"required"` have no key: their actions are refused until the person connects again.

### 5. Give it a store

`createMemoryStore()` is for development only: a restart loses every connection. A real site needs one that lasts. On Postgres, the [provider starter kit](../provider-kit/) has one that fits, with its two tables:

```js
// npm install pg xagentconnect-provider-kit@preview
import pg from "pg";
import { createPostgresStore, POSTGRES_SCHEMA } from "xagentconnect-provider-kit";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(POSTGRES_SCHEMA);         // better with your migrations. It changes nothing that is there
export const store = createPostgresStore((text, params) => pool.query(text, params));
setInterval(() => store.prune().catch(console.error), 86400_000); // deletes what expired
```

On another database, write five functions. They are described at the top of [`src/store.mjs`](src/store.mjs), and the memory store in that file shows each in a line or two. Yours must also:

- **Last.** What `create` or `replace` said it wrote is there after a restart. Never use a cache that may drop records before `expiresAt`: a call token could then work twice.
- **Be one for all.** Every instance of your site uses the same store, and reads the current data, not a replica that lags. That is what makes a call token and an approval work once.
- **Decide in the database.** `create`, `replace` and `take` are one atomic statement each, such as `insert ... on conflict do nothing`, `update ... where version = $1` and `delete ... returning`. Never read first and write after.
- **Forget on time.** A record past its `expiresAt` is never answered, and its id can be created again. One without `expiresAt` stays until it is taken or replaced.
- **Find by date.** `due` needs an index on `kind` and `at`.

A version is opaque: a number, an ETag or a random text all do, as long as it is another one after every write. Let the kit test yours:

```js
import { checkStore } from "xagentconnect-site-kit/store";
console.log(await checkStore(yourStore)); // [] means that nothing wrong was found
```

**The store holds access and refresh tokens.** Protect it like your sessions. To encrypt them, wrap the five functions.

### 6. Check your own site

What your site publishes, with the site of step 2 running and the provider kit installed:

```sh
npx xac-check site https://shop.example/.well-known/agent-client/client.json \
  --map https://shop.example=http://localhost:3000
```

It says `0 failed`, and lists what was not checked. **The checks of messages and calls need a connection that the checker can use**, and only the demo provider saves one. It comes with [the whole repository](https://github.com/alanlapid/xagentconnect) and with [the download](https://xagentconnect.com/xagentconnect-kit.tar.gz), not with the npm packages. Point your test configuration at it:

```js
development: true,
local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } },
```

```sh
# In the folder of the repository or of the download
npm run demo -- --site https://shop.example=http://localhost:3000 --save conn.json

# In another terminal, there too, once alan@provider.test is connected to your site. It runs a real action
node conformance/xac-check.mjs site https://shop.example/.well-known/agent-client/client.json \
  --map https://shop.example=http://localhost:3000 \
  --connection conn.json --call hold_order --args '{"order_id":"A-101"}'
```

Use your own origin and one of your actions. Delete `conn.json` afterwards: it holds the test keys.

`local` and the memory store are refused without `development: true`, and always when `NODE_ENV` is `production`.

### A receipt for each action (proposal 0004)

The site signs what it ran and for whom, and the owner can show it to somebody else. Off unless you turn it on.

```js
createSiteKit({ ..., actions, experimental: { approvalProofs: "required", receipts: true } });
```

In `run`, after the effect, say what took effect. Take it from the component that did it, never from the arguments:

```js
run: async ({ booking_id, slot }, { account, ran, evidence }) => {
  const booking = await bookings.move(account, booking_id, slot);  // yours, as is keep
  if (!booking) throw new ActionRefused("That booking or that time is not there any more.");
  ran({ arguments: { id: booking.id, date: booking.date }, recipients: [{ kind: "email", value: booking.sentTo }], reference: booking.ref });
  await keep(booking.id, evidence); // the owner's signature and key: your half of the evidence
  return "Moved.";
}
```

Call it once. Without `ran` an action that ran gets no receipt, and the provider tells the owner that none came. A refusal (`ActionRefused`, or arguments that do not fit) is signed as `not_done`; if `ran` was called before the refusal, nothing is signed. When you [change the key](#the-options), list the old one in `retiredKeys`, or nobody else can check the receipts it signed. An answer longer than 256 KB with its receipt loses its text, not the receipt. A status of `"awaiting_confirmation"` can be given in `ran`. A receipt is your own statement: it does not prove that it is true.

### Changing provider (proposal 0017, a draft for v0.3)

Off unless you pass `experimental: { providerChange: true }`. A person who moves their agent to another provider connects your site again, as always. With this option your site also checks the old provider's signed statement that the person moved it, and `connection()` then has `changedFrom`, so you can say "your agent moved from old.example". Permissions are given again. With `experimental.field` too, what your site held and counted against the old connection goes on against the new one: the same cases with the same end, shown by `field.of(account)`, and calls of the old connection count for the limit of a rule and never start a new hold. Only a statement that holds does this. A person who connects another agent without one starts with nothing held, as without this option. [Proposal 0017](../proposals/0017-changing-provider.md).

### Mandates: an action nobody approves one by one (proposal 0016, a draft for v0.3)

The owner signs once, with their passkey, what a machine or an agent may order at your site: which actions, with which arguments, how many times and until when. The holder signs each use with its own key, and the kit checks both signatures and counts. Off unless you turn it on. It needs signed approvals, receipts, notices of the end and your rules.

```js
const agents = createSiteKit({ ..., field: rules,
  experimental: { mandates: true, approvalProofs: "required", receipts: true, revocationNotices: true, field: true },
  actions: [
    { name: "reserve_slot", ..., mandate: { undo: "release_slot" }, run },  // may be put in a mandate
    { name: "release_slot", ..., run },                                     // undoes it: it has to be in exit_tools of your rules
    { name: "change_owner", ..., personOnly: true, run },                   // needs the person each time
  ],
  async onMandate({ event, account, id }) { await mail.tell(account, event); },  // event: "created" or "ended"
});
```

- **Choose only actions that can be undone and that move no money.** `undo` names the action that undoes it. The kit does not start if it is not one of your actions, or not in the `exit_tools` of your rules.
- **Call `ran()` in every action you allow.** Each use needs a [receipt](#a-receipt-for-each-action-proposal-0004-a-draft). Without it the use stays counted and the provider tells the owner that none came.
- **`ActionNeedsPerson`**: throw it from `run`, before any effect, when this case needs the person. The use is not counted. An action that answers `awaiting_confirmation` does the same.
- `run` gets `mandate: { id, holder }` and `approval: "mandate-1"`. Never write that the person approved that action: they signed the mandate, and something else asked for this.
- **Ask `stillConnected()` just before the effect.** It is also `false` once the mandate ended.
- The kit counts a use before `run` starts, one at a time, also with several processes on the same store. It gives it back only when nothing was done and a receipt says so.
- **An end always wins.** The kit also keeps the end of a mandate that it never saw, up to 100 for each connection. If more arrive, it takes no new mandate on that connection until the last of them would have lapsed. Those on record go on, and new ones that the owner tries meanwhile do not make that longer. A person who connects again starts without that.

### Delegated approvers: another person approves (proposal 0014, a draft for v0.3)

The owner names somebody else, with their own passkey, who may approve some of the actions. It needs the same options as mandates, without the rules.

```js
createSiteKit({ ..., experimental: { delegates: true, approvalProofs: "required", receipts: true, revocationNotices: true },
  onDelegation({ event, account, id }) { /* tell the account holder */ } });
```

`run` gets `delegation: { id, delegate }` and `approval: "delegated-webauthn-1"`. `personOnly: true` keeps an action for the owner. Say "approved with the passkey of the delegate that the owner named", never "approved by the owner".

A connection has three delegates at most. For a team, `maxDelegates: 12` takes more, from 4 to 20, and publishes the number as `agent_delegates_max` (proposal 0019, a draft). Lowering it ends nobody. Your page lists each one without a name, by its first 8 characters: the account holder finds the name at their provider.

### The data for one task (proposal 0008, a draft for v0.3)

From `0.1.0-preview.8`. Off unless you pass `experimental: { data: true }`. It is a [proposal](../proposals/0008-data-for-one-task.md) and can still change. When somebody connects to buy or book something, you can ask for the few things that it needs. Their provider shows each one with its purpose, and they decide there. What they give arrives in the token response, not through the browser.

```js
const agents = createSiteKit({ ..., experimental: { data: true },
  policyUri: "https://shop.example/privacy",       // your privacy notice. The provider shows it
  transaction: req => cartOf(req),                 // optional: what they are doing, to get it back in onData
  dataRequests: { order: {
    task: "Send your order",
    items: [
      { name: "name", type: "text", label: "Name", purpose: "To put on the parcel" },
      { name: "postal-code", type: "text", label: "Postcode", purpose: "To deliver it" },
      { name: "tel", type: "tel", label: "Phone", purpose: "For the courier to call", required: false },
    ],
    form: "/checkout/address",                     // your own form for the same thing
    after: "/checkout/pay" } },
  onData: async ({ account, transaction, request, data }) => {
    if (data.name) await orders.setName(transaction, account, data.name.value);
  } });
```

```html
<connect-agent action="/agent/connect"><input type="hidden" name="data" value="order"></connect-agent>
<a href="/checkout/address">Fill in the form</a>
```

- **Your form stays**, as easy to find as the button. The kit does not start without `form`. The person lands there if something required is missing, if their provider does not know this, or if `onData` throws, and at `after` otherwise. `onData` runs in each of these cases, also with an empty `data`.
- **Ask for what the task needs and nothing else.** Mark the rest `required: false`, and make nothing depend on it. Use the [autofill token](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill) of a thing as its `name`. Passwords, cards and one-time codes cannot be asked for.
- **`data` has `{ form, value }` for each thing that was given.** `form` is `less` when they chose the coarser form that you offered with `less: { label, type }`. Treat every value as typed by a stranger: check that `transaction` belongs to `account`, and escape it.
- **The kit keeps no value.** You get it once. Use it only for that task, never put it in a URL or a log, and keep it as your privacy notice says.

### The list on the account page

Your account page has to show each mandate and each delegation, also one that was never used and for 30 days after its end, with a way to end it in one step. `agents.mandates` and `agents.delegates` have the same functions:

| Function | What it does |
|---|---|
| `list(account)` | what to show: `short` (the first 8 characters of its id), `provider`, who holds it, the actions, `since`, `until`, `calls`, and `ended`, which is `null` or `{ at, by }` |
| `end(account, id)` | ends it for good, without a passkey and without asking why. It undoes nothing that was done |
| `refuseAll(account)`, `allow(account)`, `refusesAll(account)` | ends all and takes no new ones; takes that back; says which |
| `file(account, id)` | your half of the evidence: what was signed, the key, the receipts and the notice of the end |
| `erase(account)` | deletes the evidence of those that ended, and answers how many |

```html
<form method="post" action="/agent/mandates"><input type="hidden" name="id" value="..."><button>End it</button></form>
<form method="post" action="/agent/mandates"><button name="all" value="refuse">End all, and take no more</button></form>
```

For delegations the address is `/agent/delegates`. [The guide](https://xagentconnect.com/developers/mandates) starts a small site with mandates, a provider and a device on your machine. A whole site with both, played against the provider kit, is in [`examples/mandates`](../examples/mandates/). Nobody outside has reviewed the two proposals or this code: do not turn them on for real accounts yet. The arguments in the list were written by somebody else: escape them. If your rules have an `exit_url`, show the list there too. Tell the account holder about each new one by a way the provider does not control, such as your own e-mail.

## What stays your job

- **Authorization.** `run` gets the account the agent is connected to. Check that what it asks for belongs to that account.
- **Confirmation.** For anything irreversible or financial, do nothing yet: return a text that says so, with the address on your site where the person confirms while signed in. A call proves that the provider sent it, **not that the owner approved it**. Never describe it as signed or approved by the person.
- **When access must end.** A connection outlives the person's session: signing out or changing a password does not end it, and `run` is called without anybody signed in. Call `agents.disconnect(account)` when you close or block an account, and offer it where the person ends other sessions. If it answers `revoked: false`, your site accepts nothing more from that agent, but the provider did not confirm: tell the person, who can look there too. The kit goes on asking the provider, after a minute and then less and less often, once a day at the least, until it confirms, the person connects that agent again, or 90 days have passed since the token was last renewed. It needs `agents.start()`, or `tick()`. For that, and for nothing else, it keeps the refresh token in a record of the kind `revoke`. The form at `/agent/disconnect` shows the person a page that says so.
- **What happened.** If `run` throws `ActionRefused`, the owner reads its text. If it throws anything else, the kit cannot know whether the action took effect. It never runs it again, and it stays in `agents.unsettled()` until your code or a person looks and calls `agents.settle(id, "what happened")`.
- **Slow actions.** After 25 seconds the provider is told that the action is still running, and it asks again. Your code goes on.
- **Patterns.** A `pattern` runs in JavaScript's engine on text from outside. Keep it simple.
- **Limits by address**, and personal data: what you keep, why and for how long.

## The options

| Option | What it is |
|---|---|
| `origin`, `name` | your public https origin, and what people call your site |
| `keys` | the content of the keys file |
| `store` | the five functions |
| `account(req)` | the id of the signed-in account as text, or `null`. Only signed-in accounts can connect |
| `actions` | `{ name, title, description, inputSchema, run }`. Leave it out to only write messages |
| `mcpPath` | where providers call, `/mcp` if you do not say |
| `after` | where the person lands after connecting, `/` if you do not say |
| `providers` | `{ name, issuer }` of the providers you offer to people without an agent. None if you do not say |
| `signIn` | where the kit sends a signed-out person who opens `/agent/connect`, with your way of [coming back](#the-agent-door), for example `/login?next=/agent/connect`. It works without the door too |
| `page(req, res, { status, code, message })` | your own error page |
| `onConnected({ account, handle, issuer, sub })`, `onError(error, where)` | to know what happens. `addressChanged: true` comes with it when [another agent has the address](#an-address-is-not-an-identity) |
| `retiredKeys` | `[{ key, from, until }]`: the **public** parts of keys you do not sign with any more, and from when to when you did, in seconds. The kit publishes them apart from the keys that sign ([0004, section 6.1](../proposals/0004-execution-receipts.md)), for whoever checks an old receipt. Never list a key that may have been stolen |
| `onEnded` | what your code does when a connection ended, at the provider or with your own Disconnect button, with `experimental.revocationNotices` ([above](#know-at-once-when-the-person-ends-the-connection-proposal-0003)) |
| `onMandate`, `onDelegation` | what your code does when a mandate or a delegation is recorded or ends, with `experimental.mandates` or `experimental.delegates` ([above](#mandates-an-action-nobody-approves-one-by-one-proposal-0016-a-draft-for-v03)) |
| `maxDelegates` | how many delegates one connection may have, 4 to 20, with `experimental.delegates`. Three if you do not say |
| `policyUri`, `dataRequests`, `onData`, `transaction` | what you ask for one task and what your code does with it, with `experimental.data` ([above](#the-data-for-one-task-proposal-0008-a-draft-for-v03)) |
| `field` | your rules, with `experimental.field` ([above](#rules-in-the-open-proposal-0010)) |
| `experimental`, `playbook` | `{ playbook: true }` with your playbook adds `inform`, `ask`, `propose`, `withdraw`, `lent` and `forget`. Off by default |
| `fetch` | a replacement for `safeFetch`, if your server reaches the internet through a proxy. **It must keep the same rules**: https only, public addresses only, no redirects, limits |

**No tariffs and no payments.** An action that changes what the person owes or will be charged, such as a change of tariff, moves money: it is out of scope, a provider should refuse it, and your own confirmation does not change that ([0.2, C.24](https://xagentconnect.com/spec/0.2/#part-3)). Offer an action that tells the tariffs, and let the person change it on your page.

**Every provider or only some.** A provider that cannot read a schema leaves the action out, and tells nobody. At the start the kit reports through `onError` each action that is outside the common set that every provider of 0.2 takes ([proposal 0013](../proposals/0013-version-0.2.md), section 9): in practice a `pattern` with look-ahead, back references, `\b` or `\p{...}`, or a very long one, or a `$ref` that stands for more than 1,000 schemas. It is offered all the same. If your actions live in another server, `commonSchemaProblem(inputSchema)` of `xagentconnect-site-kit/common-schema` says the same of each one: a text, or `null`.

`inputSchema` takes a small part of JSON Schema: `object`, `array`, `string`, `number`, `integer`, `boolean`, and `properties`, `required`, `items`, `enum`, `const`, `pattern` and the usual limits. Every object needs `additionalProperties: false`. An `integer` goes up to 2^53 - 1: declare longer numbers, such as some order ids, as `string`. The kit does not start with anything else.

The kit answers at `/.well-known/agent-client/client.json`, `/agent/jwks.json`, `/agent/connect`, `/agent/callback`, `/agent/disconnect`, `/agent/connect-agent.js` and `mcpPath`. Nobody else may be able to put files under `/.well-known/`.

**To change the key**: `npx xac-site-keys add site-keys.json`, deploy, wait at least a day, `npx xac-site-keys use site-keys.json <kid>`, deploy, and `npx xac-site-keys remove site-keys.json <kid>` with the old one a day later, so that nobody can sign with it any more. If you sign receipts, or have rules, copy its public part into `retiredKeys` first, and leave it there while an old receipt or a case may need it (for a case, 44 days after its hold began): `kty`, `crv`, `x`, `y`, `kid`, `use` and `alg`, without `d`.

## Which version

The kit speaks `0.1`, and also `0.2` once you turn on something that needs it: the playbook or the bell. It takes the highest that the person's provider also announces, and keeps it for that connection: `agents.connection(account).version`. Without one in common the connection does not start. `0.2` is v0.1 plus optional modules: [proposal 0013](../proposals/0013-version-0.2.md) says which. The provider confirms the version in the signed ID token, and the kit refuses a connection where the two differ. Turn the modules on after your people's providers speak `0.2`: on a connection made under `0.1`, `inform`, `ask`, `propose` and `withdraw` fail with the code `not_supported` and send nothing, and you can still `send` a message. Someone who connected before has to connect again. Signed approvals, receipts, rules, notices of the end and the door work under both. `0.3` is added once you turn on mandates or delegated approvers, and those two need a connection made under it. Everything of `0.2` goes on working there.

## The agent door

Off unless you pass `experimental: { door: true }`. It is a [module of v0.2](../proposals/0012-door-without-button.md), not part of v0.1. It lets a person's agent find out, without opening your pages, that your site takes connections.

```js
const agents = createSiteKit({ ..., experimental: { door: true }, connectPage: "/account/agent" }); // your page with the button
// every door leads to https://your-site/.well-known/agent-client/connect; the kit sends people on to connectPage
```

The kit then serves `/.well-known/agent-client/door.json`. Publish it at the host where your pages are: an agent that is told `shop.example` also tries `www.shop.example`, and follows no redirect. If you already publish a `poppy.json` of the Personal Agent Protocol, also add `agents.poppyExtension` to its `extensions`. Many people who come by the door are signed out. Say where your site signs them in, whole, with your own way of coming back:

```js
createSiteKit({ ..., signIn: "/login?next=/agent/connect" }); // or the https address of whoever signs people in for you
```

The kit sends them there, and your page brings them back to `/agent/connect`. The text is fixed when the kit starts and nothing of a request goes into it, so a link cannot change where it leads. Your sign-in page must itself accept only paths of your site in `next`. Without `signIn`, the kit shows a page that explains the two steps. With `connectPage`, that page is yours: send people to sign in and back from there. The page at `connectPage` must never take the agent's address from its own URL, and should let a person who is signed out sign in and come back.

## What it does not do

- **Signing in with an agent**: it connects an agent to an account that is signed in already.
- **More than one agent for each account**: a new one replaces the one before.
- **Proposals for v0.2**, except 0001, 0003, 0004, 0007, 0009, 0010, 0011 and 0012 if you turn them on.
- **Proposals for v0.3**, except 0008, 0014, 0016, 0017 and 0019 if you turn them on.
- **Event streams**: it answers every call as JSON.
- **Very many connections**: `start()` renews 200 an hour, about 33,000 in the 7 days between two renewals. With more, call `agents.tick(limit)` yourself.
- **Look-ups are limited per process** (10 a minute for each account), not across instances.

## Test it

```sh
npm test --prefix site-kit
# optional: the first section of this guide, in real Chrome with a virtual passkey
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node site-kit/test/browser.mjs
```

The tests use the demo provider and the provider starter kit, which share no protocol code with this kit but have the same author. Run `npm ci --prefix provider-kit` once before.
