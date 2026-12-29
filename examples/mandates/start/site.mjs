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
