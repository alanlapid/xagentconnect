// Reading a hold and a decision about it (proposal 0010, sections 5 to 7), without asking anybody: what is said here
// depends only on what is passed in. A notice says of itself nothing that is believed before the signature holds.
// This file is the same in both starter kits; a test compares them.
import { decodeJwt, signingKeys, verifiedBy } from "./jose.mjs";
import { canonical, parseIJson } from "./i-json.mjs";
import { CASE_REQUEST, caseEnd, COUNTED, DECISION, DELEGATED, HOLD, holdEnd, isHash, isObject, isRuleId, isTool, KINDS, line, longest, MAX_INSIDE, only } from "./field-rules.mjs";

export const MAX_NOTICE = 16 * 1024;
const same = (a, b) => canonical(a) === canonical(b), text = (v, max = 200) => typeof v === "string" && v !== "" && v.length <= max;
const time = v => Number.isSafeInteger(v) && v > 0 && v < 1e11, whole = v => Number.isSafeInteger(v) && v >= 0;
/** SLACK: the two clocks differ. WAY: one call can be on its way for longer than another. */
const DAY = 24 * 3600, SKEW = 30, NOTICE = 7 * DAY, SLACK = 120, WAY = 30;

/** What a notice does against the field's own rules, in the provider's words (section 5.1). */
export const AGAINST = { version: "it names rules that the site does not publish", rule: "it names a rule that is not there, or one that only refuses a single call", signer: "whoever signed it may not apply that rule", exit: "it stops something that you need to leave", tools: "it stops an action that the rule is not about",
  provider: "the rule is about a whole provider, not about you", person: "only a person can decide that, and a program did", facts: "what it says that happened does not fit the rule", before: "it is about something from when the rule did not count", long: "it lasts longer than the site’s rules allow", calls: "it counts calls that this provider did not send, or does not say which ones", future: "it says that it begins later than now", again: "it goes on, or starts again, for something that was already used", address: "its addresses are not those of the site’s rules" };

/**
 * A signed text that others will read, taken apart: { h, c }, or null. Its header has three members, and no member is there
 * twice, because the first of two would be hidden from whoever reads the last.
 */
export function opened(jws, max) {
  if (typeof jws !== "string" || jws.length > max || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jws)) return null;
  try { // the kid is a reference like any other: words in it would go to the arbiter
    const { header: h, claims: c } = decodeJwt(jws); for (const part of jws.split(".").slice(0, 2)) parseIJson(Buffer.from(part, "base64url").toString("utf8"));
    return isObject(c) && only(h, ["typ", "alg", "kid"]) && h.alg === "ES256" && nameable(h.kid) ? { h, c } : null;
  } catch { return null; }
}
/** The members of a notice, down to the last level (section 5.1). One more, and it is no notice: the file for an arbiter has it in it as it was signed. */
const NOTICE_HAS = ["iss", "aud", "sub", "iat", "jti", "case_id", "rule", "scope", "tools", "facts", "evidence", "decided_by", "confirmed", "until", "appeal_url", "exit_url", "signer"];
const PROBLEMS = ["schema", "size", "encoding"], FACTS_HAVE = ["kind", "from", "to", "limit", "count", "window_seconds", "problem"];
const DECISION_HAS = ["iss", "aud", "sub", "iat", "jti", "case_id", "outcome", "reason", "decided_by", "until"];
const REQUEST_HAS = ["iss", "aud", "iat", "jti", "case_id"];
/** A record of the site has a reference that means nothing to anybody else. The others have the id that was given to them. */
const isRecord = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v), NAME = /^[A-Za-z0-9_.:+/=~-]{1,200}$/;
/** Can this be a reference: the id of a call or a message, a jti or a kid? One with a space or an @ in it could be the words of somebody. */
export const nameable = v => typeof v === "string" && NAME.test(v);
const evidence = e => isObject(e) && only(e, ["kind", "id", "s256"]) && (["call", "message", "receipt"].includes(e.kind) ? nameable(e.id) && isHash(e.s256) : e.kind === "own_record" && e.s256 === undefined && (e.id === undefined || isRecord(e.id)));
const twice = list => { const names = list.filter(e => e.id !== undefined).map(e => `${e.kind} ${e.id}`); return new Set(names).size !== names.length; };
function factsFit(f) {
  if (!isObject(f) || !KINDS.includes(f.kind) || !only(f, FACTS_HAVE) || !time(f.from) || !time(f.to)) return false;
  if ([f.limit, f.count, f.window_seconds].some(v => v !== undefined && !whole(v)) || ![undefined, ...PROBLEMS].includes(f.problem)) return false;
  if (COUNTED.includes(f.kind)) return whole(f.limit) && whole(f.count) && (f.kind === "quantity" || (whole(f.window_seconds) && f.window_seconds > 0));
  return f.kind !== "form" || f.problem !== undefined;
}
/** The members of section 5.1, in their form. An unknown scope is never read as a wider one: it is no notice. */
function wellFormed({ h, c }) {
  if (!only(c, NOTICE_HAS)) return false;
  const own = h.typ === HOLD ? c.signer === undefined : h.typ === DELEGATED && text(c.signer);
  const scope = c.scope === "tools" ? text(c.sub) && Array.isArray(c.tools) && c.tools.length > 0 && c.tools.length <= 50 && c.tools.every(isTool) : c.scope === "new_connections" && c.sub === undefined && c.tools === undefined;
  const rule = isObject(c.rule) && only(c.rule, ["id", "rules_version", "s256"]) && isRuleId(c.rule.id) && whole(c.rule.rules_version) && isHash(c.rule.s256);
  return own && scope && rule && time(c.iat) && time(c.until) && nameable(c.jti) && /^[A-Za-z0-9_-]{16,100}$/.test(c.case_id) && factsFit(c.facts) &&
    Array.isArray(c.evidence) && c.evidence.length <= 20 && c.evidence.every(evidence) && !twice(c.evidence) && ["rule", "person"].includes(c.decided_by) && typeof c.confirmed === "boolean" && text(c.appeal_url, 2000) && text(c.exit_url, 2000);
}
const parse = jws => opened(jws, MAX_NOTICE);
/** The claims of a notice with the form of section 5.1, or null. Nobody checked who signed it. */
export const noticeClaims = jws => { const p = parse(jws); return p && wellFormed(p) ? p.c : null; };
/** The claims of a decision with the members of section 7.1 and no other, or null. Nobody checked who signed it. */
export const decisionClaims = jws => { const p = opened(jws, MAX_INSIDE); return p?.h.typ === DECISION && only(p.c, DECISION_HAS) && nameable(p.c.jti) && Object.values(p.c).every(v => ["string", "number"].includes(typeof v)) ? p.c : null; };
/**
 * The claims of a request for the file of a case (section 8.3), or null: { iss, aud, iat, jti, case_id }, made in the last five
 * minutes, for this site. Nobody checked who signed it.
 */
