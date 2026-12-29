// The owner's screens for mandates (proposal 0016, 6.2, 7.1, 8.3 and 9.1): register a device or an agent, choose what it may
// do, sign, look, resume and end. Texts of the site are inert, and marked as its own.
import { esc, visible } from "./pages.mjs";
import { refuse } from "./sites.mjs";
import { allows } from "./versions.mjs";
import { inWords, limitsInWords } from "./mandate-signing.mjs";
import { ACTIONS, MANDATE_LIFE, undoOf } from "./mandate-rules.mjs";

const DAY = 86_400, HOUR = 3600;
export const SIGNALS = { idle: "It was not used for 30 days.", needs_person: "The site wants you for one of these actions, not a machine.", receipt: "The site gave no valid receipt for a use, so it is not certain what happened.", recovery: "Your account is being recovered.", refused: "The site refused it, or nothing came of it, several times in a row.", sequence: "Two uses do not agree in their count. Somebody else may have a copy of its key.", site_changed: "The site changed its name, its addresses or its keys in the last 24 hours.", unknown: "The site gave no final answer to a use. It may have been done: check there." };
const USE = { pending: "Waiting for the site", answered: "The site answered", answered_with_error: "The site answered that it was not done", not_run: "Nothing was done", unknown: "It may have been done: check at the site" };
const STATE = { pending: "Being told to the site", active: "On", paused: "Paused", ended: "Ended" };

