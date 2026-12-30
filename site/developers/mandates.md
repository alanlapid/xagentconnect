# Mandates.

A person signs once what a machine may do at your site, within limits. A draft for version 0.3, to try on your machine.

A person signs once, with a passkey, what a machine may do at your site: which actions, with which values, how often and until when. Then the machine does it, and nobody is asked each time. This guide starts a site, a provider and a device on your machine, and has the device reserve a charger.

**Status.** Mandates are [proposal 0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md), a draft for version 0.3. Nobody outside has reviewed the proposal or this code. Try it with test accounts, and do not turn it on for real ones yet. It covers no payments.

## The three parts

| Part             | Who runs it                         | What it does                                                                                |
|------------------|-------------------------------------|---------------------------------------------------------------------------------------------|
| The **site**     | you, if you offer something         | says which actions a machine may be given, checks every use, and counts                     |
| The **provider** | you, if you give people their agent | says which actions its people may delegate, shows the screens, checks every use, and counts |
| The **device**   | the person                          | has a key of its own and signs each use                                                     |

If you build only one, run all three here, and then replace yours. You need Node 20 or later, and a browser that can save a passkey for `localhost`.

## 1. Make the folder

In a new, empty folder, save this as `package.json`:

```
{
  "name": "mandates-start",
  "private": true,
  "type": "module",
  "dependencies": { "xagentconnect-provider-kit": "preview", "xagentconnect-site-kit": "preview" }
}
```

```
npm install
npx xac-keys create provider-keys.json https://provider.test
npx xac-site-keys create site-keys.json
```

The two files with keys are private: never put them in a repository.

## 2. The site

Save it as `site.mjs`. Four things turn mandates on: the `experimental` options, the rules with `exit_tools`, `mandate: { undo }` on the action, and the list on the account page.

```
// A site that lends chargers. A machine may reserve one within the limits that its owner signed. For this machine only.
import http from "node:http";
import { ActionRefused, createMemoryStore, createSiteKit, inert, rulesFile } from "xagentconnect-site-kit";
import { readFileSync } from "node:fs";

const ORIGIN = "https://chargers.example", HERE = "http://localhost:3000", PROVIDER = process.env.PROVIDER ?? "http://localhost:4000";
const reservations = new Map(); let n = 0;

const agents = createSiteKit({
  origin: ORIGIN, name: "Example Chargers", after: "/account",
  keys: JSON.parse(readFileSync("site-keys.json", "utf8")),
  store: createMemoryStore(),             // forgets everything on a restart. A real site uses a database
  account: () => "ana",                   // who is signed in. A real site reads its own session here
  development: true, local: { browserOrigin: HERE, origins: { "https://provider.test": PROVIDER } },

  // Mandates, and the four drafts that they need.
  experimental: { mandates: true, approvalProofs: "required", receipts: true, revocationNotices: true, field: true },
  field: { rules: [rulesFile({ origin: ORIGIN, draft: { exit_tools: ["cancel_charger"], exit_url: `${ORIGIN}/account`, rules: [] } })], staff: () => null },
  onMandate: ({ event, id }) => console.log(`Mail to ana: a mandate was ${event}, ${id.slice(0, 8)}`),
  onEnded: () => console.log("The provider ended the connection"),

  actions: [{
    name: "reserve_charger", description: "Reserves a charger, free of charge.",
    inputSchema: { type: "object", properties: { station: { type: "string", enum: ["north", "south"] }, minutes: { type: "integer", minimum: 5, maximum: 120 } }, required: ["station", "minutes"], additionalProperties: false },
    mandate: { undo: "cancel_charger" },  // this line lets an owner put it in a mandate
    async run(args, context) {
      if (!await context.stillConnected()) return "";  // just before the effect: the mandate may have ended meanwhile
      const id = `R-${++n}`; reservations.set(id, args);
      context.ran({ arguments: args, recipients: [] });  // what the receipt says
      return `Reserved. Your reservation is ${id}.`;
    },
  }, {
    name: "cancel_charger", description: "Cancels one of your reservations.",
    inputSchema: { type: "object", properties: { reservation: { type: "string", pattern: "^R-[0-9]{1,6}$" } }, required: ["reservation"], additionalProperties: false },
    async run(args, context) {
      if (!await context.stillConnected()) return "";
      if (!reservations.delete(args.reservation)) throw new ActionRefused("There is no such reservation.");
      context.ran({ arguments: args, recipients: [] });
      return `${args.reservation} is cancelled.`;
    },
  }],
});

/** The account page: every mandate, and one button to end each. What it says was written by somebody else: inert() escapes it. */
async function account() {
  const connected = await agents.connection("ana"), list = await agents.mandates.list("ana");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Your account</title><h1>Your account</h1>
${connected ? `<p>Connected: ${inert(connected.handle)}, version ${connected.version}</p><form method="post" action="/agent/disconnect"><button>Disconnect</button></form>` : '<p><a href="/agent/connect">Connect Agent</a></p>'}
<h2>Reservations</h2>${[...reservations].map(([id, r]) => `<p>${id}: ${inert(r.station)}, ${r.minutes} minutes</p>`).join("") || "<p>None.</p>"}
<h2>Machines and agents that act for you</h2>${list.map(m => `<section><h3>${m.short}</h3>
<ul>${m.actions.map(a => `<li>${inert(a.tool)}${a.words.length ? `: ${a.words.map(inert).join("; ")}` : ""}</li>`).join("")}</ul>
<p>Until ${new Date(m.until).toISOString()}. At most ${m.limits.maxUses} in ${m.limits.windowSeconds / 3600} hours, ${m.limits.total} in all. ${m.calls.length} arrived.</p>
${m.ended ? "<p>It ended.</p>" : `<form method="post" action="/agent/mandates"><input type="hidden" name="id" value="${m.id}"><button>End it</button></form>`}</section>`).join("") || "<p>None.</p>"}</html>`;
}

