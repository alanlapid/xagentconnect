// What may be delegated to a machine or an agent, and the two things that the owner signs about it (proposal 0016, 5, 6.2 and
// 8.3). A tool is eligible only by your own record of it: neither the site's text nor a model can make it so.
import { random, sha256 } from "./jose.mjs";
import { refuse } from "./sites.mjs";
import { allows } from "./versions.mjs";
import { isObject, isTool, only } from "./field-rules.mjs";
import { same, stable } from "./schema.mjs";
import { bytesOf, encode, s256Of, SIGNED } from "./signed.mjs";
import { ACTIONS, isConstraint, mandateOf, mandateProblem, MAX_MANDATE, resumeOf, timeText, undoOf } from "./mandate-rules.mjs";

export const REVIEWED = ["money", "personalData", "irreversible", "access", "confirmation"];
const PURPOSE = "mandate", RESUME = "resume a mandate", LIFE = 300, HOUR = 3600, DAY = 24 * HOUR;
/** What a value in your record may be: a constraint of the proposal, or `text`: what the owner types, if it matches. */
const isRange = v => isConstraint(v) || (isObject(v) && Object.keys(v).length === 1 && typeof v.text === "string" && v.text.length <= 500 && (() => { try { new RegExp(v.text, "u"); return true; } catch { return false; } })());

/** Every problem with the option `mandates`, in words. */
export function mandateProblems(o) {
  if (!isObject(o) || !only(o, ["tools", "wait", "perMinute"])) return ["mandates: an object with tools, and maybe wait and perMinute"];
  const list = []; if (!Array.isArray(o.tools) || !o.tools.length) return ["mandates.tools: at least one tool that you have classified"];
  o.tools.forEach((t, i) => {
    const at = `mandates.tools[${i}]`; if (!isObject(t) || !only(t, ["site", "tool", "hash", "label", "review", "values"])) { list.push(`${at}: site, tool, hash, label, review and values`); return; }
    if (typeof t.site !== "string" || !t.site.startsWith("https://")) list.push(`${at}.site: the client_id of the site`);
    if (!isTool(t.tool)) list.push(`${at}.tool: the name of the tool`);
    if (typeof t.hash !== "string" || !/^[\w-]{43}$/.test(t.hash)) list.push(`${at}.hash: definitionHash(...) of the definition that you reviewed`);
    if (t.label !== undefined && (typeof t.label !== "string" || !t.label.trim() || [...t.label].length > 80)) list.push(`${at}.label: your own words for it, at most 80 characters`);
    if (!isObject(t.review) || !REVIEWED.every(k => t.review[k] === false) || !only(t.review, REVIEWED)) list.push(`${at}.review: ${REVIEWED.join(", ")}, each false. A tool that has any of them, or where you are in doubt, cannot be delegated`);
    if (!isObject(t.values) || !Object.values(t.values).every(isRange)) list.push(`${at}.values: for each argument that may be sent, equals, one_of, integer_between, time_within_seconds, or text (a pattern for what the owner types)`);
  });
  if (new Set(o.tools.map(t => `${t?.site}\n${t?.tool}\n${t?.hash}`)).size !== o.tools.length) list.push("mandates.tools: the same definition twice");
  for (const k of ["wait", "perMinute"]) if (o[k] !== undefined && !(Number.isInteger(o[k]) && o[k] >= 0 && (k !== "wait" || o[k] <= 25_000))) list.push(`mandates.${k}: ${k === "wait" ? "0 to 25000 milliseconds" : "a whole number"}`);
  return list;
}

/** Is every value that c lets through also one of the record? */
export function inside(range, c) {
  const [[kind, v]] = Object.entries(range), [[is, x]] = Object.entries(c), list = is === "equals" ? [x] : is === "one_of" ? x : null;
  if (kind === "equals") return !!list && list.every(y => y === v); if (kind === "one_of") return !!list && list.every(y => v.includes(y));
  if (kind === "text") return !!list && list.every(y => typeof y === "string" && new RegExp(`^(?:${v})$`, "u").test(y));
  if (kind === "integer_between") return is === "integer_between" ? x[0] >= v[0] && x[1] <= v[1] : !!list && list.every(y => Number.isInteger(y) && y >= v[0] && y <= v[1]);
  return is === "time_within_seconds" && x <= v;
}

