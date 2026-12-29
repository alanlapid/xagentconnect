// The owner's pages: consent, messages, replies, approvals, connections. Rendered here, from data the kit trusts.
// Text from a site is always inert, labelled with the site's host, and never interpreted (sections 7.2, 8.2, 8.4).
import { MOST } from "./playbook.mjs";
import { allows } from "./versions.mjs";

export const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Text with every invisible, control or bidirectional character as a visible escape. Line breaks stay in message text. */
export const visible = (v, { lines = false } = {}) => String(v).replace(/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, c => lines && c === "\n" ? c : `\\u{${c.codePointAt(0).toString(16)}}`);

/** After <pre> it goes on a new line: a browser drops the first line break there, and the owner must see all there is. */
const inert = (v, options) => esc(visible(v, options));

export const STYLE = `:root{color-scheme:light dark;--bg:#fbfbf9;--fg:#111;--soft:#666;--line:#d9d9d9;--panel:#f5f5f5;--mark:#ffe08a;--accent:#111;--on:#fbfbf9}
@media(prefers-color-scheme:dark){:root{--bg:#121212;--fg:#f2f2f2;--soft:#a8a8a8;--line:#3a3a3a;--panel:#1e1e1e;--mark:#6b5200;--accent:#f2f2f2;--on:#111}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}main{max-width:38rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{font-size:1.6rem;line-height:1.2;margin:1.5rem 0 1rem}h2{font-size:1.05rem;margin:2.2rem 0 .6rem}a{color:inherit}.soft,small{color:var(--soft)}
section{border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;margin:1rem 0}section>:first-child,fieldset>:first-child{margin-top:0}section>:last-child,fieldset>:last-child{margin-bottom:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);border-radius:8px;padding:.7rem .8rem;margin:.4rem 0;font:14px/1.5 ui-monospace,monospace}
table{border-collapse:collapse;width:100%}th,td{border-top:1px solid var(--line);padding:.5rem .4rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{font-weight:600;width:35%}
mark{background:var(--mark);color:inherit;border-radius:3px;padding:0 .15em}.host{font-weight:600;overflow-wrap:anywhere}
fieldset{border:1px solid var(--line);border-radius:10px;padding:.4rem .9rem .8rem;margin:1rem 0;min-width:0}legend{padding:0 .3rem;margin-left:-.3rem}
.code{font-size:1.7rem;letter-spacing:.15em}.pick{display:flex;align-items:center;gap:.7rem;min-height:44px;overflow-wrap:anywhere}.pick input[type]{flex:none;width:1.3rem;height:1.3rem;margin:0}
textarea,input,select{font:inherit;min-height:44px;width:100%;padding:.6rem;border:1px solid var(--soft);border-radius:8px;background:var(--bg);color:var(--fg)}input[type=checkbox],input[type=radio]{width:auto;min-height:0}textarea{min-height:7rem}
button{font:inherit;font-weight:600;min-height:44px;padding:.5rem 1.2rem;border-radius:10px;border:1px solid var(--soft);background:none;color:var(--fg);margin:.8rem .5rem 0 0;cursor:pointer}
button.main{background:var(--accent);color:var(--on);border-color:var(--accent)}button:disabled{opacity:.5}:focus-visible{outline:3px solid #2f6feb;outline-offset:2px}`;

export function createPages({ name, stylesheet, path, registrableDomain }) {
  /** The host in A-labels with its registrable domain marked. A port stays outside the mark: it is not part of the name. */
  const host = h => { const [, name, port = ""] = /^(.*?)(:\d+)?$/s.exec(h), known = registrableDomain(name), d = known && (name === known || name.endsWith(`.${known}`)) ? known : name;
    return `<span class="host" translate="no">${esc(name.slice(0, name.length - d.length))}<mark>${esc(d)}</mark>${esc(port)}</span>`; };
  const hidden = fields => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const layout = (title, body, script) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(name)}</title>
<link rel="stylesheet" href="${path}/style.css">${stylesheet ? `<link rel="stylesheet" href="${esc(stylesheet)}">` : ""}</head><body><main><p class="soft" translate="no">${esc(name)}</p><h1>${esc(title)}</h1>${body}</main>${script ? `<script src="${path}/passkey.js"></script>` : ""}</body></html>`;
  /** A form whose main button needs the passkey, and whose other button does not. */
  const decision = ({ action, fields, options, yes, no }) => `<form method="post" action="${esc(action)}">${hidden({ ...fields, assertion: "", decision: "" })}