http.createServer(async (req, res) => {
  try {
    if (await agents.node(req, res)) return;  // the addresses of the kit
    if (req.url !== "/account") return res.writeHead(303, { location: "/account" }).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(await account());
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
}).listen(3000, "127.0.0.1", () => console.log(`The site: ${HERE}/account`));
agents.start();
```

**Choose only actions that can be undone, cost nothing and send nobody’s personal data.** The action that undoes it has to be in `exit_tools`. An action without `mandate` can never be put in one, and `personOnly: true` says so aloud.

## 3. The provider

Save it as `provider.mjs`. Two things turn mandates on: the `experimental` options, and `mandates.tools`, the list of the actions that somebody of yours has read.

```
// A provider with one person. It holds mandates for their machines. For this machine only.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createKeyRing, createMemoryStore, createProvider, definitionHash } from "xagentconnect-provider-kit";
// The account of this example, with its passkey pages. A real provider already has accounts, and gives its own `agents` and `auth`.
import { createAccount } from "./node_modules/xagentconnect-provider-kit/standalone/account.mjs";

const ISSUER = "https://provider.test", HERE = "http://localhost:4000", HANDLE = "you@provider.test", store = createMemoryStore();
const account = createAccount({ store, origin: HERE, rpId: "localhost", name: "Your provider", handle: HANDLE, secure: false, layout: (title, body) => provider.layout(title, body), asset: "/connections/passkey.js" });

/** What somebody of yours read, exactly as the site serves it in tools/list. One other character, and nobody can delegate it. */
const READ = {
  name: "reserve_charger", description: "Reserves a charger, free of charge.",
  inputSchema: { type: "object", properties: { station: { type: "string", enum: ["north", "south"] }, minutes: { type: "integer", minimum: 5, maximum: 120 } }, required: ["station", "minutes"], additionalProperties: false },
  _meta: { "com.xagentconnect/mandate": { undo: "cancel_charger" } },
};

const provider = createProvider({
  issuer: ISSUER, name: "Your provider", store,
  keys: createKeyRing(JSON.parse(readFileSync("provider-keys.json", "utf8"))),
  pairwiseSecret: randomBytes(48).toString("base64url"),  // a real provider keeps this one: it makes the names that sites see
  agents: account.agents, auth: account.auth,
  registrableDomain: host => host.split(".").slice(-2).join("."),  // for this machine only. A real provider needs the Public Suffix List
  development: true, local: { browserOrigin: HERE, origins: { "https://chargers.example": "http://localhost:3000" } },

  // Mandates, and the drafts that they need.
  experimental: { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true },
  mandates: { tools: [{
    site: "https://chargers.example/.well-known/agent-client/client.json", tool: READ.name, hash: definitionHash(READ),
    label: "Reserve a charger",
    review: { money: false, personalData: false, irreversible: false, access: false, confirmation: false },  // your answers, after reading it
    values: { station: { one_of: ["north", "south"] }, minutes: { integer_between: [15, 60] } },             // the widest that an owner may choose
  }] },
});

/** The pages of the account: signing up and signing in. */
async function pages(req, res) {
  const body = []; for await (const c of req) body.push(c);
  const request = new Request(ISSUER + req.url, { method: req.method, headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]) });
  const answer = await account.fetch(request, async () => new URLSearchParams(Buffer.concat(body).toString()), { ip: req.socket.remoteAddress }) ?? new Response(null, { status: 404 });
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
}
http.createServer((req, res) => provider.node(req, res, () => pages(req, res))).listen(4000, "127.0.0.1", async () =>
  console.log(`1. Open ${HERE}/account/setup and type this code: ${await account.setupCode()}\n2. Your machines: ${HERE}/connections/mandates`));
