// Reads the files that the parties of a hold give an arbiter (proposal 0010, sections 8.1 and 8.2), as somebody who trusts
// neither side. It asks nobody: the keys and the rules are what the reader fetched from the parties' own addresses, never
// what came with a file. What a piece is worth is worked out here and is not a member of a file: whoever hands evidence over
// does not say how good it is. Nothing here decides anything. A person does.
import { decodeJwt, sha256, signingKeys, verifiedBy } from "./jose.mjs";
import { parseIJson } from "./i-json.mjs";
import { CASE_DAYS, CASE_FILE, caseEnd, COUNTED, isHash, MAX_FILE, PIECES, readRules } from "./field-rules.mjs";
import { AGAINST, needsOf, readDecision, readNotice } from "./hold-notice.mjs";
import { plain } from "./claim.mjs";

const SKEW = 30, SLACK = 120;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), text = (v, max = 200) => typeof v === "string" && v !== "" && v.length <= max;
const time = v => Number.isSafeInteger(v) && v > 0 && v < 1e11, jws = (v, max) => text(v, max) && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(v), only = (o, names) => Object.keys(o).every(k => names.includes(k));
const STATES = ["shown", "against_the_rules", "unchecked"];

/** What is wrong with the form of a file, or null. It is closed: an arbiter is given hashes and the data of the case, and a member that nobody knows could be anything else. */
export function fileProblem({ header: h, claims: c }) {
  if (h.typ !== CASE_FILE || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid)) return "it is not a file about a case";
  if (!only(c, ["iss", "aud", "iat", "exp", "jti", "case_id", "notice", "appealed_at", "checked", "decisions", "pieces"])) return "it has a member that a file about a case does not have";
  if (!text(c.iss, 500) || !text(c.aud, 500) || !time(c.iat) || !time(c.exp) || !text(c.jti) || !/^[A-Za-z0-9_-]{16,100}$/.test(c.case_id) || !jws(c.notice, 16 * 1024)) return "a member that it needs is missing or not usable";
  if (c.appealed_at !== undefined && !time(c.appealed_at)) return "appealed_at is not a time";
  if (c.checked !== undefined && !(isObject(c.checked) && only(c.checked, ["state", "why"]) && STATES.includes(c.checked.state) && (c.checked.why === undefined || Object.hasOwn(AGAINST, c.checked.why)))) return "checked is not one of the closed values";
  if (!Array.isArray(c.decisions) || c.decisions.length > 4 || !c.decisions.every(d => jws(d, 16 * 1024))) return "decisions is a list of at most 4 signed ones";
  if (!Array.isArray(c.pieces) || c.pieces.length > PIECES) return `pieces is a list of at most ${PIECES}`;
  for (const p of c.pieces) {
    if (!isObject(p) || !only(p, ["kind", "id", "s256", "jws"])) return "a piece has a member that it cannot have";
    if (p.kind === "own_record" ? p.s256 !== undefined || p.jws !== undefined || (p.id !== undefined && !text(p.id)) : !["call", "message", "receipt"].includes(p.kind) || !text(p.id) || !isHash(p.s256)) return "a piece is not of a known kind, with its id and its hash";
    // A receipt has the arguments and the recipients in it. The arbiter gets its hash.
    if (p.kind === "receipt" && p.jws !== undefined) return "it has a whole receipt in it, with what was done and for whom";
    if (p.jws !== undefined && !jws(p.jws, 8 * 1024)) return "a piece is not a compact JWS";
  }
  const names = c.pieces.filter(p => p.id !== undefined).map(p => `${p.kind} ${p.id}`); return new Set(names).size === names.length ? null : "a piece is in it twice";
}

/**
 * Did one of the published keys of this party make this signature? { keys, retired }, or null if they could not be fetched.
 * "yes"; "no" (it names a published key and does not hold); or "unknown": the party does not publish that key, or not for that
 * moment. begins: false for what a party signs again later with its old date, a notice or a decision of its own.
 */
