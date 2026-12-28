// Reading a hold and a decision about it (proposal 0010, sections 5 to 7), without asking anybody: what is said here
// depends only on what is passed in. A notice says of itself nothing that is believed before the signature holds.
import { decodeJwt, signingKeys, verifiedBy } from "./jose.mjs";
import { same } from "./schema.mjs";
import { caseEnd, COUNTED, DECISION, DELEGATED, HOLD, isHash, isRuleId, KINDS, line, longest } from "./field-rules.mjs";

export const MAX_NOTICE = 16 * 1024;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), text = (v, max = 200) => typeof v === "string" && v !== "" && v.length <= max;
const time = v => Number.isSafeInteger(v) && v > 0 && v < 1e11, whole = v => Number.isSafeInteger(v) && v >= 0;
/** SLACK: the two clocks differ. WAY: one call can be on its way for longer than another. */
const DAY = 24 * 3600, SKEW = 30, NOTICE = 7 * DAY, SLACK = 120, WAY = 30;

/** What a notice does against the field's own rules, in the provider's words (section 5.1). */
export const AGAINST = { version: "it names rules that the site does not publish", rule: "it names a rule that is not there, or one that only refuses a single call", signer: "whoever signed it may not apply that rule", exit: "it stops something that you need to leave", tools: "it stops an action that the rule is not about",
  provider: "the rule is about a whole provider, not about you", person: "only a person can decide that, and a program did", facts: "what it says that happened does not fit the rule", before: "it is about something from when the rule did not count", long: "it lasts longer than the site’s rules allow", calls: "it counts calls that this provider did not send, or does not say which ones", future: "it says that it begins later than now", again: "it goes on, or starts again, for something that was already used", address: "its addresses are not those of the site’s rules" };

function parse(jws) {
  if (typeof jws !== "string" || jws.length > MAX_NOTICE || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jws)) return null;
  try { const { header: h, claims: c } = decodeJwt(jws); return h.alg === "ES256" && h.crit === undefined && text(h.kid) ? { h, c } : null; } catch { return null; }
}
const evidence = e => isObject(e) && (["call", "message", "receipt"].includes(e.kind) ? text(e.id) && isHash(e.s256) : e.kind === "own_record" && e.s256 === undefined && (e.id === undefined || text(e.id)));
function factsFit(f) {
  if (!isObject(f) || !KINDS.includes(f.kind) || !time(f.from) || !time(f.to)) return false;
  if (COUNTED.includes(f.kind)) return whole(f.limit) && whole(f.count) && (f.kind === "quantity" || (whole(f.window_seconds) && f.window_seconds > 0));
  return f.kind !== "form" || ["schema", "size", "encoding"].includes(f.problem);
}
/** The members of section 5.1, in their form. An unknown scope is never read as a wider one: it is no notice. */
function wellFormed({ h, c }) {
  const own = h.typ === HOLD ? c.signer === undefined : h.typ === DELEGATED && text(c.signer);
  const scope = c.scope === "tools" ? text(c.sub) && Array.isArray(c.tools) && c.tools.length > 0 && c.tools.length <= 50 && c.tools.every(t => text(t)) : c.scope === "new_connections" && c.sub === undefined && c.tools === undefined;
  return own && scope && time(c.iat) && time(c.until) && text(c.jti) && /^[A-Za-z0-9_-]{16,100}$/.test(c.case_id) && isObject(c.rule) && isRuleId(c.rule.id) && whole(c.rule.rules_version) && isHash(c.rule.s256) && factsFit(c.facts) &&
    Array.isArray(c.evidence) && c.evidence.length <= 20 && c.evidence.every(evidence) && ["rule", "person"].includes(c.decided_by) && typeof c.confirmed === "boolean" && text(c.appeal_url, 2000) && text(c.exit_url, 2000);
}
/** The hash of the rules that a notice names, and the kid of its key: what has to be read before it can be judged. */
export const needsOf = jws => { const p = parse(jws); return p && isHash(p.c.rule?.s256) ? { s256: p.c.rule.s256, kid: p.h.kid, delegated: p.h.typ === DELEGATED } : null; };