/** eligible(clientId, { tool, arguments }): your record has this exact definition, and allows these values. */
export const eligibleBy = entries => (clientId, { tool, arguments: args }, allowed = true) => {
  const e = allowed && entries.find(e => e.site === clientId && e.tool === tool.name && e.hash === definitionHash(tool));
  return !!e && Object.entries(args).every(([k, c]) => Object.hasOwn(e.values, k) && inside(e.values[k], c));
};
/** The hash of a whole definition as the site serves it, with every member of it: for `hash` of a tool that you reviewed. */
export const definitionHash = tool => sha256(stable(tool));

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const inWords = c => { const [[k, v]] = Object.entries(c), q = JSON.stringify; return k === "equals" ? `always ${q(v)}` : k === "one_of" ? `one of ${v.map(q).join(", ")}` : k === "integer_between" ? `a whole number from ${v[0]} to ${v[1]}` : `a time at most ${v % DAY === 0 ? plural(v / DAY, "day") : v % HOUR === 0 ? plural(v / HOUR, "hour") : plural(v, "second")} ahead`; };
export const limitsInWords = l => `At most ${plural(l.max_uses, "time")} in any ${l.window_seconds % DAY === 0 ? plural(l.window_seconds / DAY, "day") : plural(l.window_seconds / HOUR, "hour")}, and ${plural(l.total, "time")} in all`;
/** By code, from the signed members (6.1). */
export function summaryOf({ kind, actions, limits, exp }) {
  const text = `Until ${timeText(exp).slice(0, 16).replace("T", " ")} UTC, your ${kind} may do these things without asking again. ${limitsInWords(limits)}. ${actions.map(a => `${a.tool.name}${Object.keys(a.arguments).length ? ` with ${Object.entries(a.arguments).map(([k, c]) => `${k}: ${inWords(c)}`).join("; ")}` : ""}`).join(". ")}.`, all = [...text.toWellFormed()];
  return all.length <= 1000 ? all.join("") : `${all.slice(0, 997).join("")}...`;
}