export function createMandatePages({ path, pages, respond, connections, csrf, mandates, holders, signing }) {
  const { host, hidden, decision, args, when, receipt, pickOne, DAYS } = pages.parts, base = `${path}/mandates`, inert = (v, o) => esc(visible(v, o));
  const kindOf = k => k === "machine" ? "Machine" : "Agent", form = (at, fields, inner) => `<form method="post" action="${base}/${at}">${hidden(fields)}${inner}</form>`;
  const act = (label, tool, constraints, undo, siteHost, description) => `<section><h2>${label ? esc(label) : `<span translate="no">${inert(tool)}</span>`}</h2>${label ? `<p class="soft">The site calls it <span translate="no">${inert(tool)}</span></p>` : ""}${description ? `<p class="soft">In the words of ${esc(siteHost)}, not verified by anybody:</p><p>${inert(description)}</p>` : ""}
${Object.keys(constraints).length ? `<table>${Object.entries(constraints).map(([k, c]) => `<tr><th>${inert(k)}</th><td><pre translate="no">${inert(inWords(c))}</pre></td></tr>`).join("")}</table>` : "<p>It takes no values.</p>"}<p>It can be undone with <span translate="no">${inert(undo)}</span>, which you do yourself.</p></section>`;
  /** A value as a person reads it. With its quotation marks only where it could be taken for something else, such as a number. */
  const plain = x => { if (typeof x !== "string" || !x || x !== x.trim()) return JSON.stringify(x); try { JSON.parse(x); return JSON.stringify(x); } catch { return x; } };
  const HOURS = [[1, "hour"], [6, "6 hours"], [12, "12 hours"], [24, "day"], [48, "2 days"], [168, "week"], [720, "30 days"]];
  const actionsOf = (m, siteHost, labels = {}) => m.actions.map(a => act(labels[a.tool.name], a.tool.name, a.arguments, undoOf(a.tool), siteHost, a.tool.description)).join("");

  async function index(owner) {
    const list = await mandates.list(owner.id), able = [];
    for (const c of await connections.list(owner.id)) if (allows(c, "mandates") && c.act && c.proofKey && c.ref) able.push(c);
    return pages.layout("Machines and agents that act within limits", `<p>You sign once what a car, a device or an agent may do at one site, with which values, how often and until when. Then it does that without asking again. You answer for what it does, and you can end it here in one step.</p>
${list.length ? `<table>${list.map(r => `<tr><td><a href="${base}/${esc(r.id)}">${inert(r.name)}</a><br><small>${kindOf(r.kind)} at ${host(r.host)}, <span translate="no">${esc(r.id.slice(0, 8))}</span></small></td><td>${STATE[r.state]}${r.state === "active" || r.state === "paused" ? `<br><small>${r.uses} of ${r.limits.total} uses</small>` : ""}</td></tr>`).join("")}</table>` : '<p class="soft">None yet.</p>'}
<h2>New</h2>${able.length ? form("new", { csrf: csrf(owner) }, `${able.length === 1 ? `<p>For ${host(able[0].host)}</p><input type="hidden" name="connection" value="${esc(able[0].id)}">` : `<p><label for="connection">Site</label><select id="connection" name="connection">${able.map(c => `<option value="${esc(c.id)}">${esc(c.host)} (${esc(c.handle)})</option>`).join("")}</select></p>`}
<fieldset><legend>What is it?</legend><label class="pick"><input type="radio" name="kind" value="machine" required> A machine, such as a car</label><label class="pick"><input type="radio" name="kind" value="agent" required> An agent: software that decides</label></fieldset>
<p><label for="name">Your name for it. The site does not see it</label><input id="name" name="name" maxlength="60" required autocomplete="off"></p><button class="main">Get a code for it</button>`) : '<p class="soft">None of your sites can take this now. A site that you connected before has to be connected again.</p>'}<p><a href="${path}/">Back to your agent</a></p>`);
  }
  async function begin(owner, f) {
    const id = String(f.get("connection") ?? ""), c = await signing.connectionOf(owner, id); if (!(await signing.offered(id, c)).length) throw refuse(409, `${c.host} offers nothing that can be delegated to a machine. If you connected it just now, wait a few seconds and try again.`);
    const made = await holders.begin(owner.id, id, { kind: f.get("kind"), name: f.get("name") });
    return pages.layout("Give this code to it", `<section><p>${host(c.host)}</p><p>Type this code in the machine or agent, within 10 minutes. It works once.</p><pre translate="no" class="code">${esc(made.code)}</pre></section>
<p>Then it shows six digits. Read them <b>on ${inert(String(f.get("name")).trim())} itself</b>. If it shows an error in place of the digits, somebody else may have used the code: begin again.</p>${digits(made.id, owner)}<p><a href="${base}/${esc(made.id)}">Type them later</a></p>`);
  }

  const digits = (id, owner) => form(`${esc(id)}/check`, { csrf: csrf(owner) }, '<p><label for="check">The six digits</label><input id="check" name="check" inputmode="numeric" autocomplete="off" maxlength="12" required></p><button class="main">Continue</button>');

  /** One field for each argument, never filled in: the owner chooses or enters every value (6.2). */
  function fields(i, o, f) {
    const had = n => esc(f?.get(n) ?? ""), ticked = (n, z) => f?.getAll(n).includes(String(z)) ? " checked" : "";
    const needed = new Set(o.tool.inputSchema.required ?? []);
    return Object.entries(o.entry.values).filter(([k]) => Object.hasOwn(o.tool.inputSchema.properties ?? {}, k)).map(([k, range], j) => {
      const [[kind, v]] = Object.entries(range), n = `v${i}.${j}`, title = `<b translate="no">${inert(k)}</b>${needed.has(k) ? "" : " (optional: leave it empty and it is never sent)"}`;
      if (kind === "equals" || kind === "one_of") return `<fieldset><legend>${title}: it may use</legend>${(kind === "equals" ? [v] : v).map((x, z) => `<label class="pick"><input type="checkbox" name="${n}" value="${z}"${ticked(n, z)}> <span translate="no">${inert(plain(x))}</span></label>`).join("")}</fieldset>`;
      if (kind === "integer_between") return `<fieldset><legend>${title}: from ${v[0]} to ${v[1]}</legend><p><label>At least <input type="number" inputmode="numeric" step="1" name="${n}.a" min="${v[0]}" max="${v[1]}" value="${had(`${n}.a`)}"></label></p><p><label>At most <input type="number" inputmode="numeric" step="1" name="${n}.b" min="${v[0]}" max="${v[1]}" value="${had(`${n}.b`)}"></label></p></fieldset>`;
      if (kind === "text") return `<fieldset><legend>${title}: the values it may use, one on each line</legend><textarea name="${n}" aria-label="${inert(k)}">\n${had(n)}</textarea></fieldset>`;
      return `<fieldset><legend>${title}: a time</legend><p><label>At most this many hours ahead (up to ${Math.floor(v / HOUR) || "less than one"}) <input type="number" inputmode="decimal" name="${n}" min="0" step="any" value="${had(n)}"></label></p></fieldset>`;
    }).join("");
  }
  function chosen(f, can) {
    const number = v => { const t = String(v ?? "").trim(); return /^-?\d{1,16}(\.\d{1,6})?$/.test(t) ? Number(t) : NaN; };
    const actions = can.flatMap((o, i) => {
      if (!f.has(`a${i}`)) return []; const out = {};
      Object.entries(o.entry.values).filter(([k]) => Object.hasOwn(o.tool.inputSchema.properties ?? {}, k)).forEach(([k, range], j) => {
        const [[kind, v]] = Object.entries(range), n = `v${i}.${j}`; let list;
        if (kind === "equals" || kind === "one_of") { const all = kind === "equals" ? [v] : v; list = [...new Set(f.getAll(n))].map(z => all[Number(z)]); if (list.some(x => x === undefined)) throw refuse(400, "One of those values is not on offer."); }
        else if (kind === "text") list = [...new Set(String(f.get(n) ?? "").split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
        else if (kind === "integer_between") { const a = f.get(`${n}.a`), b = f.get(`${n}.b`); if (a || b) out[k] = { integer_between: [number(a), number(b)] }; return; }
        else { if (f.get(n)) out[k] = { time_within_seconds: Math.round(number(f.get(n)) * HOUR) }; return; }
        if (list.length) out[k] = list.length === 1 ? { equals: list[0] } : { one_of: list };
      });
      for (const [k, c] of Object.entries(out)) if (Object.values(c).flat().some(x => typeof x === "number" && !Number.isSafeInteger(x))) throw refuse(400, `Check the value of ${visible(k)}: a whole number is needed.`);
      const lacks = (o.tool.inputSchema.required ?? []).find(k => Object.hasOwn(o.entry.values, k) && !Object.hasOwn(out, k)); if (lacks !== undefined) throw refuse(400, `Say what ${visible(lacks)} may be.`);
      const upside = Object.entries(out).find(([, c]) => c.integer_between?.[0] > c.integer_between?.[1]); if (upside) throw refuse(400, `For ${visible(upside[0])}, the least is more than the most.`);
      return [{ tool: o.tool.name, arguments: out }];
    });
    const [max_uses, hours, total, days] = ["max_uses", "hours", "total", "days"].map(k => number(f.get(k)));
    if (![max_uses, hours, total, days].every(Number.isSafeInteger) || days < 1 || days * DAY > MANDATE_LIFE) throw refuse(400, "Check the limits: whole numbers are needed.");
    if (total < max_uses) throw refuse(400, "The times in all cannot be fewer than the times in each period.");
    return { actions, limits: { max_uses, window_seconds: hours * HOUR, total }, days };
  }
  async function draftPage(owner, id, said, f) {
    const d = await holders.draft(owner.id, id); if (!d || d.state === "void") return pages.layout("That registration is over", `<p>The code ran out, or the digits were wrong three times. Nothing was delegated.</p><p><a href="${base}">Begin again</a></p>`);
    const token = { csrf: csrf(owner) }, c = await signing.connectionOf(owner, d.connection);
    if (d.state === "waiting") return pages.layout("Waiting for it", `<section><p>${host(c.host)}</p><p>No machine or agent has used the code yet. It works until ${when(d.until)}.</p></section><p><a href="${base}/${esc(id)}">Look again</a></p><p><a href="${base}">Begin again with a new code</a></p>`);
    if (d.state === "check") return pages.layout("Which digits does it show?", `<section><p>${host(c.host)}</p><p>Something used the code. Read the six digits <b>on ${inert(d.name)} itself</b>, and type them here. If it shows none, it was not yours: do not go on.</p></section>${said ? `<p role="alert"><b>${said}</b></p>` : ""}
${digits(id, owner)}<p><a href="${base}">Do not go on</a></p>`);
    const can = await signing.offered(d.connection, c), n = (name, label, min, max) => `<p><label for="${name}">${label} (${min} to ${max})</label><input id="${name}" name="${name}" type="number" inputmode="numeric" min="${min}" max="${max}" value="${esc(f?.get(name) ?? "")}" required></p>`, alone = can.length === 1;
    return pages.layout(`What may ${visible(d.name)} do?`, `<section><p>${host(c.host)}</p><p>${kindOf(d.kind)}: ${inert(d.name)}</p></section>${said ? `<p role="alert"><b>${esc(said)}</b></p>` : ""}<p>${alone ? "Choose every value that it may use." : `Choose up to ${ACTIONS} actions, and every value that it may use.`} Nothing is filled in for you.</p>
${form(`${esc(id)}/review`, token, `${can.map((o, i) => `<section>${alone ? hidden({ [`a${i}`]: 1 }) : `<label class="pick"><input type="checkbox" name="a${i}" value="1"${f?.has(`a${i}`) ? " checked" : ""}>`} <b>${o.entry.label ? esc(o.entry.label) : `<span translate="no">${inert(o.tool.name)}</span>`}</b>${alone ? "" : "</label>"}${o.tool.description ? `<p class="soft">In the words of ${esc(c.host)}: ${inert(o.tool.description)}</p>` : ""}${fields(i, o, f)}</section>`).join("")}
<h2>${alone ? "How often" : "How often, for all of them together"}</h2>${n("max_uses", "Times at most", 1, 100)}${pickOne("hours", "In any", HOURS, f?.get("hours"))}${n("total", "Times in all", 1, 1000)}${pickOne("days", "It lasts", DAYS(MANDATE_LIFE / DAY), f?.get("days"))}<button class="main">Review it</button>`)}<p><a href="${base}">Do not go on</a></p>`);
  }
  async function review(owner, id, f) {
    const d = await holders.draft(owner.id, id); if (d?.state !== "checked") throw refuse(409, "That registration is over. Begin again.");
    const c = await signing.connectionOf(owner, d.connection), p = await signing.prepare(owner, id, chosen(f, await signing.offered(d.connection, c))), labels = Object.fromEntries(p.offered.filter(o => o.entry.label).map(o => [o.tool.name, o.entry.label])), before = await mandates.unconfirmedText({ ownerId: owner.id, connection: d.connection, grantId: c.grantId });
    return pages.layout("Sign this mandate?", `<section><p>Site: ${host(c.host)}</p><p>${kindOf(d.kind)}: <b>${inert(d.name)}</b></p></section><p><b>It will do these things without asking you again.</b> You answer for what it does.</p>${actionsOf(p.m, c.host, labels)}
<table><tr><th>How often</th><td>${esc(limitsInWords(p.m.limits))}</td></tr><tr><th>Ends</th><td>${when(p.m.exp * 1000)}</td></tr></table>
<ul><li>The site learns that ${d.kind === "machine" ? "a machine" : "an agent"} may do this, with these limits. It does not learn your name for it.</li><li>Whoever has the key inside it can use it. If it is lost, sold or lent, end this.</li><li>You can end it here or at the site at any time. That undoes nothing already done.</li>${before ? `<li>${esc(before)}</li>` : ""}</ul>
${decision({ action: `${base}/${esc(id)}/sign`, fields: { csrf: csrf(owner), mandate: p.s256 }, options: p.options, yes: "Sign with passkey", no: "Do not sign" })}<p class="soft">This page works for five minutes.</p>`, true);
  }

  async function show(owner, s256) {
    const r = await mandates.mine(owner.id, s256); if (!r) throw refuse(404, "There is nothing at this address."); const m = mandates.statementOf(r), token = { csrf: csrf(owner) }, uses = await mandates.usesOf(s256), v = mandates.shown(s256, r), why = r.state === "paused" ? await signing.stuck(r).catch(e => { if (!e.expected) throw e; return "The site is out of reach now. Try again in a moment."; }) : undefined;
    const state = r.state === "pending" ? "<p role=\"status\">The site is being told. It works once the site took it.</p>" : r.state === "active" ? '<p role="status"><b>It is on.</b></p>' : r.state === "ended" ? `<p role="status"><b>${esc(v.say)}</b></p>` :
      `<section><p role="status"><b>Paused. Nothing is sent.</b></p><ul>${r.signals.map(s => `<li>${SIGNALS[s]}</li>`).join("")}</ul>${why ? `<p>${esc(why)}</p>` : `<p><a href="${base}/${esc(s256)}/resume">Look at it and resume</a></p>`}</section>`;
    return pages.layout(visible(r.name), `<section><p>${host(r.host)}</p><p>${kindOf(r.kind)}, <span translate="no">${esc(s256.slice(0, 8))}</span>. The site shows the same eight characters.</p></section>${state}
${r.state === "ended" ? "" : `${form(`${esc(s256)}/end`, token, "<button>End it</button>")}${form(`${esc(s256)}/end`, { ...token, holder: "1" }, "<button>It was lost, sold or replaced</button>")}<p class="soft">It works at once. What was already done stays done.</p>`}
${actionsOf(m, r.host, signing.labelsOf(r.clientId, m))}<table><tr><th>How often</th><td>${esc(limitsInWords(r.limits))}</td></tr><tr><th>Used</th><td>${r.units.length}</td></tr><tr><th>Signed</th><td>${when(r.signedAt)}</td></tr><tr><th>Ends</th><td>${when(r.exp * 1000)}</td></tr></table>
<h2>Uses</h2>${uses.length ? uses.map(u => `<section><p>${when(u.at)}: <b translate="no">${inert(u.tool)}</b></p>${args(u.args, () => true)}<p>${USE[u.state]}.</p>${u.answer?.text ? `<p class="soft">In the words of the site:</p><pre>\n${inert(u.answer.text, { lines: true })}</pre>` : ""}${u.receipt ? receipt(u.receipt, r.host, "it asked for") : ""}</section>`).join("") : '<p class="soft">None.</p>'}
<p><a href="${base}/${esc(s256)}/record">Download the signed record</a></p><p><a href="${base}">Back</a></p>`);
  }
  async function resumePage(owner, s256) {
    const { r, options } = await signing.prepareResume(owner, s256);
    return pages.layout("Resume it?", `<section><p>${host(r.host)}</p><p>${kindOf(r.kind)}: <b>${inert(r.name)}</b></p></section><p><b>It was paused because:</b></p><ul>${r.signals.map(s => `<li>${SIGNALS[s]}</li>`).join("")}</ul>
${actionsOf(mandates.statementOf(r), r.host, signing.labelsOf(r.clientId, mandates.statementOf(r)))}<p>${esc(limitsInWords(r.limits))}. It has used ${r.units.length}. It ends ${when(r.exp * 1000)}.</p>${decision({ action: `${base}/${esc(s256)}/resume`, fields: { csrf: csrf(owner) }, options, yes: "Resume with passkey", no: "Leave it paused" })}`, true);
  }

  /** The routes under /connections/mandates. The caller has checked the origin of a POST and who is signed in. */
  async function route(owner, id, what, f) {
    const to = at => respond.redirect(at ? `${base}/${encodeURIComponent(at)}` : base), signed = /^[\w-]{43}$/.test(id ?? "");
    if (!f) {
      if (!id && !what) return respond.page(await index(owner));
      if (id && !what) return respond.page(signed ? await show(owner, id) : await draftPage(owner, id));
      if (signed && what === "resume") return respond.page(await resumePage(owner, id));
      if (signed && what === "record") { const file = await mandates.record(owner.id, id); if (file) return respond.json(file, 200, { "content-disposition": 'attachment; filename="mandate-record.json"' }); }
    } else {
      if (f.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again.");
      if (id === "new" && !what) return respond.page(await begin(owner, f));
      if (id && !signed) {
        if (what === "check") { const said = await holders.check(owner.id, id, f.get("check")); return said === "wrong" ? respond.page(await draftPage(owner, id, "Those are not the digits. Read them again on the device itself.")) : to(id); }
        if (what === "review") {
          // What does not fit is said on the same page, with all that was typed: nobody has to begin again on a phone.
          try { return respond.page(await review(owner, id, f)); } catch (e) { if (!e.expected || e.status !== 400) throw e; return respond.page(await draftPage(owner, id, e.message, f), 400); }
        }
        if (what === "sign") return f.get("decision") === "approve" ? to(await signing.sign(owner, id, f.get("mandate"), f.get("assertion"))) : to(id);
      } else if (signed) {
        if (what === "end") { await mandates.end(owner.id, id, { holder: f.has("holder") }); return to(id); }
        if (what === "resume") { if (f.get("decision") === "approve") await signing.resume(owner, id, f.get("assertion")); return to(id); }
      }
    }
    throw refuse(404, "There is nothing at this address.");
  }
  /** What the owner's first page says: the ones that stopped and wait for them. */
  const needs = async ownerId => (await mandates.list(ownerId)).filter(r => r.state === "paused").map(r => ({ at: `mandates/${r.id}`, say: `${r.name} is paused at ${r.host}` }));
  return { route, needs };
}