/** How many of these were under way within one stretch of this length: what a rule with a window counts. */
const atOnce = (calls, ms) => Math.max(0, ...calls.map(a => calls.filter(b => b.last >= a.last && b.first <= a.last + ms).length));
/**
 * What the site counted, against what this provider sent: "calls" if it is not so, "unknown" if this provider cannot tell
 * any more, or null. What somebody opened without an agent (quantity) it cannot know.
 */
function compared(rule, { facts: f, evidence }, { calls, since, began }) {
  if (!["rate", "repeat"].includes(rule.kind)) return null;
  if ((f.from + SLACK) * 1000 < began) return "calls"; // there was no connection yet, so there was no call
  if ((f.from - SLACK) * 1000 < since) return "unknown";
  const near = calls.filter(x => rule.tools.includes(x.tool) && x.last >= (f.from - SLACK) * 1000 && x.first <= (f.to + SLACK) * 1000);
  // The difference between two clocks moves all the calls alike. It does not bring them closer to each other, so it adds nothing to the window.
  const stretch = (rule.window_seconds + Math.min(WAY, rule.window_seconds / 4)) * 1000, alike = rule.kind === "rate" ? [near] : [...new Set(near.map(x => x.mark))].map(m => near.filter(x => x.mark === m));
  const named = evidence.filter(e => e.kind === "call");
  return Math.max(0, ...alike.map(l => atOnce(l, stretch))) < f.count || !named.length || named.some(e => !near.some(x => x.id === e.id && x.bodies.includes(e.s256))) ? "calls" : null;
}

/**
 * { state, why, claims, rule, signer }. state: "shown", and only that one stops anything; "against_the_rules", with why, a key
 * of AGAINST; "unchecked", if it counts calls
 * from a time that this provider has no record of; or "no_valid_reason".
 * keys: those of the site. rules: { doc, validUntil, absentAt } of the version with the hash that the notice names, or
 * undefined if the site publishes none with it. absentAt: when that version was last seen not to be there, in seconds.
 * changed: it took the place of other rules, so it counts 7 days after that moment and not sooner (section 4).
 * used: the start, in seconds, of a hold that is not among past any more: facts up to then were used.
 * sent: { calls: [{ id, tool, mark, first, last, bodies }], since, began }, what this provider sent on this connection, in
 * milliseconds; mark is the same for the same call, since is when the record begins and began when the connection did. undefined: it does not know. It is compared with what the site counted.
 * past: the claims of the other notices of this connection that verified. earlier: those of this same case, as last read.
 */