function signedBy(token, party, iat, { begins = true } = {}) {
  const { kid } = decodeJwt(token).header; if (!party) return "unknown";
  if (verifiedBy(token, signingKeys(party.keys))) return "yes";
  for (const r of Array.isArray(party.retired) ? party.retired : []) { const [k] = signingKeys([r?.key]); if (k?.kid === kid && verifiedBy(token, [k])) return iat <= r.until && (!begins || iat >= r.from) ? "yes" : "unknown"; }
  return signingKeys(party.keys).some(k => k.kid === kid) ? "no" : "unknown";
}
/** All the keys that may have signed something that this party signs again with its old date. */
const everyKey = (party, iat) => [...signingKeys(party?.keys), ...signingKeys((Array.isArray(party?.retired) ? party.retired : []).filter(r => iat <= r?.until).map(r => r.key))];

/** The rules that a notice names, if this is their exact text. */
const rulesOf = (n, rules) => { try { return typeof rules === "string" && sha256(rules) === n.rule?.s256 ? readRules(rules, n.iss).doc : undefined; } catch { return undefined; } };
/** Did the site sign this notice, or whoever its rules let sign for it: "yes", "no" or "unknown". Look at this before you ask an address that came with a file for anything. */
export function signedNotice(notice, { rules, field }) {
  const needs = needsOf(notice); if (!needs) return "no";
  const { claims: n } = decodeJwt(notice), held = needs.delegated ? rulesOf(n, rules)?.signers?.find(x => x.id === n.signer)?.jwks : field; return held ? signedBy(notice, held, n.iat, { begins: false }) : "unknown";
}

/** What a piece is worth, given by one side: { class, why }. class null: it counts for nothing, not even as an indication. */
function weigh(p, by, notice, parties) {
  if (p.kind === "own_record" || p.kind === "receipt" || p.jws === undefined) return { class: "one_party", why: "word" };
  let t; try { t = decodeJwt(p.jws); } catch { return { class: null, why: "altered" }; }
  const { header: h, claims: c } = t, call = p.kind === "call", signer = call ? "provider" : "field";
  if (h.typ !== (call ? "agent-call+jwt" : "agent-message+jwt") || h.alg !== "ES256" || h.crit !== undefined || (call ? c.approval_id !== p.id || c.body_sha256 !== p.s256 : c.message_id !== p.id || c.content_sha256 !== p.s256) || !time(c.iat)) return { class: null, why: "altered" };
  if (c.iss !== (call ? notice.aud : notice.iss) || c.aud !== (call ? notice.iss : notice.aud) || c.sub !== notice.sub) return { class: null, why: "other" };
  const signed = signedBy(p.jws, parties[signer], c.iat); if (signed !== "yes") return signed === "no" ? { class: null, why: "altered" } : { class: "indication", why: "key" };
  if (c.iat < notice.facts.from - SLACK || c.iat > notice.facts.to + SLACK) return { class: "indication", why: "time" };
  // A signature shows something against whoever made it. For them it is only their word.
  return signer === by ? { class: "one_party", why: "own" } : { class: "third_party", why: "signed" };
}
const BEST = ["third_party", "one_party", "indication", null];
const WHY = { signed: "signed by the other side, about this case", both: "both sides signed that it is so", word: "only the word of who gives it", own: "signed by the side that it helps, so it is only its word", key: "signed with a key that its side does not publish for that moment", time: "real, but not from the time of the facts", altered: "it is not what was signed", other: "it is about somebody else" };

/**
 * files: what the parties gave, one from each at most. id: who reads, as the rules name them. rules: the exact text that the
 * site serves under the hash of the notice, or undefined. field, provider: { keys, retired } that the reader fetched from the
 * addresses of that side, or null if it could not. Answers
 *   problems   why a file was not read, in words. Nothing of it counts
 *   notice     { state, why, signed, claims }: the hold, judged with the rules as on the day when it was made
 *   pieces     [{ kind, id, s256, class, why, by }]. outside: those that may be used outside this connection
 *   decisions  [{ by, outcome, reason, at, until, jws }], and opposed: true if two of them contradict each other
 *   mayUphold  false if nothing but indications, or a count that nobody signed, stands behind the hold
 *   until      when the reader deletes all of it, in seconds
 */
