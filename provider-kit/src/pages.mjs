// The owner's pages: consent, messages, replies, approvals, connections. Rendered here, from data the kit trusts.
// Text from a site is always inert, labelled with the site's host, and never interpreted (sections 7.2, 8.2, 8.4).
export const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Text with every invisible, control or bidirectional character as a visible escape. Line breaks stay in message text. */
export const visible = (v, { lines = false } = {}) => String(v).replace(/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, c => lines && c === "\n" ? c : `\\u{${c.codePointAt(0).toString(16)}}`);

/** After <pre> it goes on a new line: a browser drops the first line break there, and the owner must see all there is. */
const inert = (v, options) => esc(visible(v, options));

export const STYLE = `:root{color-scheme:light dark;--bg:#fff;--fg:#111;--soft:#666;--line:#d9d9d9;--panel:#f5f5f5;--mark:#ffe08a;--accent:#111;--on:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#121212;--fg:#f2f2f2;--soft:#a8a8a8;--line:#3a3a3a;--panel:#1e1e1e;--mark:#6b5200;--accent:#f2f2f2;--on:#111}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}main{max-width:38rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{font-size:1.6rem;line-height:1.2;margin:1.5rem 0 1rem}h2{font-size:1.05rem;margin:2.2rem 0 .6rem}a{color:inherit}.soft,small{color:var(--soft)}
section{border:1px solid var(--line);border-radius:14px;padding:1rem 1.2rem;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);border-radius:8px;padding:.7rem .8rem;margin:.4rem 0;font:14px/1.5 ui-monospace,monospace}
table{border-collapse:collapse;width:100%}th,td{border-top:1px solid var(--line);padding:.5rem .4rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{font-weight:600;width:35%}
mark{background:var(--mark);color:inherit;border-radius:3px;padding:0 .15em}.host{font-weight:600;overflow-wrap:anywhere}
textarea,input{font:inherit;width:100%;padding:.6rem;border:1px solid var(--soft);border-radius:8px;background:var(--bg);color:var(--fg)}textarea{min-height:7rem}
button{font:inherit;font-weight:600;min-height:44px;padding:.5rem 1.2rem;border-radius:10px;border:1px solid var(--soft);background:none;color:var(--fg);margin:.8rem .5rem 0 0;cursor:pointer}
button.main{background:var(--accent);color:var(--on);border-color:var(--accent)}button:disabled{opacity:.5}:focus-visible{outline:3px solid #2f6feb;outline-offset:2px}`;

export function createPages({ name, stylesheet, path, registrableDomain }) {
  /** The host in A-labels with its registrable domain marked. A port stays outside the mark: it is not part of the name. */
  const host = h => { const [, name, port = ""] = /^(.*?)(:\d+)?$/s.exec(h), known = registrableDomain(name), d = known && (name === known || name.endsWith(`.${known}`)) ? known : name;
    return `<span class="host">${esc(name.slice(0, name.length - d.length))}<mark>${esc(d)}</mark>${esc(port)}</span>`; };
  const hidden = fields => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const layout = (title, body, script) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(name)}</title>
<link rel="stylesheet" href="${path}/style.css">${stylesheet ? `<link rel="stylesheet" href="${esc(stylesheet)}">` : ""}</head><body><main><p class="soft">${esc(name)}</p><h1>${esc(title)}</h1>${body}</main>${script ? `<script src="${path}/passkey.js"></script>` : ""}</body></html>`;
  /** A form whose main button needs the passkey, and whose other button does not. */
  const decision = ({ action, fields, options, yes, no }) => `<form method="post" action="${esc(action)}">${hidden({ ...fields, assertion: "", decision: "" })}