export function createSigning({ store, now, issuer, verify, sites, connections, field, allowTool, mandates, holders, recovering, ownKeys }, { tools: entries }) {
  const seconds = () => Math.floor(now() / 1000), eligible = eligibleBy(entries);
  /** The connection, if it is this person's and has all that a mandate needs (section 4). */
  async function connectionOf(owner, id) {
    const held = (await connections.get(id))?.value, c = held?.ownerId === owner.id ? await connections.usable(id, held.grantId) : null; if (!c) throw refuse(404, "There is no such connection.");
    if (!allows(c, "mandates") || !c.act || !c.proofKey || !c.ref || !verify.siteKeyFits(c.proofKey)) throw refuse(409, "This connection was made before mandates existed. End it and connect the site again, to use one here.");
    if (!(await sites.site(c.clientId)).mandateUrl) throw refuse(409, "This site takes no mandates now.");
    return c;
  }
  /** What may be delegated on it now: [{ entry, tool, undo }], whole definitions as the site serves them. */
  async function offered(id, c) {
    const served = (await connections.toolsOf(id, c) ?? []).filter(t => t.whole), exits = await field.exits(c.clientId) ?? [], names = new Set(served.map(t => t.whole.name)), out = [];
    for (const { whole } of served) {
      const undo = undoOf(whole), entry = entries.find(e => e.site === c.clientId && e.tool === whole.name && e.hash === definitionHash(whole));
      if (entry && isTool(undo) && undo !== whole.name && names.has(undo) && exits.includes(undo) && allowTool({ host: c.host, tool: whole }) && !await field.stops(id, c, whole.name)) out.push({ entry, tool: whole, undo });
    }
    return out;
  }
  /** Builds the statement when the owner opens the signing screen, and keeps it for this person and session (6.2). choice: { actions: [{ tool, arguments }], limits, days }. */
  async function prepare(owner, draftId, { actions, limits, days }) {
    const d = await holders.draft(owner.id, draftId); if (d?.state !== "checked") throw refuse(409, "That registration is over. Begin again.");
    const c = await connectionOf(owner, d.connection); if (c.grantId !== d.grantId) throw refuse(409, "The connection changed. Begin again.");
    if (await recovering(owner.id)) throw refuse(403, "Your account is being recovered. Until that is over nothing can be delegated.");
    const can = await offered(d.connection, c), iat = seconds();
    if (!actions.length || actions.length > ACTIONS) throw refuse(400, `Choose 1 to ${ACTIONS} actions.`);
    const chosen = actions.map(a => { const o = can.find(o => o.tool.name === a.tool); if (!o || !eligible(c.clientId, { tool: o.tool, arguments: a.arguments })) throw refuse(400, "One of those actions or values cannot be delegated."); return { tool: o.tool, arguments: a.arguments }; });
    const body = { iss: issuer, aud: c.clientId, sub: c.sub, connection: c.ref, responsible: { kind: "person" }, signer: { role: "self" }, holder: { kind: d.kind, id: d.holderId, proof: "es256-1", cnf: { jwk: d.jwk } }, actions: chosen, limits, iat, exp: iat + days * DAY, nonce: random(16) };
    const m = { type: SIGNED.mandate.type, ...body, summary: summaryOf({ kind: d.kind, ...body }) }, raw = encode(m);
    if (raw.length > MAX_MANDATE) throw refuse(400, "These actions are too long to sign together. Choose fewer.");
    if (!mandateOf(raw)) throw refuse(400, "Check the values and limits: something is missing or outside what is allowed.");
    const s256 = s256Of(raw); return { m, s256, name: d.name, connection: c, offered: can, options: await verify.statement(owner, PURPOSE, [draftId, s256], c.proofKey, raw, {}, "mandate") };
  }
  /** One tap of the passkey, and it is sent to the site (6.4). */
  async function sign(owner, draftId, s256, assertion) {
    const d = await holders.draft(owner.id, draftId); if (d?.state !== "checked") throw refuse(409, "That registration is over. Begin again.");
    const c = await connectionOf(owner, d.connection), { statement } = await verify.check(owner, PURPOSE, [draftId, String(s256)], assertion, c.proofKey), raw = bytesOf(statement), m = mandateOf(raw), t = seconds();
    if (!m || s256Of(raw) !== s256 || t - m.iat > LIFE) throw refuse(403, "That screen was too old. Nothing was signed.");
    if (await recovering(owner.id)) throw refuse(403, "Your account is being recovered. Nothing was signed.");
    const { authenticatorData, clientDataJSON, signature } = JSON.parse(assertion), member = { statement: raw.toString("base64url"), authenticatorData, clientDataJSON, signature };
    if (mandateProblem(member, { issuer, clientId: c.clientId, sub: c.sub, ref: c.ref, key: c.proofKey, others: await ownKeys.othersOf(c) }, t)) throw refuse(403, "Nothing was signed: it does not hold on this connection.");
    // The site may have changed something while the owner was reading.
    const can = await offered(d.connection, c); if (!m.actions.every(a => can.some(o => same(o.tool, a.tool)) && eligible(c.clientId, a))) throw refuse(409, "The site changed one of these actions. Nothing was signed.");
    if (!await holders.use(draftId)) throw refuse(409, "That was signed already.");
    await holders.bind(d, s256, m.exp);
    if (!await mandates.make({ owner, id: d.connection, c, m, s256, member, holder: d })) throw refuse(409, "This connection has three already. End one first, and begin again.");
    return s256;
  }

  /** Signals that are over only by themselves (8.3). */
  async function stuck(r) { return r.signals.includes("recovery") && await recovering(r.ownerId) ? "Your account is being recovered. It cannot be resumed before that is over." : r.signals.includes("site_changed") && await mandates.justChanged(r.clientId) ? "The site changed its name, addresses or keys in the last 24 hours. It cannot be resumed before that is over." : undefined; }
  async function prepareResume(owner, s256) {
    const r = await mandates.mine(owner.id, s256); if (r?.state !== "paused") throw refuse(409, "It is not paused."); const why = await stuck(r); if (why) throw refuse(409, why);
    const c = await connectionOf(owner, r.connection), raw = encode(resumeOf(s256, r.signals, seconds(), random(16)));
    return { r, options: await verify.statement(owner, RESUME, [s256], c.proofKey, raw, {}, "resume") };
  }
  async function resume(owner, s256, assertion) {
    const r = await mandates.mine(owner.id, s256); if (!r) throw refuse(404, "There is nothing at this address."); const c = await connectionOf(owner, r.connection);
    const { statement } = await verify.check(owner, RESUME, [s256], assertion, c.proofKey), said = JSON.parse(bytesOf(statement)), { authenticatorData, clientDataJSON, signature } = JSON.parse(assertion);
    const why = await stuck(r); if (why) throw refuse(409, why); if (await recovering(owner.id)) throw refuse(403, "Your account is being recovered. Nothing was resumed.");
    const next = seconds() - said.iat <= LIFE && await mandates.change(s256, x => x.state === "paused" && same(x.signals, said.signals) ? { ...x, state: "active", signals: [], row: { refusals: 0, noEffect: 0 }, resumedAt: now(), resumes: [...(x.resumes ?? []).slice(-19), { statement, authenticatorData, clientDataJSON, signature }] } : undefined);
    if (!next) throw refuse(409, "Something new happened with it, so nothing was resumed. Look at it again.");
  }
  /** Your own words for the actions of a mandate, by the name of the tool. */
  const labelsOf = (clientId, m) => Object.fromEntries(m.actions.map(({ tool }) => [tool.name, entries.find(e => e.site === clientId && e.tool === tool.name && e.hash === definitionHash(tool))?.label]).filter(([, l]) => l));
  return { labelsOf, connectionOf, offered, prepare, sign, stuck, prepareResume, resume };
}