export function readCase(files, { id, rules, field = null, provider = null, now = Date.now() }) {
  const s = Math.floor(now / 1000), problems = [], read = [], parties = { field, provider };
  for (const f of files) {
    const no = why => problems.push(why); let t; const raw = String(f).trim();
    try { if (raw.length > MAX_FILE) throw new Error("too large"); t = decodeJwt(raw); parseIJson(Buffer.from(raw.split(".")[1], "base64url").toString("utf8")); } catch { no("It cannot be read."); continue; }
    const c = t.claims, bad = fileProblem(t); if (bad) { no(`${bad[0].toUpperCase()}${bad.slice(1)}.`); continue; }
    if (c.aud !== id) { no("It is for another arbiter."); continue; }
    let n; try { n = decodeJwt(c.notice).claims; } catch { n = {}; }
    const by = c.iss === n.iss ? "field" : c.iss === n.aud ? "provider" : null;
    if (!needsOf(c.notice) || !by || c.case_id !== n.case_id || !text(n.sub) || !time(n.until) || !time(n.iat)) { no("Its notice is not one of this case and of whoever signed the file."); continue; }
    if (c.iat > s + SKEW || c.iat < n.iat || c.exp !== caseEnd(n) || c.exp <= s) { no("Its time is over, or its dates do not fit."); continue; }
    const signed = signedBy(raw, parties[by], c.iat); if (signed !== "yes") { no(signed === "no" ? "It was changed after it was signed." : "Its signature cannot be checked with the keys that its side publishes."); continue; }
    if (read.some(r => r.by === by)) { no("There is another file of the same side."); continue; }
    if (read.length && ["case_id", "iss", "aud", "sub"].some(k => read[0].n[k] !== n[k])) { no("It is about another case."); continue; }
    const doc = rulesOf(n, rules), says = signedNotice(c.notice, { rules, field });
    if (says === "no") { no("The site did not sign its notice."); continue; }
    read.push({ by, c, n, doc, sure: says === "yes" });
  }
  if (!read.length) return { problems, notice: null, pieces: [], outside: [], decisions: [], opposed: false, mayUphold: false, until: null, lines: ["No file could be used.", ...problems.map(p => `- ${p}`)] };

  // The hold, with the rules that its hash names, as on the day when it was made. What a side says of it is another matter.
  // A notice that nobody can check does not weigh against one that holds: else a side would spoil a case with a false copy.
  const sure = read.filter(r => r.sure), { doc } = sure[0] ?? read[0];
  let notice = sure.length ? undefined : { state: "unchecked", signed: false, claims: read[0].n };
  for (const { c, n } of sure.sort((a, b) => a.n.until - b.n.until)) {
    const j = !doc ? { state: "unchecked", claims: n } : readNotice(c.notice, { clientId: n.iss, issuer: n.aud, sub: n.sub, keys: everyKey(field, n.iat), rules: { doc }, now: n.iat * 1000, earlier: notice?.claims });
    // Both hold a notice of this one case. If they do not agree, the site signed two things.
    notice = notice && notice.state !== "shown" ? notice : { state: j.state, signed: true, ...(j.why ? { why: j.why } : {}), claims: j.claims ?? n, ...(j.rule ? { rule: j.rule } : {}) };
  }
  const claims = notice.claims, best = new Map();
  for (const { by, c } of read) for (const p of c.pieces) {
    const key = p.id === undefined ? `own ${best.size}` : `${p.kind} ${p.id} ${p.s256 ?? ""}`, w = weigh(p, by, claims, parties), had = best.get(key), item = { kind: p.kind, ...(p.id === undefined ? {} : { id: p.id }), ...(p.s256 ? { s256: p.s256 } : {}) };
    // What both sides put in a file that they signed is signed by both, unless what one of them handed over does not hold.
    if (had && [had.why, w.why].includes("time")) best.set(key, { ...item, by: [...had.by, by], class: "indication", why: "time" });
    else if (had) best.set(key, { ...item, by: [...had.by, by], ...(had.class !== null && w.class !== null ? { class: "third_party", why: had.why === "signed" || w.why === "signed" ? "signed" : "both" } : BEST.indexOf(had.class) <= BEST.indexOf(w.class) ? { class: had.class, why: had.why } : w) });
    else best.set(key, { ...item, by: [by], ...w });
  }
  const pieces = [...best.values()], outside = pieces.filter(p => notice.signed && p.class === "third_party"), said = read.find(r => r.by === "provider")?.c.checked;

  const arbiter = doc?.arbiter, decisions = [], seen = new Set();
  for (const d of read.flatMap(r => r.c.decisions)) {
    // Both sides bring the same one, and a site signs its own again each time that it sends it.
    const own = (() => { try { return decodeJwt(d).claims; } catch { return {}; } })(), mark = JSON.stringify([own.iss, own.jti, own.outcome, own.iat, own.reason]); if (seen.has(mark)) continue;
    const x = readDecision(d, { clientId: claims.iss, issuer: claims.aud, notice: claims, keys: everyKey(field, own.iat), arbiter: arbiter?.id === claims.aud ? undefined : arbiter, now });
    if (x) { seen.add(mark); decisions.push({ by: x.by, outcome: x.outcome, reason: x.reason, at: x.iat, until: x.until, jws: d }); } else problems.push("A decision in a file does not count: its signature, its case or its dates do not hold.");
  }
  const opposed = new Set(decisions.map(d => d.outcome)).size > 1, counts = ["rate", "repeat"].includes(claims.facts?.kind), shown = outside.filter(p => p.kind === "call").length, enough = Math.min(claims.facts?.count ?? 1, PIECES);
  // A site that counts calls has each one signed by the provider. If it does not show them, the count is only an accusation.
  const mayUphold = notice.state === "shown" && (counts ? shown >= enough : pieces.some(p => ["third_party", "one_party"].includes(p.class)));

  const when = v => time(v) ? new Date(v * 1000).toISOString() : "no usable time", f = claims.facts ?? {};
  const lines = [`Case ${claims.case_id}`, `Site: ${plain(claims.iss, 500)}`, `Provider: ${plain(claims.aud, 200)}`, `Files of: ${read.map(r => r.by === "field" ? "the site" : "the provider").join(" and ")}`, ...problems.map(p => `NOT READ: ${p}`), "",
    `The hold: ${(claims.tools ?? []).map(t => plain(t, 80)).join(", ")}, from ${when(claims.iat)} to ${when(claims.until)}.`, `The rule: ${notice.rule ? plain(notice.rule.text, 400) : "the rules that the notice names were not found at the site"}`,
    `What the site says: ${COUNTED.includes(f.kind) ? `${plain(f.count, 20)} where the limit is ${plain(f.limit, 20)}` : plain(f.kind, 20)}, between ${when(f.from)} and ${when(f.to)}. ${claims.decided_by === "person" ? "A person decided it, says the site." : "A program counted it, says the site."}`,
    `The notice: ${{ shown: "it follows the rules that the site published.", against_the_rules: `it does NOT follow the site's own rules: ${AGAINST[notice.why]}.`, unchecked: notice.signed ? "the site signed it, and it could not be compared with the rules." : "NOBODY CAN SAY that the site signed it: its key is not published." }[notice.state] ?? "it does not hold."}`,
    ...(said ? [`What the provider found when it got it: ${said.state}${said.why ? ` (${AGAINST[said.why]})` : ""}.`] : []), "", "THE PIECES",
    ...(pieces.length ? pieces.map(p => `- ${p.kind}${p.id ? ` ${plain(p.id, 200)}` : ""}: ${{ third_party: "a third party can check it", one_party: "one side says so", indication: "only an indication", null: "NOTHING" }[p.class]}. ${WHY[p.why][0].toUpperCase()}${WHY[p.why].slice(1)}.`) : ["- none"]),
    ...(counts ? [`Of the ${plain(f.count, 20)} calls that the site counts, ${shown} can be checked.`] : []), "", "DECISIONS", ...(decisions.length ? decisions.map(d => `- ${d.by === "field" ? "the site" : "the arbiter"}, ${when(d.at)}: ${d.outcome}. "${plain(d.reason, 400)}"`) : ["- none"]), ...(opposed ? ["Two of them are OPPOSED. Both are signed. The one that lifts the hold counts."] : []), "",
    "WHAT THIS DOES NOT SHOW", "- which action a call was, or what it said: there are only hashes here", "- that the person approved it: the provider signs the calls (proposal 0001 is about that)", "- that the site and the provider did not act together", "- the time: only the clocks of both sides", "- anything in a legal sense",
    "", `Delete all of this by ${when(caseEnd(claims))}: ${CASE_DAYS} days after the hold.`];
  return { problems, caseId: claims.case_id, notice, pieces, outside, decisions, opposed, mayUphold, until: caseEnd(claims), lines };
}
