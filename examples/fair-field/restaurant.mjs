// A small restaurant built on the site starter kit, with rules in public (proposal 0010) and signed messages (0011).
// The accounts, the pages and the way of signing in are kept as short as possible: they are what a real site already has.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { ActionRefused, createMemoryStore, createSiteKit, inert, rulesFile } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";

export const ORIGIN = "https://table.example";
const draft = { exit_tools: ["cancel_booking"], exit_url: `${ORIGIN}/bookings`, rules: [
  { id: "open-bookings", kind: "quantity", tools: ["book_table"], limit: 2, per: "connection", text: "At most two open bookings for each connection.", then: "hold", max_hold_hours: 24 }] };

/** providers: { origin on the wire: where it is on this machine }. arbiter: who decides when this restaurant says no, as in the rules file. */
export async function startRestaurant({ port = 3000, providers, now = Date.now, arbiter, ...more }) {
  const bookings = new Map(); let n = 0; // id to { account, day, at }
  const cookie = (req, name) => new RegExp(`(?:^|; )${name}=([\\w-]+)`).exec(req.headers.cookie ?? "")?.[1] ?? null;
  const ofAccount = account => [...bookings].filter(([, b]) => b.account === account);
  const server = http.createServer(); await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const browserOrigin = `http://localhost:${server.address().port}`;
  const agents = createSiteKit({ origin: ORIGIN, name: "Example Table", keys: { keys: [newKey()] }, store: createMemoryStore({ now }), now, development: true, local: { browserOrigin, origins: providers }, account: req => cookie(req, "guest"),
    providers: Object.keys(providers).map(issuer => ({ name: new URL(issuer).host, issuer })), experimental: { field: true, messageProofs: "promise" },
    field: { rules: [rulesFile({ origin: ORIGIN, draft: { ...draft, ...(arbiter ? { arbiter } : {}) }, now: now() })], open: { "open-bookings": ({ account }) => ofAccount(account).map(([, b]) => b.at) }, staff: req => cookie(req, "staff") },
    actions: [
      { name: "book_table", description: "Books a table for two on a day.", inputSchema: { type: "object", properties: { day: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" } }, required: ["day"], additionalProperties: false },
        run: ({ day }, { account }) => { const id = `R-${++n}`; bookings.set(id, { account, day, at: now() }); return `Booked for ${day}. Your booking is ${id}.`; } },
      { name: "cancel_booking", description: "Cancels one of your bookings.", inputSchema: { type: "object", properties: { booking: { type: "string", pattern: "^R-[0-9]{1,6}$" } }, required: ["booking"], additionalProperties: false },
        run: ({ booking }, { account }) => { if (bookings.get(booking)?.account !== account) throw new ActionRefused("There is no such booking of yours."); bookings.delete(booking); return `${booking} is cancelled.`; } }], ...more });

  const say = (res, title, body, headers = {}) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><h1>${title}</h1>${body}</html>`);
  const button = (action, label, fields = {}) => `<form method="post" action="${action}">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${inert(v)}">`).join("")}<button>${label}</button></form>`;
  const form = async req => { if (req.headers.origin !== browserOrigin) throw new Error("another site sent this form"); let text = ""; for await (const c of req) if ((text += c).length > 8192) throw new Error("too large"); return new URLSearchParams(text); };
  const back = (res, to) => res.writeHead(303, { location: to }).end();
  async function pages(req, res) {
    const path = new URL(req.url, ORIGIN).pathname, guest = cookie(req, "guest"), post = req.method === "POST";
    if (path === "/") {
      const c = guest && await agents.connection(guest);
      return say(res, "Example Table", `<script src="/agent/connect-agent.js" defer></script>${c && !c.suspended ? `<p>Connected: <b>${inert(c.handle)}</b></p>${button("/agent/disconnect", "Disconnect")}${button("/note", "Write to my agent")}` : `${c ? `<p><b>${inert(c.handle)}</b>: the connection ended. Connect it again.</p>${button("/agent/disconnect", "Forget it")}` : ""}<connect-agent action="/agent/connect"></connect-agent><noscript><a href="/agent/connect">Connect Agent</a></noscript>`}
<p><a href="/bookings">Your bookings</a>. You can cancel there without an agent.</p><p>Our rule for agents: ${inert(draft.rules[0].text)} <a href="/agent/appeals">You do not agree with a hold?</a></p><p><a href="/staff">For our team</a></p>`, guest ? {} : { "set-cookie": `guest=${randomBytes(12).toString("base64url")}; HttpOnly; SameSite=Lax; Path=/` });
    }
    if (path === "/bookings" && !post) return say(res, "Your bookings", ofAccount(guest).map(([id, b]) => `<p>${id}, ${inert(b.day)}</p>${button("/bookings", "Cancel", { booking: id })}`).join("") || "<p>None.</p>");
    if (path === "/bookings") { const id = (await form(req)).get("booking"); if (bookings.get(id)?.account === guest) bookings.delete(id); return back(res, "/bookings"); }
    if (path === "/note" && post) { await form(req); await agents.send(guest, "Your table is ready at 20:00. See you soon."); return back(res, "/"); }
    // A real team signs in. Here a button is enough, and anybody on this machine can press it.
    if (path === "/staff" && !post) {
      const who = cookie(req, "staff"); if (!who) return say(res, "Our team", button("/staff/enter", "I work here"));
      const open = await agents.field.appeals(); return say(res, "Appeals", open.map(a => `<section><p>${a.caseId}: rule ${a.rule}, ${a.facts.count} where the limit is ${a.facts.limit}.</p><p>What the person says:</p><pre>${inert(a.appeal.text)}</pre><form method="post" action="/staff/answer"><input type="hidden" name="case" value="${a.caseId}"><label>Reason <input name="reason" required maxlength="200"></label><button name="outcome" value="lifted">Lift the hold</button><button name="outcome" value="upheld">Keep it</button></form></section>`).join("") || "<p>None is waiting.</p>");
    }
    if (path === "/staff/enter" && post) { await form(req); return res.writeHead(303, { location: "/staff", "set-cookie": "staff=marta; HttpOnly; SameSite=Lax; Path=/" }).end(); }
    if (path === "/staff/answer" && post) { const f = await form(req); await agents.field.answer(req, f.get("case"), { outcome: f.get("outcome"), reason: f.get("reason") }); return back(res, "/staff"); }
    // For the arbiter: the notice, the decisions and the signed calls of one case. Somebody of the team takes it there.
    if (path === "/staff/file" && post) { const f = await form(req); return res.writeHead(200, { "content-type": "application/jwt", "content-disposition": 'attachment; filename="case-file.jwt"' }).end(await agents.field.file(req, f.get("case"))); }
    res.writeHead(404).end();
  }
  server.on("request", async (req, res) => { try { if (!await agents.node(req, res)) await pages(req, res); } catch (e) { if (!res.headersSent) res.writeHead(e.status ?? 400, { "content-type": "text/plain" }); res.end(e.message); } });
  const stop = agents.start();
  return { agents, browserOrigin, bookings, close: () => { stop(); server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
