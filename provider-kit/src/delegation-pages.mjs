// The screens for delegated approvers (proposal 0014, 5.2, 5.3, 6 and 7.3): those of the holder of the account, and those of
// the person who approves for them. Each page says who is looking. Texts of the site are inert, and marked as its own.
import { esc, typedBy, visible } from "./pages.mjs";
import { refuse } from "./sites.mjs";
import { allows } from "./versions.mjs";
import { ACTIONS, DELEGATION_LIFE } from "./delegation-rules.mjs";

const STATE = { pending: "Being told to the site", active: "On", ended: "Ended" };
const ASKED = { asked: { owner: "Waiting for them to accept", delegate: "They ask you" }, accepted: { owner: "They accepted: type their code", delegate: "You accepted" } };
const CALL = { open: "Waiting for your approval", approved: "Approved, and on its way", sent: "The site answered that it was done", site_error: "The site answered that it was not done", refused: "The site refused it. Nothing was done", not_sent: "It was not sent. Nothing was done", unknown: "There is no final answer. It may have been done: check at the site", expired: "Nobody approved it in time", cancelled: "It cannot be approved any more" };
const ALONE = "Moving money, giving access, and deleting an account or a connection are never among these.";

export function createDelegationPages({ path, pages, respond, connections, verify, csrf, delegations }) {
  const { host, hidden, decision, args, when, receipt, pickOne, DAYS } = pages.parts, base = `${path}/delegations`, one = `${path}/delegated`, inert = (v, o) => esc(visible(v, o)), person = h => `<b translate="no">${inert(h)}</b>`;
  const form = (action, fields, inner) => `<form method="post" action="${action}">${hidden(fields)}${inner}</form>`, no = () => { throw refuse(404, "There is nothing at this address."); };
  const tool = (t, siteHost, more = "", head) => `<section>${head ?? `<h2 translate="no">${inert(t.name)}</h2>`}<p class="soft">In the words of ${esc(siteHost)}, not verified by anybody:</p><p>${inert([t.title, t.description].filter(Boolean).join(". ")) || "Nothing."}</p>${more}</section>`;
  const outcome = p => `${CALL[p.status]}.`;

  async function index(owner) {
    const list = await delegations.list(owner.id), asks = await delegations.asks(owner.id), able = (await connections.list(owner.id)).filter(c => allows(c, "delegates") && c.act && c.proofKey && c.ref);
    const rows = role => [...asks.filter(a => a.role === role).map(a => `<tr><td><a href="${base}/${esc(a.id)}">${inert(a.handle)}</a><br><small>${host(a.host)}</small></td><td>${ASKED[a.state][role]}</td></tr>`), ...list.filter(d => d.role === role).map(d => `<tr><td><a href="${base}/${esc(d.id)}">${inert(d.handle)}</a><br><small>${host(d.host)}, <span translate="no">${esc(d.id.slice(0, 8))}</span></small></td><td>${STATE[d.state]}</td></tr>`)].join("");
    const mine = rows("owner"), theirs = rows("delegate");
    return pages.layout("People who approve for each other", `<h2>For you</h2><p>Another person can approve some actions at one of your sites, without asking you. You are told of each one, and you can end it here in one step.</p>${mine ? `<table>${mine}</table>` : '<p class="soft">Nobody.</p>'}
${able.length ? form(`${base}/new`, { csrf: csrf(owner) }, `${able.length === 1 ? `<p>At ${host(able[0].host)}</p><input type="hidden" name="connection" value="${esc(able[0].id)}">` : `<p><label for="connection">Site</label><select id="connection" name="connection">${able.map(c => `<option value="${esc(c.id)}">${esc(c.host)} (${esc(c.handle)})</option>`).join("")}</select></p>`}<p><label for="handle">Their handle, at this provider</label><input id="handle" name="handle" required autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="200"></p><button class="main">Choose the actions</button>`) : '<p class="soft">None of your sites can take this now. A site that you connected before has to be connected again.</p>'}
<h2>For others</h2>${theirs ? `<table>${theirs}</table>` : '<p class="soft">Nobody asked you.</p>'}<p><a href="${path}/">Back to your agent</a></p>`);
  }
  async function choose(owner, f, said) {
    const id = String(f.get("connection") ?? ""), c = await delegations.connectionOf(owner.id, id), can = await delegations.offered(id, c); if (!can.length) throw refuse(409, `${c.host} offers nothing that another person can approve.`);
    return pages.layout("What may they approve?", `<section><p>${host(c.host)}</p><p>${person(f.get("handle") ?? "")}</p></section>${said ? `<p role="alert"><b>${esc(said)}</b></p>` : ""}<p>Choose up to ${ACTIONS}. ${ALONE}</p>${form(`${base}/ask`, { csrf: csrf(owner), connection: id, handle: f.get("handle") ?? "" }, `${can.map(o => tool(o.tool, c.host, o.sensitive ? "<p><b>Sensitive:</b> it can show your data or cannot be undone.</p>" : "", `<label class="pick"><input type="checkbox" name="tool" value="${esc(o.tool.name)}"${f.getAll("tool").includes(o.tool.name) ? " checked" : ""}> <b translate="no">${inert(o.tool.name)}</b></label>`)).join("")}<button class="main">Ask them</button>`)}<p><a href="${base}">Do not ask</a></p>`);
  }

  async function askPage(owner, id, said, f) {
    const a = await delegations.askOf(owner.id, id); if (!a) no(); const token = { csrf: csrf(owner) }, away = label => form(`${base}/${esc(id)}/drop`, token, `<button>${label}</button>`);
    if (a.state === "void") return pages.layout("That is over", `<p>${a.to === owner.id ? "It ran out, was withdrawn, or the code was typed wrong three times. If you still want to do this, they have to ask you again." : "It ran out, or the code was wrong three times. Nothing was delegated."}</p><p><a href="${base}">Back</a></p>`);
    if (a.to === owner.id) return a.state === "accepted" ? pages.layout("You accepted", `<p>${person(a.handle)} has to type the code that you were shown, within 24 hours, and then sign. If you did not write it down, they have to ask you again.</p>${away("Take it back")}<p><a href="${base}">Back</a></p>`) :
      pages.layout("Approve for another person?", `<section><p>${person(a.handle)} asks you to approve these actions for them at ${host(a.host)}.</p></section>${a.tools.map(t => tool(t, a.host)).join("")}<ul><li>You act for them, with a passkey that you make now for this alone. It opens nothing else.</li><li>They see each action that you approve, its values, that it was you, and what the site answered.</li><li>You see only what you ask for and its results. Nothing else of theirs.</li><li>Either of you can end it at any time.</li></ul>
${decision({ action: `${base}/${esc(id)}/accept`, fields: token, options: await verify.options(owner, delegations.ACCEPT, [id]), yes: "Accept with your passkey", no: "Do not accept" })}`, true);
    if (a.state === "asked") return pages.layout("Waiting for them", `<section><p>${host(a.host)}</p><p>${person(a.toHandle)}</p></section><p>If that handle exists here, the person was asked. They have seven days. When they accept, they get a code: let them tell you, in person or by telephone.</p>${away("Take it back")}<p><a href="${base}">Back</a></p>`);
    const c = await delegations.connectionOf(owner.id, a.connection), can = await delegations.offered(a.connection, c), sensitive = new Set(can.filter(o => o.sensitive).map(o => o.tool.name));
    return pages.layout("They accepted", `<section><p>${host(a.host)}</p><p>${person(a.toHandle)}</p><p>Ask <b>them</b> for the code, in person or by a telephone number that you know. Do not take it from a message, and do not take it from anybody else.</p></section>${said ? `<p role="alert"><b>${esc(said)}</b></p>` : ""}
${form(`${base}/${esc(id)}/review`, token, `<p><label for="code">The code that ${inert(a.toHandle)} tells you</label><input id="code" name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" value="${esc(f?.get("code") ?? "")}"></p>${a.tools.map(t => tool(t, a.host, sensitive.has(t.name) ? `<label class="pick"><input type="checkbox" name="sensitive" value="${esc(t.name)}"${f?.getAll("sensitive").includes(t.name) ? " checked" : ""}> <span><b>This is sensitive.</b> It can show your data, or cannot be undone. They may approve it all the same.</span></label>` : "")).join("")}
${pickOne("days", "It lasts", DAYS(DELEGATION_LIFE / 86_400), f?.get("days"))}<button class="main">Review it</button>`)}${away("Do not go on")}`);
  }
  async function accepted(owner, id, f) {
    const { a, options } = await delegations.accept(owner, id, f.get("assertion"));
    return pages.layout("Make a passkey for this", `<section><p>For approving what ${person(a.handle)} listed at ${host(a.host)}, and nothing else.</p></section><form method="post" action="${base}/${esc(id)}/key">${hidden({ csrf: csrf(owner), created: "", decision: "" })}<button type="button" class="main" data-site-passkey="${esc(JSON.stringify(options))}">Make the passkey</button><button name="answer" value="refuse">Do not accept</button><p role="alert" data-say></p></form>`, true);
  }
  async function code(owner, id, f) {
    const { a, code } = await delegations.makeKey(owner, id, f.get("created"));
    return pages.layout("Tell them this code", `<section><p>Tell it to ${person(a.handle)} yourself, in person or by telephone. It works for 24 hours, and is shown only now.</p><pre translate="no" class="code">${esc(code)}</pre></section><p>Nobody from this service asks you for it.</p><p><a href="${base}">Done</a></p>`);
  }
  async function review(owner, id, f) {
    const p = await delegations.prepare(owner, id, f.get("code"), { days: Number(f.get("days")), sensitive: f.getAll("sensitive") }); if (p.said === "wrong") return askPage(owner, id, "That is not the code. After three wrong ones they have to accept again.", new URLSearchParams([...f].filter(([k]) => k !== "code"))); if (p.said !== "right") return askPage(owner, id);
    const before = await delegations.unconfirmedText({ ownerId: owner.id, connection: p.a.connection, grantId: p.connection.grantId });
    return pages.layout("Sign this delegation?", `<section><p>Site: ${host(p.connection.host)}</p><p>Person: ${person(p.a.toHandle)}</p></section><p><b>This person will be able to do these things without asking you.</b></p>${p.d.actions.map(x => tool(x.tool, p.connection.host, x.sensitive_allowed ? "<p><b>Also when it is sensitive.</b></p>" : "")).join("")}
<table><tr><th>Ends</th><td>${when(p.d.exp * 1000)}</td></tr></table><ul><li>They see the result of what they approve, and it may hold your data.</li><li>The site will be told that another person can approve. It does not learn who.</li><li>You are told of each one. You can end it here or at the site at any time. That undoes nothing already done.</li>${before ? `<li>${esc(before)}</li>` : ""}</ul>
${decision({ action: `${base}/${esc(id)}/sign`, fields: { csrf: csrf(owner), delegation: p.s256 }, options: p.options, yes: "Sign with passkey", no: "Do not sign" })}<p class="soft">This page works for five minutes.</p>`, true);
  }

  async function show(owner, s256) {
    const r = await delegations.mine(owner.id, s256); if (!r) no(); const v = delegations.shown(owner.id, s256, r), own = v.role === "owner", calls = await delegations.calls(owner.id, s256), d = delegations.statementOf(r);
    return pages.layout(own ? "They approve for you" : "You approve for them", `<section><p>${host(r.host)}</p><p>${own ? `${person(r.toHandle)} approves for you` : `You approve for ${person(r.handle)}`}. <span translate="no">${esc(s256.slice(0, 8))}</span></p></section>
<p role="status"><b>${r.state === "ended" ? esc(v.say) : r.state === "pending" ? "The site is being told. It works once the site took it." : `It is on until ${when(r.exp * 1000)}.`}</b></p>${r.state === "ended" ? "" : `${form(`${base}/${esc(s256)}/end`, { csrf: csrf(owner) }, "<button>End it</button>")}<p class="soft">It works at once. What was already done stays done.</p>`}
${d.actions.map(x => tool(x.tool, r.host, r.gone.includes(x.tool.name) ? "<p><b>The site changed this action, so it is no longer part of this.</b></p>" : x.sensitive_allowed ? "<p>Also when it is sensitive.</p>" : "")).join("")}
<h2>${own ? "What they approved" : "Yours"}</h2>${calls.length ? `<table>${calls.map(p => `<tr><td><a href="${one}/${esc(p.id)}" translate="no">${inert(p.tool)}</a><br><small>${when(p.approvedAt ?? p.at)}</small></td><td>${outcome(p)}</td></tr>`).join("")}</table>` : '<p class="soft">None.</p>'}${own ? `<p><a href="${base}/${esc(s256)}/record">Download the signed record</a></p>` : ""}<p><a href="${base}">Back</a></p>`);
  }
  async function call(owner, id) {
    const p = await delegations.get(owner.id, id); if (!p) no(); const r = await delegations.mine(owner.id, p.s256), mine = p.to === owner.id, ask = mine && p.status === "open" ? await delegations.approval(owner, id) : null, typed = typedBy(p.instruction), now = ask || !mine || p.status !== "open" ? p : await delegations.get(owner.id, id);
    return pages.layout(ask ? "Approve this action?" : "Action", `<section><p>Site: ${host(r.host)}<br>Action: <b translate="no">${inert(p.tool)}</b></p><p><b>${mine ? `You act for ${inert(r.handle)}.` : `${inert(r.toHandle)} approved it for you${p.approvedAt ? `, ${when(p.approvedAt)}` : ""}.`}</b></p>${ask ? "" : `<p role="status"><b>${outcome(now)}</b></p>`}${p.sensitive ? "<p><b>This is sensitive.</b> It can show data of the holder, or cannot be undone.</p>" : ""}<h2>Exactly this ${ask ? "will be sent" : "was in it"}</h2>${args(p.args, mine ? typed : () => true)}</section>
${mine ? `<section><p>Your instruction:</p><pre>\n${inert(p.instruction, { lines: true })}</pre></section>` : ""}${tool({ name: p.tool, title: p.title, description: p.description }, r.host)}${ask ? `<p class="soft">Below the buttons is the full definition of the action, which your passkey also signs.</p>${decision({ action: `${one}/${esc(id)}`, fields: { csrf: csrf(owner) }, options: ask.options, yes: "Approve with passkey", no: "Refuse" })}<section><p>Your passkey also signs the full definition of the action, as the site gives it.</p><pre translate="no">\n${inert(JSON.stringify(ask.tool, null, 1), { lines: true })}</pre></section>` : ""}
${p.receipt ? receipt(p.receipt, r.host, mine ? "you approved" : "they approved") : ""}${p.answer?.text === undefined ? "" : `<section><p>What ${esc(r.host)} answered. This is the site’s text:</p><pre>\n${inert(p.answer.text, { lines: true })}</pre></section>`}
${ask ? "" : `<p><a href="${base}/${esc(p.s256)}">Back</a></p>`}`, !!ask);
  }

  /** The routes under /connections/delegations, and /connections/delegated for one call. Every read and write looks at who acts. */
  async function route(owner, kind, id, what, f) {
    const to = (at, from = base) => respond.redirect(at ? `${from}/${encodeURIComponent(at)}` : from), signed = /^[\w-]{43}$/.test(id ?? "");
    if (f && f.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again.");
    if (kind === "delegated") { if (!id || what) no(); if (!f) return respond.page(await call(owner, id)); if (f.get("decision") === "approve") await delegations.approve(owner, id, f.get("assertion")); else await delegations.refuse(owner.id, id); return to(id, one); }
    if (!f) { if (!id) return respond.page(await index(owner)); if (!what) return respond.page(signed ? await show(owner, id) : await askPage(owner, id)); if (signed && what === "record") { const file = await delegations.record(owner.id, id); if (file) return respond.json(file, 200, { "content-disposition": 'attachment; filename="delegation-record.json"' }); } no(); }
    if (id === "new" && !what) return respond.page(await choose(owner, f)); // What does not fit is said on the same page, with what was typed.
    const again = async (work, page) => { try { return await work(); } catch (e) { if (!e.expected || e.status !== 400) throw e; return respond.page(await page(e.message), 400); } };
    if (id === "ask" && !what) return again(async () => to(await delegations.ask(owner.id, String(f.get("connection") ?? ""), f.get("handle"), f.getAll("tool"))), said => choose(owner, f, said));
    if (signed) { if (what === "end") { await delegations.end(owner.id, id); return to(id); } no(); }
    if (what === "drop") { await delegations.drop(owner.id, id); return to(); }
    if (what === "accept") { if (f.get("decision") !== "approve") { const a = await delegations.askOf(owner.id, id); if (a?.to === owner.id) await delegations.drop(owner.id, id); return to(); } return respond.page(await accepted(owner, id, f)); }
    if (what === "key") return f.get("decision") === "approve" ? respond.page(await code(owner, id, f)) : (await delegations.drop(owner.id, id), to());
    if (what === "review") return again(async () => respond.page(await review(owner, id, f)), said => askPage(owner, id, said, f)); if (what === "sign") return f.get("decision") === "approve" ? to(await delegations.sign(owner, id, f.get("delegation"), f.get("assertion"))) : to(id);
    no();
  }
  /** What the first page of this person says: who asks them, and whose code they can type now. */
  const needs = async who => (await delegations.asks(who)).filter(a => (a.role === "owner") === (a.state === "accepted")).map(a => ({ at: `delegations/${a.id}`, say: a.role === "owner" ? `${a.handle} accepted. Type their code` : `${a.handle} asks you to approve for them at ${a.host}` }));
  return { route, needs };
}