export function readNotice(jws, { clientId, issuer, sub, keys, rules, now, past = [], earlier, used = 0, sent }) {
  const none = { state: "no_valid_reason" }, p = parse(jws), s = Math.floor(now / 1000);
  if (!p || !wellFormed(p)) return none;
  const { h, c } = p, doc = rules?.doc;
  if (c.iss !== clientId || c.aud !== issuer || (c.sub !== undefined && c.sub !== sub) || c.until <= s) return none;
  // Whoever signs with a key of their own is named in those rules, and only that key counts (section 5.4).
  const signer = h.typ === DELEGATED ? (doc?.signers ?? []).find(x => x.id === c.signer) : undefined;
  if (h.typ === DELEGATED && !signer) return none;
  if (!verifiedBy(jws, signer ? signingKeys(signer.jwks.keys) : keys)) return none;
  const said = { claims: c, ...(signer ? { signer: { id: signer.id, name: signer.name } } : {}) }, against = why => ({ state: "against_the_rules", why, ...said });
  if (!doc || doc.rules_version !== c.rule.rules_version) return against("version");
  const rule = doc.rules.find(r => r.id === c.rule.id), f = c.facts, from = Date.parse(doc.valid_from) / 1000;
  if (!rule || rule.then !== "hold" || rule.kind !== f.kind) return against("rule");
  said.rule = rule;
  if (signer && (!signer.may.includes(rule.id) || c.iat * 1000 >= Date.parse(signer.until))) return against("signer");
  if (c.scope === "tools") {
    if (c.tools.some(t => doc.exit_tools.includes(t))) return against("exit");
    if (!c.tools.every(t => rule.tools.includes(t))) return against("tools");
  }
  if ((rule.per === "provider") !== (c.scope === "new_connections")) return against("provider");
  if (rule.kind === "conduct" && c.decided_by !== "person") return against("person");
  if (c.appeal_url !== doc.appeal_url || c.exit_url !== doc.exit_url) return against("address");
  // The limit on the length counts from iat, so an iat of tomorrow would add a day.
  if (c.iat > s + SKEW) return against("future");
  if (f.from > f.to || f.to > c.iat) return against("facts");
  if (COUNTED.includes(rule.kind) && (f.limit !== rule.limit || f.count <= rule.limit)) return against("facts");
  if (["rate", "repeat"].includes(rule.kind) && (f.window_seconds !== rule.window_seconds || f.to - f.from > rule.window_seconds)) return against("facts");
  if (f.from < from || (rules.validUntil !== undefined && f.to * 1000 > rules.validUntil) || (rules.absentAt !== undefined && f.from < rules.absentAt + (rules.changed ? NOTICE : 0))) return against("before");
  const most = c.scope === "new_connections" ? Math.min(14 * DAY, rule.max_hold_hours * 3600) : longest(rule, { person: c.decided_by === "person", confirmed: c.confirmed }) * 3600;
  if (c.until - c.iat > most) return against("long");
  const known = sent && c.scope === "tools" ? compared(rule, c, sent) : null; if (known === "calls") return against("calls");
  // One case keeps its start and its facts. It grows once at most: when a second person confirms it.
  if (earlier && (earlier.iat !== c.iat || !same(earlier.facts, f) || !same(earlier.rule, c.rule) || (c.until > earlier.until && !(c.confirmed && !earlier.confirmed)))) return against("again");
  // Between two cases, all the facts of the later one come after the earlier one began.
  if (f.from <= used) return against("again");
  if (past.some(x => { const [a, b] = x.iat <= c.iat ? [x, c] : [c, x]; return b.facts.from <= a.iat; })) return against("again");
  return known ? { state: "unchecked" } : { state: "shown", ...said };
}

/**
 * The claims of a decision about this case, with by: "field" or "arbiter", and until, its end; or null. A decision that does
 * not hold changes nothing (section 7.1). It is never good for longer than the case is kept, and it never ends before the hold.
 */
export function readDecision(jws, { clientId, issuer, notice, keys, arbiter, now }) {
  const p = parse(jws); if (!p || p.h.typ !== DECISION) return null;
  const { c } = p, by = c.iss === clientId ? "field" : arbiter && c.iss === arbiter.id ? "arbiter" : null;
  if (!by || c.aud !== issuer || c.case_id !== notice.case_id || c.sub !== notice.sub || !time(c.iat) || c.iat < notice.iat || c.iat > now / 1000 + SKEW || !text(c.jti) || !["upheld", "lifted"].includes(c.outcome) || !line(c.reason, 200)) return null;
  // Only a person decides. And a decision has an end, which nobody writes further away than that of the case.
  const end = c.until ?? caseEnd(notice); if (![undefined, "person"].includes(c.decided_by) || !time(end) || end < notice.until || end > caseEnd(notice) || end <= now / 1000) return null;
  return verifiedBy(jws, by === "field" ? keys : signingKeys(arbiter.jwks.keys)) ? { ...c, until: end, by } : null;
}