<button type="button" class="main" data-passkey="${esc(JSON.stringify(options))}">${esc(yes)}</button><button name="answer" value="refuse">${esc(no)}</button><p role="alert" data-say></p></form>`;

  /** Every member with its name, value, nesting and type. A value the owner did not type is marked. */
  const args = (value, typed, note = "Not in your instruction word for word.") => {
    if (Array.isArray(value)) return value.length ? `<table>${value.map((v, i) => `<tr><th>${i + 1}</th><td>${args(v, typed, note)}</td></tr>`).join("")}</table>` : `<pre>[]</pre>`;
    if (value !== null && typeof value === "object") return Object.keys(value).length ? `<table>${Object.entries(value).map(([k, v]) => `<tr><th>${inert(k)}</th><td>${args(v, typed, note)}</td></tr>`).join("")}</table>` : `<pre>{}</pre>`;
    const text = esc(visible(JSON.stringify(value)));
    return typed(value) ? `<pre>${text}</pre>` : `<pre><mark>${text}</mark></pre><small>${note}</small>`;
  };
  const when = t => `<time datetime="${new Date(t).toISOString()}">${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC</time>`;
  /** What the site signed about a call. Its texts are the site's, so they are inert like the rest. */
  const RECEIPT = { missing: "This site says that it gives receipts, and it gave none for this action.", unchecked: "The site gave a receipt. It has not been checked yet.", invalid: "The site gave a receipt, and it does not hold for this action. Do not rely on it." };
  const RAN = { done: "It was done.", not_done: "Nothing was done.", awaiting_confirmation: "Nothing has happened yet: the site waits for a confirmation there.", unknown: "The site cannot tell whether it was done." };
  const receipt = (r, siteHost) => !r ? "" : `<section><h2>Receipt</h2>${RECEIPT[r.state] ? `<p>${RECEIPT[r.state]}</p>` : `<p>${host(siteHost)} signed this. It is the site’s own statement.</p>
${r.state === "differs" ? `<p role="alert"><b>What the site says it ran is not what you approved.</b></p><h2>${inert(r.tool)}</h2>${args(r.arguments, () => true)}` : "<p>Same action and values as you approved.</p>"}<p>${RAN[r.status]}</p>${r.conflict ? "<p><b>This does not agree with the site’s answer.</b> Check there.</p>" : ""}
${r.recipients.length ? `<table>${r.recipients.map(x => `<tr><th>${inert(x.kind)}</th><td><pre>${x.approved ? inert(x.value) : `<mark>${inert(x.value)}</mark>`}</pre>${x.approved ? "" : "<small>Not one of the values you approved. Check it.</small>"}</td></tr>`).join("")}</table>` : "<p class=\"soft\">It names no recipient.</p>"}${r.reference ? `<p>Its reference: ${inert(r.reference)}</p>` : ""}${r.unchecked ? "<p class=\"soft\">The site did not check your passkey’s signature.</p>" : ""}`}</section>`;
  const back = `<p><a href="${path}/">Back to your agent</a></p>`;

  return {
    layout,
    consent: ({ siteHost, claimedName, handle, act, proof, replaces, fields, options }) => layout("Connect this site to your agent?", `<section><p>${host(siteHost)}</p>
<p class="soft">It calls itself “${inert(claimedName)}”. That is the site’s own claim. Check the address above.</p><p>Your handle: <b>${esc(handle)}</b></p></section>
<h2>The site will be able to</h2><ul><li>Send messages to your agent, and read the replies you approve.</li>${act ? "<li>Offer actions. Each one still needs your approval.</li>" : ""}</ul>
<p>It receives your handle, and can use it to recognise you on other sites. You can end the connection at any time.</p>${proof === "new" ? "<p>This site asks for a passkey of its own, with which you will approve its actions. You make it in the next step.</p>" : proof === "kept" ? "<p>You keep approving its actions with the passkey you made for this site.</p>" : ""}${replaces ? "<p>This replaces your current connection with this site.</p>" : ""}
${decision({ action: `${path}/consent`, fields, options, yes: "Connect with passkey", no: "Do not connect" })}`, true),

    sitePasskey: ({ siteHost, fields, options }) => layout("Make a passkey for this site", `<section><p>${host(siteHost)}</p><p>You will use it here to approve this site’s actions. The site gets its public half, and can check each approval against it.</p>
<p class="soft">It does not sign you in, here or there. If you lose it, end the connection and connect again.</p></section>
<form method="post" action="${path}/consent/passkey">${hidden({ ...fields, created: "", decision: "" })}<button type="button" class="main" data-site-passkey="${esc(JSON.stringify(options))}">Make the passkey</button><button name="answer" value="refuse">Do not connect</button><p role="alert" data-say></p></form>`, true),

    home: ({ agents, connections, messages, proposals, ended, csrf, standing, siteProposals }) => layout("Your agent", `<p>${agents.map(a => `<b>${esc(a.handle)}</b>`).join(", ") || "No agent yet."}</p>
${standing ? `<p><a href="${path}/standing">Standing replies</a></p>` : ""}
<h2>Actions</h2>${proposals.length ? `<table>${proposals.map(p => `<tr><td><a href="${path}/proposals/${esc(p.id)}">${esc(p.tool)}</a> at ${esc(p.host)}${p.from === "site" ? "<br><small>Proposed by the site, not by you</small>" : ""}</td><td>${esc(p.say)}</td></tr>`).join("")}</table>` : "<p class=\"soft\">None.</p>"}
<h2>Messages</h2>${messages.length ? `<table>${messages.map(m => `<tr><td><a href="${path}/messages/${esc(m.id)}">From ${esc(m.host)}</a></td><td>${when(m.at)}</td><td>${m.replies ? "Answered" : m.open ? "" : "Closed"}</td></tr>`).join("")}</table>` : "<p class=\"soft\">None.</p>"}
<h2>Connected sites</h2>${connections.length ? connections.map(c => `<section>${host(c.host)}<br><small>As ${esc(c.handle)}, since ${when(c.since)}. ${c.act ? "Messages and actions." : "Messages."}</small>${siteProposals && c.act ? `<br><a href="${path}/site-proposals/${esc(c.id)}">${c.siteProposals?.on ? "This site may propose actions" : "Let this site propose actions"}</a>` : ""}
<form method="post" action="${path}/connections/${esc(c.id)}/end">${hidden({ csrf })}<button>End connection</button></form></section>`).join("") : "<p class=\"soft\">None.</p>"}${ended?.length ? `
<h2>Ended connections</h2>${ended.map(e => `<section>${host(e.host)}<br><small>As ${esc(e.handle)}, ended ${when(e.endedAt)}.</small><p role="status">${esc(e.say)}</p>${e.actions.length ? `<table>${e.actions.map(a => `<tr><td><a href="${path}/proposals/${esc(a.proposalId)}">${esc(a.tool)}</a></td><td>${{ received: "Not settled yet", stopped: "Stopped before it ran", already_executed: "Had already run" }[a.status]}${a.conflict ? ". <b>Its receipt says that it had run</b>" : ""}</td></tr>`).join("")}</table>` : ""}</section>`).join("")}` : ""}`),

    message: ({ id, siteHost, at, text, replies, open, draft, canDraft, csrf, asked, connection }) => layout("Message", `<section><p>${host(siteHost)} wrote, ${when(at)}:</p><pre>\n${inert(text, { lines: true })}</pre></section>${asked ? `
<section><p>With this message the site proposed an action. ${asked.outcome === "prepared" ? `<a href="${path}/proposals/${esc(asked.proposal)}">Look at it and decide</a>` : ASKED[asked.outcome] ?? "It is being looked at."}</p>${asked.outcome === "off" ? `<p><a href="${path}/site-proposals/${esc(connection)}">Your choice for this site</a></p>` : ""}</section>` : ""}
${replies.map(r => `<section><p>${r.standing ? "Sent under your standing permission" : "You replied"}, ${when(r.at)}:</p><pre>\n${inert(r.text, { lines: true })}</pre></section>`).join("")}
${open ? `<form method="post" action="${path}/messages/${esc(id)}/review">${hidden({ csrf, ...(draft ? { ai: "1" } : {}) })}<label for="text">Your reply${draft ? " (drafted by your agent)" : ""}</label><textarea id="text" name="text" required maxlength="10000">
${esc(draft ?? "")}</textarea><button class="main">Review reply</button></form>${canDraft ? `<form method="post" action="${path}/messages/${esc(id)}/draft">${hidden({ csrf })}<button>Suggest a reply</button></form>` : ""}` : "<p class=\"soft\">This message can no longer be answered.</p>"}${back}`),

    review: ({ id, siteHost, text, reply, ai, fields, options }) => layout("Send this reply?", `<section><p>To ${host(siteHost)}. Exactly this text will be sent:</p><pre>\n${inert(reply, { lines: true })}</pre>${ai ? "<small>It will be marked as written with AI.</small>" : ""}</section>
<section><p>In answer to what ${esc(siteHost)} wrote:</p><pre>\n${inert(text, { lines: true })}</pre></section>
${decision({ action: `${path}/messages/${id}/send`, fields, options, yes: "Send with passkey", no: "Do not send" })}`, true),

    siteProposals: ({ id, siteHost, handle, on, paused, limits, csrf, options }) => layout(on ? "This site may propose actions" : "Let this site propose actions?", `<section><p>${host(siteHost)}</p><p>Your handle: <b>${esc(handle)}</b></p></section>
${paused ? `<p role="status"><b>This was turned off, because you refused or left ${limits.refusals} in a row.</b></p>` : ""}<p>${on ? "It" : "If you allow it, it"} can ask you to approve one of its actions, about something you already have with it, such as an order or a booking. Advertising is not allowed: turn this off if you get any.</p>
<ul><li><b>Nothing runs by itself.</b> You see each action here with every value, and approve it with your passkey or refuse it.</li><li>The site chooses what it asks for, and writes every value. Check each one as if a stranger had written it.</li><li>At most ${limits.connectionPerDay} a day, and ${limits.open} waiting at once. Each one ends after a day. The site sees an action only if you approve it. It is not told that you refused or never looked, or whether you allow this at all.</li></ul>
${on ? `<form method="post" action="${path}/site-proposals/${esc(id)}/stop">${hidden({ csrf })}<button class="main">Turn it off</button></form><p class="soft">What is waiting is cancelled.</p>${back}` : decision({ action: `${path}/site-proposals/${id}`, fields: {}, options, yes: "Allow with passkey", no: "Do not allow" })}`, !on),

    proposal: ({ id, siteHost, origin, tool, title, description, args: value, typed, instruction, by, site, say, result, whole, receipt: r, record, fields, options }) => layout(options ? "Approve this action?" : "Action", `<section><p>Site: ${host(siteHost)}<br>Action: <b>${esc(tool)}</b>${by ? `<br><small>Prepared by your agent ${esc(by)}</small>` : ""}</p>${site ? `<p><b>Proposed by ${host(siteHost)}. You did not ask for it.</b></p>` : ""}
${options ? "" : `<p role="status"><b>${esc(say)}</b></p>`}<h2>Exactly this ${options ? "will be sent" : "was in it"}</h2>${args(value, typed, site && "Written by the site.")}</section>
${site ? `<section><p>There is no instruction of yours. If you do not know what this is about, refuse it.</p><p><a href="${path}/messages/${esc(site.message)}">The message it came with</a></p></section>` : `<section><p>Your instruction:</p><pre>\n${inert(instruction, { lines: true })}</pre></section>`}
<section><p>What ${esc(siteHost)} says the action does. This is the site’s claim:</p><pre>\n${inert([title, description].filter(Boolean).join("\n"), { lines: true }) || "Nothing."}</pre></section>
${whole && options ? `<section><p>Your passkey for ${esc(siteHost)} also signs the full definition of the action, as the site gives it. The passkey window does not show any of this: check it here.</p><pre>\n${inert(JSON.stringify(whole, null, 1), { lines: true })}</pre></section>` : ""}
${receipt(r, siteHost)}${record ? `<p><a href="${path}/proposals/${esc(id)}/record">Download the record</a></p>` : ""}
${result === undefined ? "" : `<section><p>What ${esc(siteHost)} answered. This is the site’s text:</p><pre>\n${inert(result, { lines: true })}</pre>${linksTo(result, origin).map(u => `<p>Leaves for ${esc(siteHost)}: <a href="${esc(u)}" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">${esc(u)}</a></p>`).join("")}</section>`}
${options ? decision({ action: `${path}/proposals/${id}`, fields, options, yes: "Approve with passkey", no: "Refuse" }) : back}`, !!options),

    problem: (title, text, again) => layout(title, `<p>${esc(text)}</p>${again ? `<p><a href="${esc(again)}">Try again</a></p>` : back}`),
  };
}

/** Why nothing was prepared from what a site proposed (proposal 0007). */
const ASKED = { off: "You have not allowed this site to propose actions, so nothing was prepared.", unfit: "It does not fit the actions that the site offers, so nothing was prepared.", late: "It came too late, so nothing was prepared.",
  repeated: "It proposed the same less than a day before, so nothing was prepared.", limit: "It proposed too many, so nothing was prepared." };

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
