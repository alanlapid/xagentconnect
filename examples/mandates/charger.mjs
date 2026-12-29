// A site that lends chargers, built on the website kit, with both modules of version 0.3 turned on: a machine may reserve
// within limits that the account holder signed (proposal 0016), and other people may approve listed actions (0014).
// The accounts and the pages are as short as possible: they are what a real site already has.
import http from "node:http";
import { ActionRefused, createMemoryStore, createSiteKit, inert, rulesFile } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";

export const ORIGIN = "https://charge.example", CLIENT = `${ORIGIN}/.well-known/agent-client/client.json`;
const S = properties => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const STATIONS = ["MAD-014", "MAD-022", "BCN-001"];
/** What each action is, without its code. They cost nothing: a charger with a price cannot be in a mandate. */
export const ACTIONS = [
  { name: "reserve_charger", description: "Reserves a charger, free of charge.", inputSchema: S({ station: { type: "string", enum: STATIONS }, minutes: { type: "integer", minimum: 5, maximum: 120 }, start: { type: "string", maxLength: 20 } }), mandate: { undo: "cancel_charger" } },
  { name: "cancel_charger", description: "Cancels one of your reservations.", inputSchema: S({ reservation: { type: "string", pattern: "^R-[0-9]{1,6}$" } }) },
  { name: "list_reservations", description: "Lists your reservations.", inputSchema: S({}) },
  { name: "close_account", description: "Closes your account.", inputSchema: S({}), personOnly: true }];
/** The definition as the kit serves it in tools/list: what a provider reviews, and what the account holder signs. */
export const served = ({ name, description, inputSchema, mandate }) => ({ name, description, inputSchema, ...(mandate ? { _meta: { "com.xagentconnect/mandate": mandate } } : {}) });

/** extra: more of the drafts to turn on. providers: { origin on the wire: where it is on this machine }. actions: change what is offered. before(name), after(name): wait before and after an action takes effect, for the tests; before may answer in its place. */
export async function startCharger({ port = 0, providers, now = Date.now, actions = ACTIONS, before, after, store = createMemoryStore({ now }), keys = [newKey()], wrap = x => x, onError, extra = {}, ...more }) {
  const reservations = new Map(), told = []; let n = 0;
  const cookie = req => /(?:^|; )member=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1] ?? null, mine = account => [...reservations].filter(([, r]) => r.account === account);
  const code = {
    reserve_charger: ({ station, minutes, start }, { account }) => { const id = `R-${++n}`; reservations.set(id, { account, station, minutes, start }); return `Reserved. Your reservation is ${id}.`; },
    cancel_charger: ({ reservation }, { account }) => { if (reservations.get(reservation)?.account !== account) throw new ActionRefused("There is no such reservation of yours."); reservations.delete(reservation); return `${reservation} is cancelled.`; },
    list_reservations: (_, { account }) => mine(account).map(([id, r]) => `${id}: ${r.station}, ${r.start}, ${r.minutes} minutes`).join("\n") || "None.",
    close_account: () => "Closed." };
  let listener; const server = http.createServer((req, res) => listener(req, res)); await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const agents = await (async () => createSiteKit({ origin: ORIGIN, name: "Example Charge", keys: { keys }, store, now, development: true, local: { browserOrigin, origins: providers }, account: cookie, after: "/account", onError,
    experimental: { mandates: true, delegates: true, approvalProofs: "required", receipts: true, revocationNotices: true, field: true, ...extra }, onEnded() {},
    field: { rules: [rulesFile({ origin: ORIGIN, draft: { exit_tools: ["cancel_charger"], exit_url: `${ORIGIN}/account`, rules: [] }, now: now() })], staff: () => null },
    // By a way of your own, such as a mail: a dishonest provider would not tell the person.
    onMandate: x => { told.push(x); }, onDelegation: x => { told.push(x); },
    actions: actions.map(a => ({ ...a, run: async (args, context) => {
      const instead = await before?.(a.name, context); if (typeof instead === "string") return instead;
      // Just before the effect: the connection, the mandate or the delegation may have ended meanwhile.
      if (!await context.stillConnected()) return "";
      const text = code[a.name](args, context); context.ran({ arguments: args, recipients: [] }); await after?.(a.name, context); return text; } })), ...more }))().catch(e => { server.close(); throw e; }); // it says what is wrong before anything is served

  const say = (res, title, body) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}</html>`);
  const end = (path, id) => `<form method="post" action="/agent/${path}"><input type="hidden" name="id" value="${id}"><button>End it</button></form>`;
  /** Every one that this site recorded, also if it was never used, and one control to end each (0016, 9.2; 0014, 8). What it says was signed by somebody else, so it is escaped. */
  const listed = (path, x) => `<section id="${x.short}"><h3>${x.short}</h3><p>${path === "mandates" ? `${x.holder === "machine" ? "A machine" : "An agent"}, by way of ${inert(x.provider)}, may do this without asking you` : `Another person, by way of ${inert(x.provider)}, may approve this for you`}, until ${new Date(x.until).toISOString()}.</p>
<ul>${x.actions.map(a => `<li>${inert(a.tool)}${a.words?.length ? `: ${a.words.map(inert).join("; ")}` : ""}${a.undo ? `. Undone with ${inert(a.undo)}` : ""}</li>`).join("")}</ul>${x.limits ? `<p>At most ${x.limits.maxUses} in ${x.limits.windowSeconds / 3600} hours, ${x.limits.total} in all.</p>` : ""}<p>${x.calls.length} arrived.</p>${x.ended ? `<p>It ended (${inert(x.ended.by)}).</p>` : `${end(path, x.id)}<p>This undoes nothing that was done.</p>`}</section>`;
  async function pages(req, res) {
    const url = new URL(req.url, ORIGIN); if (url.pathname !== "/account") return res.writeHead(404).end();
    const who = cookie(req), as = url.searchParams.get("as") === "bo" ? "bo" : "ana"; if (!who) return res.writeHead(200, { "set-cookie": `member=${as}; HttpOnly; SameSite=Lax; Path=/` }).end("Signed in. In a real site, a person signs in here.");
    const c = await agents.connection(who), lists = await Promise.all(["mandates", "delegates"].map(async k => [k, await agents[k].list(who)]));
    say(res, "Your account", `${c ? `<p>Connected: <b>${inert(c.handle)}</b>, under ${c.version}</p><form method="post" action="/agent/disconnect"><button>Disconnect</button></form>` : '<p><a href="/agent/connect">Connect Agent</a></p>'}
<h2>Reservations</h2>${mine(who).map(([id, r]) => `<p>${id}: ${inert(r.station)}, ${inert(r.start)}</p>`).join("") || "<p>None.</p>"}${lists.map(([k, l]) => `<h2>${k === "mandates" ? "Machines and agents" : "Other people"}</h2>${l.map(x => listed(k, x)).join("") || "<p>None.</p>"}`).join("")}`);
  }
  listener = wrap(async (req, res) => { try { if (!await agents.node(req, res)) await pages(req, res); } catch (e) { if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" }); res.end(e.message); } });
  const stop = agents.start();
  return { agents, browserOrigin, reservations, told, store, close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