provider.start();
```

**Nothing on your list means nothing to delegate.** `hash` is of the whole definition: name, title, description, `inputSchema` and the rest, as `tools/list` gives it. If the site changes any of it, mandates for that action end, and you read it again.

## 4. The device

Save it as `charger.mjs`.

```
// The device. Its key and its count are in the file charger.json: nobody else may read it.
//   node charger.mjs register CODE      node charger.mjs charge north 30      node charger.mjs status
import { createHolder, fileState } from "xagentconnect-provider-kit/holder";

const ISSUER = "https://provider.test", HERE = "http://localhost:4000";
/** For this machine only: the provider has no https address here. On a real device leave `send` out. */
const send = async (url, init) => { const r = await fetch(url.replace(ISSUER, HERE), { redirect: "error", ...init }); return { status: r.status, headers: r.headers, text: await r.text() }; };
const holder = createHolder({ state: fileState("charger.json"), send });

const [what, a, b] = process.argv.slice(2);
try {
  if (what === "register") console.log(`Type these digits at your provider: ${(await holder.register({ issuer: ISSUER, code: a })).check}`);
  else if (what === "status") console.log(JSON.stringify(await holder.status(), null, 2));
  // purpose: your own word for what this is for. The same purpose is never done twice when the first may have been done.
  else if (what === "charge") console.log(await holder.use({ tool: "reserve_charger", arguments: { station: a, minutes: Number(b) }, purpose: `charge ${new Date().toISOString()}` }));
  else console.log("register CODE, charge STATION MINUTES, or status");
} catch (e) { console.error(`${e.code ?? "error"}: ${e.message}`); process.exitCode = 1; }
```

For a key in hardware, give `createHolder` a `makeKey` and an `openKey` instead of the file ([how](https://xagentconnect.com/developers/provider-kit.md)). A device in another language follows sections 6 and 7 of the proposal.

## 5. Try it

Start each one in a terminal of its own, in that folder:

```
node provider.mjs
```

```
node site.mjs
```

Then, in the browser:

1.  Open `http://localhost:4000/account/setup`, type the code that the provider printed, and create the passkey.
2.  Open `http://localhost:3000/account`, press **Connect Agent**, type `you@provider.test` and approve. The provider asks you to make a second passkey: this one is for that site alone, and it signs the mandates. The page then says `version 0.3`.
3.  Open `http://localhost:4000/connections/mandates`. For `chargers.example`, choose **A machine**, give it a name, and press **Get a code for it**. If it says that the site offers nothing, go back to that page after a few seconds and press again: the provider is still reading the actions.
4.  In a third terminal, with that code:

```
node charger.mjs register CODE
```

5.  Type the six digits on the page that showed the code. A kit from npm before `0.1.0-preview.16` has a link there first, **Type them here**. Under **Reserve a charger**, tick **north**, and give 15 to 30 minutes, at most 2 times in a day (24 hours), 5 in all, for 30 days. Check the page and sign.

Now the device works alone:

```
node charger.mjs charge north 30
node charger.mjs charge south 30
```

The first answers `state: 'answered'`, and `R-1` is on the account page of the site. The second says `not_covered`, because you did not tick **south**. Nobody was asked for either.

6.  On the account page of the site, press **End it**, and charge north again. It answers `not_run`, and from then on it says `ended`. You can also end it at the provider.