<button type="button" class="main" data-passkey="${esc(JSON.stringify(options))}">${esc(yes)}</button><button name="answer" value="refuse">${esc(no)}</button><p role="alert" data-say></p></form>`;

  /** Every member with its name, value, nesting and type. A value the owner did not type is marked. */
  const args = (value, typed, note = "Not in your instruction word for word.") => {
    if (Array.isArray(value)) return value.length ? `<table>${value.map((v, i) => `<tr><th>${i + 1}</th><td>${args(v, typed, note)}</td></tr>`).join("")}</table>` : `<pre translate="no">[]</pre>`;
    if (value !== null && typeof value === "object") return Object.keys(value).length ? `<table>${Object.entries(value).map(([k, v]) => `<tr><th>${inert(k)}</th><td>${args(v, typed, note)}</td></tr>`).join("")}</table>` : `<pre translate="no">{}</pre>`;
    const text = esc(visible(JSON.stringify(value)));
    return typed(value) ? `<pre translate="no">${text}</pre>` : `<pre translate="no"><mark>${text}</mark></pre><small>${note}</small>`;
  };
  const when = t => `<time datetime="${new Date(t).toISOString()}">${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC</time>`;
  /** What the site signed about a call. Its texts are the site's, so they are inert like the rest. */
  const RECEIPT = { missing: "This site says that it gives receipts, and it gave none for this action.", unchecked: "The site gave a receipt. It has not been checked yet.", invalid: "The site gave a receipt, and it does not hold for this action. Do not rely on it." };
  const RAN = { done: "It was done.", not_done: "Nothing was done.", awaiting_confirmation: "Nothing has happened yet: the site waits for a confirmation there.", unknown: "The site cannot tell whether it was done." };
  const receipt = (r, siteHost, asked = "you approved") => !r ? "" : `<section><h2>Receipt</h2>${RECEIPT[r.state] ? `<p>${RECEIPT[r.state]}</p>` : `<p>${host(siteHost)} signed this. It is the site’s own statement.</p>
${r.state === "differs" ? `<p role="alert"><b>What the site says it ran is not what ${asked}.</b></p><h2 translate="no">${inert(r.tool)}</h2>${args(r.arguments, () => true)}` : `<p>Same action and values as ${asked}.</p>`}<p>${RAN[r.status]}</p>${r.conflict ? "<p><b>This does not agree with the site’s answer.</b> Check there.</p>" : ""}
${r.recipients.length ? `<table>${r.recipients.map(x => `<tr><th>${inert(x.kind)}</th><td><pre translate="no">${x.approved ? inert(x.value) : `<mark>${inert(x.value)}</mark>`}</pre>${x.approved ? "" : `<small>Not one of the values ${asked}. Check it.</small>`}</td></tr>`).join("")}</table>` : "<p class=\"soft\">It names no recipient.</p>"}${r.reference ? `<p>Its reference: ${inert(r.reference)}</p>` : ""}${r.unchecked ? "<p class=\"soft\">The site did not check your passkey’s signature.</p>" : ""}`}</section>`;
  // --- the playbook of a site (proposal 0007). Its texts are the site's claims, inert like the rest ---
  const lending = e => `<table><tr><th>It asks for</th><td>${inert(e.datum.label)}${e.datum.less ? `<br><small>Or less: ${inert(e.datum.less.label)}</small>` : ""}</td></tr><tr><th>What for</th><td>${inert(e.purpose)}</td></tr><tr><th>What you get</th><td>${inert(e.benefit)}</td></tr></table>`;
  const entry = (e, limits) => { const l = e.limits ?? {}, own = limits.pending[e.move], few = (a, b) => Math.min(a, b ?? Infinity);
    return `<h2>${{ inform: "Tell you about something of yours", ask: "Ask you for one thing", propose: "Propose one of its actions, or a choice of up to three" }[e.move]}</h2><p class="soft">In the site’s own words, not verified by anybody:</p><p>${inert(e.title)}</p>${e.move === "ask" ? `${lending(e)}<p class="soft">Lent for at most ${e.max_keep_days} days.</p>` : e.move === "propose" ? `<table><tr><th>Why</th><td>${inert(e.reason)}</td></tr><tr><th>Its actions</th><td>${e.tools.map(esc).join(", ")}</td></tr></table>` : ""}
<p class="soft">At most ${few(e.move === "inform" ? limits.informPerDay : limits.connectionPerDay, l.per_day)} a day${own ? `, ${few(own, l.pending)} waiting at once, each for ${few(MOST.days, l.max_days)} days at most` : ""}.</p>`; };
  const shown = v => typeof v === "boolean" ? (v ? "Yes" : "No") : inert(v);
  const field = d => d.type === "boolean" ? '<select name="value" required><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select>' : d.type === "choice" ? `<select name="value">${d.choices.map(c => `<option value="${esc(c)}">${inert(c)}</option>`).join("")}</select>` : `<input name="value" required autocomplete="off"${d.type === "time" ? ' type="time"' : d.type === "date" ? ' type="date"' : d.type === "integer" ? ' inputmode="numeric"' : d.type === "email" ? ' inputmode="email" maxlength="254" placeholder="ana@mail.example"' : d.type === "tel" ? ' inputmode="tel" maxlength="16" placeholder="+34600000000"' : ` maxlength="${d.max_length ?? 200}"`}>`;
  const heldNow = h => `<p role="status"><b>The site holds this action until ${when(h.until)}, or sooner if it lifts it.</b> You cannot approve it now. The rest works. <a href="${path}/holds">Why, how to leave and how to object</a></p>`;
  const away = (u, siteHost) => { try { const x = new URL(u); return x.protocol === "https:" && x.host === siteHost ? `<a href="${esc(x.href)}" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">${esc(x.href)}</a>` : esc(visible(u)); } catch { return esc(visible(u)); } };
  const closing = t => `<section><p role="status"><b>${esc(name)} closes on ${when(t)}.</b> Your connections end then, and each site is told. Until then you can <a href="${path}/export">download your data</a>. Sites that you want to keep need an agent at another provider: connect them again there.</p></section>`;
  /** A choice of one from a list of [value, words], with nothing chosen for the person. was: what they had chosen before. */
  const pickOne = (name, label, list, was) => `<p><label for="${name}">${label}</label><select id="${name}" name="${name}" required><option value="">Choose</option>${list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === was ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></p>`;
  const DAYS = max => [[1, "1 day"], [7, "1 week"], [14, "2 weeks"], [30, "30 days"], [60, "60 days"], [max, `${max} days, the most`]];
  /** What waits for this person in the screens of 0.3: the first thing on their page, because nothing goes on without them. */
  const waiting = l => l?.length ? `<section><h2>Waiting for you</h2>${l.map(x => `<p><a href="${path}/${x.at}">${inert(x.say)}</a></p>`).join("")}</section>` : "";
  const back = `<p><a href="${path}/">Back to your agent</a></p>`;

  return {
    layout,
    /** The pieces that the screens of 0.3 share with these (mandate-pages.mjs, delegation-pages.mjs). */
    parts: { host, hidden, decision, args, when, receipt, inert, back, pickOne, DAYS },
    consent: ({ siteHost, claimedName, handle, act, proof, replaces, fields, options, signUp, given = "" }) => layout(signUp ? "Create your agent and connect this site?" : "Connect this site to your agent?", `<section><p>${host(siteHost)}</p>
<p class="soft">It calls itself “${inert(claimedName)}”. That is the site’s own claim. Check the address above.</p><p>Your ${signUp ? "new " : ""}handle: <b translate="no">${esc(handle)}</b></p></section>
<h2>The site will be able to</h2><ul><li>Send messages to your agent, and read the replies you approve.</li>${act ? "<li>Offer actions. Each one still needs your approval.</li>" : ""}</ul>
<p>It receives your handle, and can use it to recognise you on other sites. You can end the connection at any time.</p>${proof === "new" ? "<p>This site asks for a passkey of its own, with which you will approve its actions. You make it in the next step.</p>" : proof === "kept" ? "<p>You keep approving its actions with the passkey you made for this site.</p>" : ""}${replaces ? "<p>This replaces your current connection with this site.</p>" : ""}${given}
${signUp ? `<p>This creates your account at ${esc(name)}, with a passkey. The handle is yours alone: nobody else ever gets it.</p>${signUp.links.length ? `<p class="soft">${signUp.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a>`).join(" · ")}</p>` : ""}
<form method="post" action="${path}/sign-up/create">${hidden({ ...fields, created: "", decision: "" })}<button type="button" class="main" data-site-passkey="${esc(JSON.stringify(options))}">Create it and connect</button><button name="answer" value="refuse">Do not connect</button><p role="alert" data-say></p></form>` : decision({ action: `${path}/consent`, fields, options, yes: "Connect with passkey", no: "Do not connect" })}`, true),

    /** The first page of somebody without an account (6.6). It is drawn from the address alone: nothing was fetched yet. */
    chooseName: ({ siteHost, at, typed, problem, request, signIn }) => layout("Create your agent", `<section><p>${host(siteHost)} asks to connect to an agent of yours. Create one here, and connect it in the next step.</p></section>
<form method="post" action="${path}/sign-up">${hidden({ request })}<label for="name">Choose your handle</label><input id="name" name="name" value="${esc(typed)}" required maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false"${problem ? ' aria-invalid="true" aria-describedby="problem"' : ""}>
${problem ? `<p id="problem" role="alert"><b>${esc(problem)}</b></p>` : ""}<p class="soft">Only the name, without ${esc(at)}. Letters, numbers and hyphens. Sites that you connect see it.</p><button class="main">Continue</button><button name="answer" value="refuse" formnovalidate>Do not connect</button></form>
<p><a href="${esc(signIn)}">I already have an account here</a></p>`),

    /** Somebody who is signed in and came to create an agent: which of theirs, if any (6.6). */
    whichAgent: ({ siteHost, agents, back }) => layout(agents.length ? "Which agent do you want to connect?" : "Your account has no agent to connect", `<section><p>${host(siteHost)}</p><p>You are signed in already. ${agents.length ? "Choose the agent for this site. You confirm it in the next step." : "It has no agent that can be connected now. Nothing was connected, and the site has been told nothing."}</p>${agents.map(a => `<p><a href="${esc(a.url)}" translate="no">${esc(a.handle)}</a></p>`).join("")}</section>
<p><a href="${esc(back)}" rel="noreferrer">Back to the site</a></p>`),

    /** One page for every reason, so that it does not say whether the address exists. */
    notYours: ({ siteHost, back }) => layout("This agent cannot be connected from your account", `<section><p>${host(siteHost)}</p><p>It asked to connect an agent that is not one of yours, or that cannot be connected now. Nothing was connected, and the site has been told nothing.</p></section>
<p>If you typed the address yourself, go back and check it. If the agent belongs to another account of yours, sign in to that one first.</p><p><a href="${esc(back)}" rel="noreferrer">Back to the site</a></p>`),

    sitePasskey: ({ siteHost, fields, options }) => layout("Make a passkey for this site", `<section><p>${host(siteHost)}</p><p>You will use it here to approve this site’s actions. The site gets its public half, and can check each approval against it.</p>
<p class="soft">It does not sign you in, here or there. If you lose it, end the connection and connect again.</p></section>
<form method="post" action="${path}/consent/passkey">${hidden({ ...fields, created: "", decision: "" })}<button type="button" class="main" data-site-passkey="${esc(JSON.stringify(options))}">Make the passkey</button><button name="answer" value="refuse">Do not connect</button><p role="alert" data-say></p></form>`, true),

    home: ({ agents, connections, messages, proposals, ended, csrf, standing, asks, holds, starts, mandates, delegates, details, closes, needs }) => layout("Your agent", `${closes ? closing(closes) : ""}<p>${agents.map(a => `<b translate="no">${esc(a.handle)}</b>`).join(", ") || "No agent yet."}</p>${waiting(needs)}
${standing ? `<p><a href="${path}/standing">Standing replies</a></p>` : ""}${starts ? `<p><a href="${path}/starts">Agents that may ask</a></p>` : ""}${mandates ? `<p><a href="${path}/mandates">Machines and agents that act within limits</a></p>` : ""}${delegates ? `<p><a href="${path}/delegations">People who approve for each other</a></p>` : ""}${details ? `<p><a href="${path}/data">Your details</a></p>` : ""}${holds ? `
<p><a href="${path}/holds">Holds of sites</a></p>` : ""}
<h2>Actions</h2>${proposals.length ? `<table>${proposals.map(p => `<tr><td><a href="${path}/proposals/${esc(p.id)}" translate="no">${esc(p.tool)}</a> at ${esc(p.host)}${p.from === "site" ? "<br><small>Proposed by the site, not by you</small>" : p.from === "agent" ? `<br><small>Started by ${esc(p.startedBy)}, not typed by you</small>` : ""}</td><td>${esc(p.say)}</td></tr>`).join("")}</table>` : "<p class=\"soft\">None.</p>"}${asks?.length ? `
<h2>Questions of sites</h2><table>${asks.map(a => `<tr><td><a href="${path}/asks/${esc(a.id)}">From ${esc(a.host)}</a></td><td>${esc(a.say)}</td></tr>`).join("")}</table>` : ""}
<h2>Messages</h2>${messages.length ? `<table>${messages.map(m => `<tr><td><a href="${path}/messages/${esc(m.id)}">From ${esc(m.host)}</a></td><td>${when(m.at)}</td><td>${m.replies ? "Answered" : m.open ? "" : "Closed"}</td></tr>`).join("")}</table>` : "<p class=\"soft\">None.</p>"}
<h2>Connected sites</h2>${connections.length ? connections.map(c => `<section>${host(c.host)}<br><small>As <span translate="no">${esc(c.handle)}</span>, since ${when(c.since)}. ${c.act ? "Messages and actions." : "Messages."}</small>${asks && c.act ? allows(c, "playbook") ? `<br><a href="${path}/playbook/${esc(c.id)}">What this site may start</a>` : "<br><small>It cannot start anything. To choose what it may start, connect the site again.</small>" : ""}
<form method="post" action="${path}/connections/${esc(c.id)}/end">${hidden({ csrf })}<button>End connection</button></form></section>`).join("") : "<p class=\"soft\">None.</p>"}${ended?.length ? `
<h2>Ended connections</h2>${ended.map(e => `<section>${host(e.host)}<br><small>As <span translate="no">${esc(e.handle)}</span>, ended ${when(e.endedAt)}.</small><p role="status">${esc(e.say)}</p>${e.actions.length ? `<table>${e.actions.map(a => `<tr><td><a href="${path}/${a.mandateId ? `mandates/${esc(a.mandateId)}` : a.delegationId ? `delegations/${esc(a.delegationId)}` : `proposals/${esc(a.proposalId)}`}" translate="no">${esc(a.tool)}</a></td><td>${{ received: "Not settled yet", stopped: "Stopped before it ran", already_executed: "Had already run" }[a.status]}${a.conflict ? ". <b>Its receipt says that it had run</b>" : ""}</td></tr>`).join("")}</table>` : ""}</section>`).join("")}` : ""}`),

    message: ({ id, siteHost, at, text, replies, open, draft, canDraft, csrf, asked, connection, proof, unsigned }) => layout("Message", `<section><p>${host(siteHost)} wrote, ${when(at)}:</p><pre>\n${inert(text, { lines: true })}</pre>${proof ? `<small>Signed by this site. <a href="${path}/messages/${esc(id)}/proof">Download the signed message</a></small>` : unsigned ? `<small><b>This message is not signed</b>, and this site says that it signs what it writes. Do not act on it before you ask the site in another way.</small>` : ""}</section>${asked ? `
<section><p>${MOVES[asked.move]} ${asked.outcome === "prepared" ? `<a href="${path}/${asked.move === "ask" ? "asks" : "proposals"}/${esc(asked.item)}">Look at it and decide</a>` : asked.move === "inform" ? "" : ASKED[asked.outcome] ?? "It is being looked at."}</p>${asked.outcome === "off" ? `<p><a href="${path}/playbook/${esc(connection)}">What this site may start</a></p>` : ""}</section>` : ""}
${replies.map(r => `<section><p>${r.standing ? "Sent under your standing permission" : "You replied"}, ${when(r.at)}:</p><pre>\n${inert(r.text, { lines: true })}</pre></section>`).join("")}
${open ? `<form method="post" action="${path}/messages/${esc(id)}/review">${hidden({ csrf, ...(draft ? { ai: "1" } : {}) })}<label for="text">Your reply${draft ? " (drafted by your agent)" : ""}</label><textarea id="text" name="text" required maxlength="10000">
${esc(draft ?? "")}</textarea><button class="main">Review reply</button></form>${canDraft ? `<form method="post" action="${path}/messages/${esc(id)}/draft">${hidden({ csrf })}<button>Suggest a reply</button></form>` : ""}` : "<p class=\"soft\">This message can no longer be answered.</p>"}${back}`),

    review: ({ id, siteHost, text, reply, ai, fields, options }) => layout("Send this reply?", `<section><p>To ${host(siteHost)}. Exactly this text will be sent:</p><pre translate="no">\n${inert(reply, { lines: true })}</pre>${ai ? "<small>It will be marked as written with AI.</small>" : ""}</section>
<section><p>In answer to what ${esc(siteHost)} wrote:</p><pre>\n${inert(text, { lines: true })}</pre></section>
${decision({ action: `${path}/messages/${id}/send`, fields, options, yes: "Send with passkey", no: "Do not send" })}`, true),

    playbook: ({ id, siteHost, handle, objective, read, moves, paused, limits, csrf }) => layout("What this site may start", `<section><p>${host(siteHost)}</p><p>Your handle: <b translate="no">${esc(handle)}</b></p>${objective ? `<p>What it says it wants, in its own words:</p><pre>\n${inert(objective)}</pre>` : ""}</section>
${paused ? `<p role="status"><b>Questions and proposals were turned off, because you refused or left ${limits.refusals} in a row.</b></p>` : ""}<p>Everything is off until you turn it on. Nothing changes without your approval of that very thing. The site is not told what you choose here.</p>
${moves.length ? "" : `<p class="soft">${read ? "This site has no playbook." : "The playbook of this site has not been read yet."}</p>`}${moves.some(m => m.on) ? `<h2>On</h2>${moves.filter(m => m.on).map(m => `<section>${entry(m.entry, limits)}<form method="post" action="${path}/playbook/${esc(id)}/stop">${hidden({ csrf, m: m.key })}<button>Turn it off</button></form></section>`).join("")}<form method="post" action="${path}/playbook/${esc(id)}/stop">${hidden({ csrf })}<button class="main">Turn everything off</button></form><p class="soft">What is waiting is cancelled.</p>` : ""}
${moves.some(m => !m.on) ? `<h2>Off</h2><form method="post" action="${path}/playbook/${esc(id)}/review">${hidden({ csrf })}${moves.filter(m => !m.on).map(m => `<section><label><input type="checkbox" name="m" value="${esc(m.key)}" style="width:auto"> Turn on</label>${m.changed ? "<p><b>The site changed this, so it was turned off.</b></p>" : ""}${entry(m.entry, limits)}</section>`).join("")}<button class="main">Review what I chose</button></form>` : ""}${back}`),

    playbookReview: ({ id, siteHost, chosen, limits, fields, options }) => layout("Turn this on?", `<section><p>${host(siteHost)}</p></section>${chosen.map(e => `<section>${entry(e, limits)}</section>`).join("")}
<ul><li><b>Nothing runs by itself.</b> You approve each action, and each thing you give, with your passkey.</li><li>The site writes every value. Check each one as if a stranger had written it. Advertising is not allowed: turn this off if you get any.</li><li>At most ${limits.connectionPerDay} questions and proposals a day. The site is not told that you refused or never looked, or whether you allow this at all.</li></ul>
${decision({ action: `${path}/playbook/${id}`, fields, options, yes: "Turn on with passkey", no: "Leave it off" })}`, true),

    // With one option it is a yes or no (0007, section 8): both answers in the kit's words, beside each other, alike, and none of them chosen.
    choice: ({ id, siteHost, site, options, until, say, open }) => { const one = options.length === 1, at = `${path}/proposals/${esc(id)}`;
      const approve = (o, words) => o.passkey ? `<form method="post" action="${at}">${hidden({ option: o.id, assertion: "", decision: "" })}<button type="button"${one ? "" : ' class="main"'} data-passkey="${esc(JSON.stringify(o.passkey))}">${words}</button><p role="alert" data-say></p></form>` : "";
      return layout(!open ? "Action" : one ? "Send this action, yes or no?" : "Choose one, or none", `<section><p>Site: ${host(siteHost)}</p><p><b>Proposed by ${host(siteHost)}. You did not ask for it.</b></p><p>It is about: ${inert(site.subject)}</p>
${open ? `<p>You can decide until ${when(until)}. If you do nothing, nothing is sent. ${IGNORED[site.ifIgnored]}</p>` : `<p role="status"><b>${esc(say)}</b></p>`}</section>
${options.map((o, i) => `<section>${one ? "" : `<h2>Option ${i + 1}</h2>`}<p>Action: <b translate="no">${esc(o.tool)}</b></p>${args(o.args, () => false, "Written by the site.")}<p>What ${esc(siteHost)} says the action does. This is the site’s claim:</p><pre>\n${inert([o.title, o.description].filter(Boolean).join("\n"), { lines: true }) || "Nothing."}</pre>
${o.whole && open ? `<p>Your passkey for ${esc(siteHost)} also signs the full definition of the action, as the site gives it. The passkey window does not show any of this: check it here.</p><pre translate="no">\n${inert(JSON.stringify(o.whole, null, 1), { lines: true })}</pre>` : ""}${o.held && open ? heldNow(o.held) : ""}${one ? "" : approve(o, `Approve option ${i + 1} with passkey`)}</section>`).join("")}
<section><p>Why you get this, in the words you saw when you turned it on. This is the site’s claim:</p><pre>\n${inert(site.reason)}</pre><p>There is no instruction of yours. If you do not know what this is about, ${one ? "answer no" : "choose none"}.</p><p><a href="${path}/messages/${esc(site.message)}">The message it came with</a></p></section>
${!open ? back : one ? `<h2>Send this action with these values?</h2>${approve(options[0], "Yes, send it. Confirm with passkey")}<form method="post" action="${at}"><button name="answer" value="refuse">No, do not send it</button></form><p class="soft">The site is not told if you answer no.</p>` : `<form method="post" action="${at}"><button name="answer" value="refuse">None of these</button></form>`}`, open); },

    ask: ({ id, siteHost, ask, open, say, now, csrf }) => { const d = ask.entry.datum, g = ask.given, give = (level, datum, title) => `<section><h2>${title}</h2><form method="post" action="${path}/asks/${esc(id)}/review">${hidden({ csrf, form: level })}<label>${inert(datum.label)} ${field(datum)}</label>
<label>For how long <select name="days"><option value="">Until ${esc(new Date(ask.keepUntil).toISOString().slice(0, 16).replace("T", " "))} UTC, as asked</option>${[1, 3, 7, 14].filter(n => now + n * 24 * 3600_000 < ask.keepUntil).map(n => `<option value="${n}">${n} ${n === 1 ? "day" : "days"}</option>`).join("")}</select></label><button class="main">Review</button></form></section>`;
      return layout(open ? "A site asks you for something" : "A question of a site", `<section><p>${host(siteHost)}</p><p>It is about: ${inert(ask.subject)}</p>${open ? `<p>You can answer until ${when(ask.until)}. If you do nothing, nothing is sent.</p>` : `<p role="status"><b>${esc(say)}</b></p>${g ? `<p>You lent it until ${when(g.keepUntil)}:</p><pre>${shown(g.value)}</pre>` : ""}`}</section>
<section>${lending(ask.entry)}<table><tr><th>Until</th><td>${when(ask.keepUntil)}</td></tr></table><p class="soft">All of this is the site’s own claim. It has to delete what you give at that time and when the connection ends. Nobody can prove that it did. Never give a password, a card number or a code.</p></section>
${open ? `${give("full", d, "Give it")}${d.less ? give("less", d.less, "Give less") : ""}<form method="post" action="${path}/asks/${esc(id)}/decline">${hidden({ csrf })}<button>Do not give it</button></form><p class="soft">Then it cannot ask you for this again for 90 days. The site is not told.</p>` : back}`); },

    askReview: ({ id, siteHost, ask, datum, given, fields, options }) => layout("Lend this to the site?", `<section><p>To ${host(siteHost)}. Exactly this will be sent:</p><pre translate="no">${shown(given.value)}</pre><p>The site calls it: ${inert(datum.label)}</p><p>Until ${when(given.keepUntil)}</p></section><section><p class="soft">In the site’s own words, not verified by anybody:</p>${lending(ask.entry)}</section>
${decision({ action: `${path}/asks/${id}`, fields, options, yes: "Lend it with passkey", no: "Do not send" })}`, true),

    proposal: ({ id, siteHost, origin, tool, title, description, args: value, typed, instruction, by, site, start, lost, say, result, whole, receipt: r, record, held, rules, fields, options }) => layout(options ? "Approve this action?" : "Action", `<section><p>Site: ${host(siteHost)}<br>Action: <b translate="no">${esc(tool)}</b>${by ? `<br><small>Prepared by your agent ${esc(by)}</small>` : ""}</p>${site ? `<p><b>Proposed by ${host(siteHost)}. You did not ask for it.</b></p>` : ""}${start ? `<p><b>Started by ${esc(start.name)}. You did not type this.</b></p>${start.before && options ? `<p role="alert"><b>You approved the same action with the same values on ${when(start.before)}.</b> If you approve, it is sent again.</p>` : ""}` : ""}${lost && options ? `<p role="alert"><b>The answer to another ${esc(tool)} at this site, that you approved on ${when(lost)}, never arrived: its outcome is unknown.</b> It may have been done. Look there before you approve this one.</p>` : ""}
${options ? "" : `<p role="status"><b>${esc(say)}</b></p>`}<h2>Exactly this ${options ? "will be sent" : "was in it"}</h2>${args(value, typed, site ? "Written by the site." : start && "Chosen by the agent, not by you.")}</section>
${start ? `<section><p>There is no instruction of yours. Text that the agent read elsewhere may be behind it. If you do not know what this is about, refuse it.</p></section>` : site ? `<section><p>There is no instruction of yours. If you do not know what this is about, refuse it.</p><p><a href="${path}/messages/${esc(site.message)}">The message it came with</a></p></section>` : `<section><p>Your instruction:</p><pre>\n${inert(instruction, { lines: true })}</pre></section>`}
<section><p>What ${esc(siteHost)} says the action does. This is the site’s claim:</p><pre>\n${inert([title, description].filter(Boolean).join("\n"), { lines: true }) || "Nothing."}</pre></section>
${whole && options ? `<section><p>Your passkey for ${esc(siteHost)} also signs the full definition of the action, as the site gives it. The passkey window does not show any of this: check it here.</p><pre translate="no">\n${inert(JSON.stringify(whole, null, 1), { lines: true })}</pre></section>` : ""}
${rules?.length ? `<section><p>Rules of ${esc(siteHost)} about this action, in its own words:</p><ul>${rules.map(x => `<li>${inert(x)}</li>`).join("")}</ul></section>` : ""}${held ? `<section>${heldNow(held)}</section><form method="post" action="${path}/proposals/${esc(id)}"><button name="answer" value="refuse">Refuse</button></form>` : ""}
${receipt(r, siteHost)}${record ? `<p><a href="${path}/proposals/${esc(id)}/record">Download the record</a></p>` : ""}
${result === undefined ? "" : `<section><p>What ${esc(siteHost)} answered. This is the site’s text:</p><pre>\n${inert(result, { lines: true })}</pre>${linksTo(result, origin).map(u => `<p>Leaves for ${esc(siteHost)}: <a href="${esc(u)}" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">${esc(u)}</a></p>`).join("")}</section>`}
${options ? decision({ action: `${path}/proposals/${id}`, fields, options, yes: "Approve with passkey", no: "Refuse" }) : back}`, !!options),

    // The holds of sites (proposal 0010). The words are ours; those of the rule are the site's, inert and marked as such.
    holds: list => layout("Holds of sites", `<p>A site can stop some actions of your agent for a while, by a rule that it published. It ends by itself. Cancelling, leaving and objecting always work, and your other actions go on.</p>${list.length ? "" : '<p class="soft">None in the last 30 days.</p>'}${list.map(h => `
<section><p>${host(h.host)}<br><small>As ${esc(h.handle)}, ${when(h.at)}</small></p>
${h.state === "shown" ? `<p role="status"><b>${h.on ? `It holds ${h.tools.map(esc).join(", ")} until ${when(h.until)}.` : h.decision?.outcome === "lifted" ? "The hold was lifted." : h.over ? "The hold is over." : "The hold ended by itself."}</b></p>${h.broken ? `<p><b>A later notice of the same hold does not follow the site’s own rules:</b> ${esc(h.broken)}. It counts for nothing here.</p>` : ""}`
      : h.state === "against_the_rules" ? `<p role="status"><b>The site says that it holds ${h.tools.length ? h.tools.map(t => inert(t)).join(", ") : "something"}. That does not follow its own rules: ${esc(h.why)}.</b></p><p>You can still try the action here. The site may refuse it.</p>`
      : h.state === "unchecked" ? "<p role=\"status\"><b>The site says that it holds something. This could not be checked: its rules or its keys cannot be read now, or it is about a time that is not on record here.</b></p><p>You can still try the action.</p>" : "<p role=\"status\"><b>This site refused, and gave no valid reason.</b></p><p>You can still try the action.</p>"}
${h.rule ? `<p>The rule, in the site’s own words:</p><pre>\n${inert(h.rule)}</pre>` : ""}${h.by ? `<p class="soft">${h.by === "rule" ? "The site says that a program applied it by counting." : `The site says that a person decided it${h.confirmed ? ", and a second one confirmed it" : ""}.`}${h.signer ? ` ${inert(h.signer.name)} (${inert(h.signer.id)}) signed it for the site. The site answers for it.` : ""}${h.only ? " Only the site knows how many are open there. This provider cannot check that number." : ""}</p>` : ""}
${h.opposed ? `<p role="status"><b>There are opposed decisions about this case, and each one is signed.</b> The one that lifts the hold counts here.</p>` : ""}${(h.opposed ? h.signed : h.decision ? [h.decision] : []).map(d => `<p>${d.by === "arbiter" ? "The arbiter" : "The site"}${h.opposed ? `, ${when(d.at)},` : ""} ${d.outcome === "lifted" ? "agreed with the objection" : "did not agree with the objection"}. Its reason:</p><pre>\n${inert(d.reason)}</pre>${d.gone ? "<p>The site has taken the key of this decision out of its rules since. It may not follow it.</p>" : ""}`).join("")}${h.fileId && (h.state === "against_the_rules" || (h.decision?.by === "field" && h.decision.outcome === "upheld")) ? `<p>You can ask ${inert(h.arbiter.name)}: ${inert(h.arbiter.url)}. The site chose it.${h.arbiter.interest ? ` What it says of its own interest: ${inert(h.arbiter.interest)}` : ""} <a href="${path}/holds/${esc(h.fileId)}/file">Make the file for it</a></p>` : ""}
${h.rule ? `<table><tr><th>To leave or cancel</th><td>${h.exits.length ? `${h.exits.map(esc).join(", ")} still ${h.exits.length === 1 ? "works" : "work"} through your agent. ` : ""}Without an agent: ${away(h.exitUrl, h.host)}</td></tr><tr><th>To object</th><td>${away(h.appealUrl, h.host)}<br><small>Number of the case: <b>${esc(h.caseId)}</b>. You need no connection and no account there. ${h.on || h.state !== "shown" ? "If nobody answers in 72 hours, the hold ends." : `The hold is over, and you can still object until ${when(h.objectUntil)}, so that what the site keeps about it is right.`}</small></td></tr></table>` : ""}</section>`).join("")}${back}`),

    // What goes to the arbiter, and that nobody sends it but the person (section 8.1).
    caseFile: ({ id, host: site, arbiter, options }) => layout("The file for the arbiter", `<p>One signed file about your case with ${host(site)}, for ${inert(arbiter.name)} (${inert(arbiter.id)}) and nobody else.</p>
<p><b>What is in it:</b> the notice of the hold and the decisions, as they were signed; what this provider found when it checked the notice; and the numbers and hashes of the calls and messages that the notice names. So whoever reads it learns which actions the site holds, the rule and its limits, when it happened to the second, and the reason of each decision, in the words of whoever decided. The notice has the identifier that the site knows you by.</p><p><b>What is not:</b> your address, what you wrote when you objected, and what your calls, your messages and their receipts say. There is only a hash of a message. A very short one, such as “Yes”, can be found out from its hash by trying.</p>
<p>This provider sends it to nobody. You take it to ${inert(arbiter.url)}, if you want. A person decides there. It can make the hold shorter, never longer.</p>
${decision({ action: `${path}/holds/${esc(id)}/file`, fields: {}, options, yes: "Download with passkey", no: "Not now" })}`, true),
    export: ({ closes, held, options }) => layout("Download your data", `${closes ? closing(closes) : ""}<p>One file with your connections, messages, replies, actions, approvals, receipts and holds of sites, and what was signed about them, with the keys to check it. No password or key that opens anything is in it.</p><p class="soft">It holds texts that sites wrote. Keep it as you would keep your mail, and do not give it to an agent that acts for you.</p>${held ? `<p><b>A site holds some of your actions now.</b> The number of the case and the addresses to object and to leave are in the file, and <a href="${path}/holds">here</a>. They work at the site without a connection, also when this provider is gone.</p>` : ""}
${decision({ action: `${path}/export`, fields: {}, options, yes: "Download with passkey", no: "Not now" })}`, true),

    problem: (title, text, again) => layout(title, `<p>${esc(text)}</p>${again ? `<p><a href="${esc(again)}">Try again</a></p>` : back}`),
  };
}

/** What became of a move of a site (proposal 0007). */
const ASKED = { off: "You have not turned this on for this site, so nothing was prepared.", unfit: "It does not fit the actions that the site offers, so nothing was prepared.", late: "It came too late, so nothing was prepared.",
  repeated: "It proposed the same less than a day before, so nothing was prepared.", limit: "It sent too many, so nothing was prepared.", old: "It had sent a newer one, or this was already decided, so nothing was prepared.",
  said_no: "You said no to this less than 90 days before, so nothing was prepared.", withdrawn: "It took back what it had sent before." };
const MOVES = { inform: "The site marked this as news about something of yours.", ask: "With this message the site asked you for something.", propose: "With this message the site proposed actions.", withdraw: "With this message the site took something back." };
const IGNORED = { nothing_changes: "The site says that then nothing changes for you.", site_decides: "<b>The site says that then it will decide by itself.</b> Ask there what that means." };

const MAX_LINK = 2000;
/** The only links that site text may become: https, in a tool result, on the site's own origin (8.4). At most five. */
export function linksTo(text, origin) {
  const found = new Set();
  for (const [match] of String(text).matchAll(/https:\/\/[^\s<>"'`\\]+/g)) {
    let end = match.length; while (end && ".,;:!?)]}".includes(match[end - 1])) end--; // a regular expression here would take quadratic time
    if (end > MAX_LINK) continue;
    const raw = match.slice(0, end);
    try { const u = new URL(raw); if (u.origin === origin && !u.username && !u.password && /^[\x21-\x7e]+$/.test(raw)) found.add(u.href); } catch { /* not a URL */ }
    if (found.size === 5) break;
  }
  return [...found];
}

/** Is this value a whole word, or a run of whole words, of the owner's instruction (8.2 rule 7)? */
export function typedBy(instruction) {
  const words = String(instruction).split(/\s+/).filter(Boolean), strip = w => w.replace(/^\p{P}+|\p{P}+$/gu, "");
  return value => {
    const text = typeof value === "string" ? value : JSON.stringify(value), n = text.split(" ").length;
    if (!text.trim()) return false;
    for (let i = 0; i + n <= words.length; i++) { const run = words.slice(i, i + n).join(" "); if (run === text || strip(run) === text) return true; }
    return false;
  };
}
