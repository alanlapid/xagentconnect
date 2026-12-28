// The owner's screens for the agents that may ask for actions (proposal 0005, sections 4 and 8).
import { esc, visible } from "./pages.mjs";
import { refuse } from "./sites.mjs";
import { allows } from "./versions.mjs";

const WHAT = { connected: "Connected", disconnected: "Disconnected", helper: "Made by its agent", on: "Allowed to ask", on_with_helpers: "Allowed to ask, also through helpers", off: "Turned off", asked: "Asked for an action", refused: "Refused" };
const WHY = { not_available: "that action is not open to it", bad_request: "the request was not well formed", bad_values: "a value is not one of those allowed", already_asked: "the same is waiting or being sent", repeated: "you did not approve the same less than a day before", outcome_unknown: "nobody knows whether the same was done already", limit: "a limit was reached", paused: "it is paused", held: "the site holds that action for now", request_id_used: "it used one identifier for two requests", too_much: "a helper cannot get that much" };

export function createStartsPages({ path, pages, respond, starts, connections, csrf, verify }) {
  const base = `${path}/starts`, inert = v => esc(visible(v)), when = t => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const hidden = fields => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const button = (id, what, fields, label) => `<form method="post" action="${base}/${esc(id)}/${what}">${hidden(fields)}<button>${esc(label)}</button></form>`;
  const asks = offered => offered.length ? `<ul>${offered.map(x => `<li>${inert(x.entry.label)} <small>(${esc(x.entry.tool)})</small></li>`).join("")}</ul>` : '<p class="soft">None now.</p>';

  async function index(owner) {
    const token = { csrf: csrf(owner) }, all = await starts.list(owner.id), sites = (await connections.list(owner.id)).filter(c => c.act), out = [];
    for (const a of all) {
      const rows = [];
      for (const c of sites) {
        const p = a.permissions.find(x => x.connectionId === c.id), form = label => `<form method="post" action="${base}/${esc(a.agentId)}/review">${hidden({ ...token, connection: c.id })}<label><input type="checkbox" name="helpers" value="1"${p?.helpers ? " checked" : ""}> Also through helpers that it makes</label><button>${label}</button></form>`;
        rows.push(`<tr><td>${esc(c.host)}</td><td>${p ? `${p.paused ? `<b>Paused, because ${starts.limits.refusals} in a row were not approved.</b>${form("Let it ask again")}` : `It may ask${p.helpers ? ", also through helpers" : ""}.`}${button(a.agentId, "stop", { ...token, connection: c.id }, "Turn off")}` : a.reads ? "It reads what sites write, so it can never ask." : allows(c, "starts") ? form("Let it ask") : "Connect this site again first."}</td></tr>`);
      }
      out.push(`<section><h2>${esc(a.name)}</h2><p class="soft">Until ${when(a.until)}. Asked ${a.usedToday} of ${a.perDay} times in 24 hours.</p>${rows.length ? `<table>${rows.join("")}</table>` : '<p class="soft">No connected site has actions.</p>'}
${a.helpers.length ? `<h2>Its helpers</h2><table>${a.helpers.map(h => `<tr><td>${esc(h.name)}<br><small>Until ${when(h.until)}. Asked ${h.usedToday} of ${h.perDay} times in 24 hours.</small>${button(h.agentId, "disconnect", token, "End it")}</td></tr>`).join("")}</table>` : ""}${button(a.agentId, "disconnect", token, "Disconnect this agent")}</section>`);
    }
    const log = await starts.records(owner.id);
    return pages.layout("Agents that may ask", `<p>An agent of yours can ask you to approve an action. It never approves one, and you see the exact call each time. Everything is off until you turn it on.</p>
${out.join("") || '<p class="soft">No agent is connected.</p>'}${all.some(a => a.permissions.length) ? `<form method="post" action="${base}/all/stop">${hidden(token)}<button class="main">Turn everything off</button></form><p class="soft">What is waiting is cancelled.</p>` : ""}
${log.length ? `<h2>What happened</h2><table>${log.map(r => `<tr><td>${when(r.at)}</td><td><b>${esc(r.agent ?? "")}</b>: ${WHAT[r.what]}${r.host ? `, ${esc(r.host)}` : ""}${r.why ? `, because ${WHY[r.why] ?? esc(r.why)}` : ""}${r.proposal ? `. <a href="${path}/proposals/${esc(r.proposal)}">${esc(r.tool)}</a>` : ""}</td></tr>`).join("")}</table>` : ""}<p><a href="${path}/">Back to your agent</a></p>`);
  }

  const PURPOSE = "starts", binding = (w, c, connectionId, helpers) => [w.id, w.name, connectionId, c.grantId, c.clientId, helpers];
  async function review(owner, id, form) {
    const connection = form.get("connection"), helpers = form.get("helpers") === "1", { w, c, permission } = await starts.mine(owner.id, id, connection);
    return respond.page(pages.layout("Let this agent ask?", `<section><p>Agent: <b>${esc(w.name)}</b></p><p>Site: <span class="host">${esc(c.host)}</span></p><p>Your handle: <b>${esc(c.handle)}</b></p></section>
<p><b>This agent will be able to ask you to approve actions at this site. Text it reads elsewhere may influence what it asks for.</b></p>
<ul><li>Nothing runs by itself. You approve each action with your passkey, on a page that shows the exact call.</li><li>Look at every value as if a stranger had chosen it. If you do not know what it is about, refuse.</li><li>At most ${starts.limits.perDay} in 24 hours, and ${starts.limits.perGrant} waiting at once. After ${starts.limits.refusals} in a row that you do not approve, it is paused.</li>${helpers ? "<li><b>It will be able to make helpers</b>, programs that ask in its name for a part of this. They cannot approve, and they end when you turn this off.</li>" : ""}</ul>
<h2>What it can ask for now</h2>${asks(await starts.offeredOn(permission))}
<form method="post" action="${base}/${esc(id)}">${hidden({ connection, ...(helpers ? { helpers: "1" } : {}), assertion: "", decision: "" })}<button type="button" class="main" data-passkey="${esc(JSON.stringify(await verify.options(owner, PURPOSE, binding(w, c, connection, helpers))))}">Allow with passkey</button><button name="answer" value="refuse">Leave it off</button><p role="alert" data-say></p></form>`, true));
  }
  async function allow(owner, id, form) {
    if (form.get("decision") !== "approve") return;
    const connection = form.get("connection"), helpers = form.get("helpers") === "1", { w, c } = await starts.mine(owner.id, id, connection);
    await verify.check(owner, PURPOSE, binding(w, c, connection, helpers), form.get("assertion"));
    await starts.turnOn(owner.id, id, connection, c.grantId, helpers);
  }

  /** The routes under /connections/starts. The caller has checked the origin of a POST and who is signed in. */
  return async function route(owner, id, what, form) {
    const back = () => respond.redirect(base);
    if (!form) { if (!id && !what) return respond.page(await index(owner)); }
    else if (id && !what) { await allow(owner, id, form); return back(); }
    else if (id) {
      if (form.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again.");
      if (what === "review") return review(owner, id, form);
      if (what === "stop") { await starts.stop(owner.id, id === "all" ? {} : { agentId: id, connectionId: form.get("connection") ?? undefined }); return back(); }
      if (what === "disconnect") { await starts.disconnect(owner.id, id); return back(); }
    }
    throw refuse(404, "There is nothing at this address.");
  };
}