export function requestClaims(jws, { clientId, now }) {
  const p = opened(jws, MAX_INSIDE), c = p?.c, s = now / 1000; if (p?.h.typ !== CASE_REQUEST || !only(c, REQUEST_HAS)) return null;
  return text(c.iss) && c.aud === clientId && time(c.iat) && c.iat >= s - 300 && c.iat <= s + SKEW && nameable(c.jti) && /^[A-Za-z0-9_-]{16,100}$/.test(c.case_id) ? c : null;
}
/** The hash of the rules that a notice names, and the kid of its key: what has to be read before it can be judged. */
export const needsOf = jws => { const p = parse(jws); return p && isHash(p.c.rule?.s256) ? { s256: p.c.rule.s256, kid: p.h.kid, delegated: p.h.typ === DELEGATED } : null; };

/** How many of these were under way within one stretch of this length: what a rule with a window counts. */
export const atOnce = (calls, ms) => Math.max(0, ...calls.map(a => calls.filter(b => b.last >= a.last && b.first <= a.last + ms).length));
/**
 * That length, in milliseconds. The difference between two clocks moves all the calls alike. It does not bring them closer to
 * each other, so it adds nothing to the window. How long a call was on its way does, a little.
 */
export const stretch = window => (window + Math.min(WAY, window / 4)) * 1000;
/**
 * What the site counted, against what this provider sent: "calls" if it is not so, "unknown" if this provider cannot tell
 * any more, or null. What somebody opened without an agent (quantity) it cannot know.
 */
function compared(rule, { facts: f, evidence }, { calls, since, began }) {
  if (!["rate", "repeat"].includes(rule.kind)) return null;
  if ((f.from + SLACK) * 1000 < began) return "calls"; // there was no connection yet, so there was no call
  if ((f.from - SLACK) * 1000 < since) return "unknown";
  const near = calls.filter(x => rule.tools.includes(x.tool) && x.last >= (f.from - SLACK) * 1000 && x.first <= (f.to + SLACK) * 1000);
  const alike = rule.kind === "rate" ? [near] : [...new Set(near.map(x => x.mark))].map(m => near.filter(x => x.mark === m));
  const named = evidence.filter(e => e.kind === "call");
  return Math.max(0, ...alike.map(l => atOnce(l, stretch(rule.window_seconds)))) < f.count || !named.length || named.some(e => !near.some(x => x.id === e.id && x.bodies.includes(e.s256))) ? "calls" : null;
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
 * unsigned: how it would be if whoever signed it could be checked, for a reader who cannot (section 8.2). Nothing is stopped on that.
 * past: the claims of the other notices of this connection that verified. earlier: those of this same case, as last read.
 */
export function readNotice(jws, { clientId, issuer, sub, keys, rules, now, past = [], earlier, used = 0, sent, unsigned = false }) {
  const none = { state: "no_valid_reason" }, p = parse(jws), s = Math.floor(now / 1000);
  if (!p || !wellFormed(p)) return none;
  const { h, c } = p, doc = rules?.doc;
  if (c.iss !== clientId || c.aud !== issuer || (c.sub !== undefined && c.sub !== sub) || c.until <= s) return none;
  // Whoever signs with a key of their own is named in those rules, and only that key counts (section 5.4).
  const signer = h.typ === DELEGATED ? (doc?.signers ?? []).find(x => x.id === c.signer) : undefined;
  if (h.typ === DELEGATED && !signer) return none;
  if (!unsigned && !verifiedBy(jws, signer ? signingKeys(signer.jwks.keys) : keys)) return none;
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
  const c = decisionClaims(jws); if (!c) return null;
  const by = c.iss === clientId ? "field" : arbiter && c.iss === arbiter.id ? "arbiter" : null, s = now / 1000;
  if (!by || c.aud !== issuer || c.case_id !== notice.case_id || c.sub !== notice.sub || !time(c.iat) || c.iat < notice.iat || c.iat > s + SKEW) return null;
  // Only a person decides, with a reason. And a decision has an end, which nobody writes further away than that of the case.
  const end = c.until ?? caseEnd(notice); if (!["upheld", "lifted"].includes(c.outcome) || !line(c.reason, 200) || ![undefined, "person"].includes(c.decided_by)) return null;
  if (!time(end) || end < holdEnd(notice) || end > caseEnd(notice) || end <= s) return null;
  return verifiedBy(jws, by === "field" ? keys : signingKeys(arbiter.jwks.keys)) ? { ...c, until: end, by } : null;
}
