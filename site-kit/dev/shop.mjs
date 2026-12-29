// A small shop built on the kit, to read and to try. Orders are invented and accounts are made on the first visit.
// What a real site already has (accounts, pages, its own forms) is kept as short as possible.
import { randomBytes } from "node:crypto";
import { ActionRefused, inert } from "../src/index.mjs";

const ORDER = { type: "string", pattern: "^A-[0-9]{1,6}$", maxLength: 8 };

/** What agents may ask this shop to do. `run` gets checked arguments and the account they belong to. */
export function shopActions({ accounts, origin }) {
  // The shop's own authorization: only orders of the connected account (8.3, 9).
  const orderOf = (account, id) => accounts.get(account)?.orders.find(o => o.id === id) ?? refuse("There is no such order on this account.");
  const refuse = text => { throw new ActionRefused(text); };
  return [
    { name: "hold_order", description: "Puts an order on hold so it does not ship yet. You can release it again on the shop's page.",
      inputSchema: { type: "object", properties: { order_id: ORDER }, required: ["order_id"], additionalProperties: false },
      async run({ order_id }, { account }) { const o = orderOf(account, order_id); if (o.state === "cancelled") refuse(`Order ${o.id} is already cancelled.`); o.state = "on hold"; o.holds = (o.holds ?? 0) + 1; return `Order ${o.id} is now on hold.`; } },
    { name: "cancel_order", description: "Asks to cancel an order. Nothing is cancelled until you also confirm on the shop's own page. Once confirmed it cannot be undone.",
      inputSchema: { type: "object", properties: { order_id: ORDER, reason: { type: "string", enum: ["no_longer_needed", "ordered_by_mistake"] } }, required: ["order_id", "reason"], additionalProperties: false },
      // Irreversible, so the shop asks the person itself (9, 8.4).
      async run({ order_id }, { account }) { const o = orderOf(account, order_id); if (o.state === "cancelled") refuse(`Order ${o.id} is already cancelled.`); o.asked = true; return `Nothing has happened yet. Confirm the cancellation of ${o.id} at ${origin}/ while signed in to the shop.`; } },
  ];
}

export function createShop() {
  const accounts = new Map(), sessions = new Map();
  const sessionOf = req => sessions.get(/(?:^|; )shop=([\w-]{43})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1]);
  const random = () => randomBytes(32).toString("base64url");
  return {
    accounts,
    account: req => sessionOf(req)?.account ?? null,
    /** The shop's own pages, after the kit has looked at the request. */
    async pages(req, res, agents, pageOrigin) {
      const path = req.url.split("?")[0], send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "same-origin", "x-frame-options": "DENY", ...headers }); res.end(body); };
      let s = sessionOf(req), headers = {};
      if (!s) {
        if (path !== "/" || req.method !== "GET") return send(404, "Not found");
        const id = random(); s = { account: random(), csrf: random() }; sessions.set(id, s);
        accounts.set(s.account, { orders: [{ id: "A-100", item: "Desk lamp", state: "not shipped" }, { id: "A-101", item: "Notebook, 3 pack", state: "not shipped" }], messages: [] });
        headers = { "set-cookie": `shop=${id}; HttpOnly; SameSite=Lax; Path=/` };
      }
      const mine = accounts.get(s.account);
      if (req.method === "POST" && ["/message", "/confirm"].includes(path)) {
        const chunks = []; for await (const c of req) { chunks.push(c); if (chunks.length > 100) return send(413, "Too large"); }
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        if (req.headers.origin !== pageOrigin || form.get("csrf") !== s.csrf) return send(403, "Reload the page and try again.");
        if (path === "/message") {
          try { mine.messages.push({ text: form.get("text"), id: (await agents.send(s.account, form.get("text") ?? "")).id }); } catch (e) { return send(e.status ?? 500, `<p>${inert(e.message)}</p><p><a href="/">Back</a></p>`); }
        } else { const o = mine.orders.find(x => x.id === form.get("order")); if (o?.asked) { delete o.asked; if (form.get("answer") === "yes") o.state = "cancelled"; } }
        return send(303, "", { location: "/" });
      }
      if (path !== "/" || req.method !== "GET") return send(404, "Not found");
      const c = await agents.connection(s.account), csrf = `<input type="hidden" name="csrf" value="${s.csrf}">`;
      const replies = m => agents.replies(s.account, m.id).catch(e => ({ replies: [{ text: `(${e.message})` }] }));
      const offers = (await agents.providers()).map(p => `<data value="${inert(p.issuer)}">${inert(p.name)}</data>`).join("");
      const messages = c && !c.suspended ? await Promise.all(mine.messages.map(async m => `<p>You wrote:</p><pre>${inert(m.text)}</pre>${(await replies(m)).replies.map(r => `<p>The agent's reply${r.ai ? ", written by AI" : ""}:</p><pre>${inert(r.text)}</pre>`).join("") || "<p>No reply yet.</p>"}`)) : [];
      return send(200, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Example shop</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;background:#f4f4f4;padding:.5rem}td{padding:.3rem .8rem .3rem 0}</style>
<script src="/agent/connect-agent.js" defer></script>
<h1>Example shop</h1><p>For trying the site starter kit on this machine. The orders are invented.</p>
${c ? `<p>Your agent: <b>@${inert(c.handle)}</b>${c.suspended ? " (the connection ended, connect it again)" : ""}</p><form method="post" action="/agent/disconnect"><button>Disconnect</button></form>` : ""}
${!c || c.suspended ? `<p><connect-agent action="/agent/connect">${offers}</connect-agent></p><noscript><a href="/agent/connect" translate="no">Connect Agent</a></noscript>` : ""}
<h2>Your orders</h2><table>${mine.orders.map(o => `<tr><td>${o.id}</td><td>${o.item}</td><td>${o.state}</td><td>${o.asked ? `<form method="post" action="/confirm">${csrf}<input type="hidden" name="order" value="${o.id}">Your agent's provider sent a request to cancel this. <button name="answer" value="yes">Cancel the order</button> <button name="answer" value="no">Keep it</button></form>` : ""}</td></tr>`).join("")}</table>
${c && !c.suspended ? `<h2>Write to your agent</h2><form method="post" action="/message">${csrf}<textarea name="text" required maxlength="4000" rows="3" cols="50">Your order A-100 is ready to ship. Is the address still right?</textarea><br><button>Send</button></form>${messages.join("")}` : ""}</html>`, headers);
    },
  };
}