With a new mandate, begin again at 3. If you charge north more often than you allowed, it answers `refused` with `error: 'limit'`, and `retryAfter` has the seconds to wait.

Everything is in memory: when the site or the provider stops, begin again at 1. Delete `charger.json` too, and the passkeys from your password manager.

## What each answer means

`use()` answers a `state`, or fails with a `code` if the mandate does not let it through at all.

| `state`                 | What happened                                                                             | What the device does                               |
|-------------------------|-------------------------------------------------------------------------------------------|----------------------------------------------------|
| `answered`              | the site answered that it was done                                                        | go on                                              |
| `answered_with_error`   | the site answered that it was not done                                                    | look at the site before trying again               |
| `not_run`               | the site did not do it                                                                    | look at `status`                                   |
| `refused`, with `error` | the provider refused it, and nothing ran. For `limit`, `retryAfter` says how long to wait | wait, or stop                                      |
| `pending`               | no final answer yet                                                                       | `holder.resume()` sends the same bytes again       |
| `unknown`               | nobody can say whether it ran                                                             | a person looks, and then `holder.settled(purpose)` |

| `code`        | What it means                                                                                                                 |
|---------------|-------------------------------------------------------------------------------------------------------------------------------|
| `not_covered` | outside the mandate. Nothing was signed or sent                                                                               |
| `paused`      | the provider saw a risk, such as a copied key or an account being recovered. The owner looks, and resumes it with the passkey |
| `ended`       | it is over, for good. The owner signs a new one                                                                               |

If the owner ends a mandate at the site, nothing runs from that moment. The provider learns it when the next use arrives, so its page can say “active” until then.

## 6. Check your side

The [checker](https://xagentconnect.com/developers/conformance.md) covers mandates for a site and for a provider. Take it from the [kit](https://xagentconnect.com/xagentconnect-kit.tar.gz), which also has these files in `examples/mandates/start`.

**Your site.** In the folder of the kit, start the provider of the demo, which writes down its test keys:

```
npm run demo -- --site https://chargers.example=http://localhost:3000 --save conn.json --profile-version 0.3
```

Stop `provider.mjs`. In your folder, start the site with that provider: `PROVIDER=http://provider.localhost:4101 node site.mjs`. Open the setup link that the demo printed, and connect the site to `alan@provider.test`. Then, in the folder of the kit:

```
node conformance/xac-check.mjs --site https://chargers.example/.well-known/agent-client/client.json \
  --map https://chargers.example=http://localhost:3000 --connection conn.json \
  --call reserve_charger --args '{"station":"north","minutes":30}'
```

**Your provider.** The checker is the site and the device, and you are the owner. It needs a record for the action that it offers ([which one](https://xagentconnect.com/developers/conformance.md)). Your provider also needs a page where you tell the agent what to do, which the short one above does not have. The provider of the kit has both, so you can see a whole run first. Stop `provider.mjs`, and in the folder of the kit:

```
cd provider-kit && npm install && MANDATES=on npm run dev
```

Create the account at the address that it prints. Then, in a second terminal:

```
cd provider-kit && npm run check -- --profile-version 0.3 --mandates
```

A pass is a result of that program, not a certification: it lists what it did not look at.

## Before real people use it

Beside the guides of the [site](https://github.com/alanlapid/xagentconnect/blob/main/site-kit/README.md#mandates-an-action-nobody-approves-one-by-one-proposal-0016-a-draft-for-v03) and of the [provider](https://xagentconnect.com/developers/provider-kit.md):

- **Leave out `development`, `local` and `send`**, and give each side its https address.
- **A database for each side.** The counts and the ends have to survive a restart.
- **Your own accounts** in place of `account: () => "ana"` and of `createAccount`. The provider says when an account is being recovered, with `auth.recovering`.
- **Tell the person yourself** in `onMandate`, by e-mail or another way that the provider does not control.
- **The key of the device** in hardware, if it has any, and one device for each mandate.

## Another person instead of a machine

[Proposal 0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md) lets the owner name somebody who approves some actions for them, each with a passkey. It is turned on in the same way: `experimental.delegates` at the site, without the rules, and `delegates: { review }` at the provider. [examples/mandates](https://github.com/alanlapid/xagentconnect/blob/main/examples/mandates/README.md) plays both, with three people.
