// The file that a party of a hold gives an arbiter (proposal 0010, sections 8.1 and 8.2): how it is made to fit, and how
// somebody reads it who trusts neither side. The reader asks nobody: the keys and the rules are what it fetched from the
// parties' own addresses, never what came with a file. What a piece is worth is worked out here and is not a member of a
// file: whoever hands evidence over does not say how good it is. Nothing here decides anything. A person does.
// This file is the same in both starter kits; a test compares them.
import { decodeJwt, sha256, signingKeys, verifiedBy } from "./jose.mjs";
import { canonical, parseIJson } from "./i-json.mjs";
import { CASE_DAYS, CASE_FILE, caseEnd, COUNTED, isHash, isObject, MAX_FILE, MAX_INSIDE, only, PIECES, plain, readRules, sharesKey } from "./field-rules.mjs";
import { AGAINST, atOnce, decisionClaims, nameable, needsOf, noticeClaims, opened, readDecision, readNotice, stretch } from "./hold-notice.mjs";

const SKEW = 30, SLACK = 120, MAX_DECISIONS = 4;
const text = (v, max = 200) => typeof v === "string" && v !== "" && v.length <= max, time = v => Number.isSafeInteger(v) && v > 0 && v < 1e11;
const STATES = ["shown", "against_the_rules", "unchecked"];
const FILE_HAS = ["iss", "aud", "iat", "exp", "jti", "case_id", "notice", "appealed_at", "checked", "decisions", "pieces"];

// --- the form ------------------------------------------------------------------------------------------------
/** What a signed piece may have in it: the token of a call (v0.1, 8.3, and proposal 0006) and the proof of a message (0011). */
const SIGNED = {
  call: { typ: "agent-call+jwt", has: ["iss", "aud", "sub", "iat", "exp", "jti", "htm", "htu", "body_sha256", "approval_id", "authority_checked_at"] },
  message: { typ: "agent-message+jwt", has: ["iss", "aud", "sub", "iat", "message_id", "content_sha256"] },
};
const matches = form => v => typeof v === "string" && form.test(v), address = matches(/^https:\/\/[^\s@]{1,2000}$/);
/** The form of each of those members. None has a place for words: an arbiter reads them all. */
const FORM = { iss: address, aud: address, sub: v => text(v), iat: time, exp: time, jti: matches(/^[A-Za-z0-9_.:+/=~-]+$/), htm: matches(/^[A-Z]{1,16}$/), htu: address, body_sha256: isHash, content_sha256: isHash, approval_id: nameable, message_id: nameable, authority_checked_at: time };
/** The signed text of a piece, if it has the members of its type, in their form, and no other. Nobody checked who signed it. */
function signedPiece({ kind, jws }) {
  const form = Object.hasOwn(SIGNED, kind) ? SIGNED[kind] : undefined, t = form && opened(jws, MAX_INSIDE);
  return t && t.h.typ === form.typ && only(t.c, form.has) && Object.entries(t.c).every(([k, v]) => FORM[k](v)) ? t.c : null;
}
function pieceProblem(p) {
  if (!isObject(p) || !only(p, ["kind", "id", "s256", "jws"])) return "a piece has a member that it cannot have";
  if (p.kind === "own_record" ? p.s256 !== undefined || p.jws !== undefined || (p.id !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(p.id)) : !["call", "message", "receipt"].includes(p.kind) || !nameable(p.id) || !isHash(p.s256)) return "a piece is not of a known kind, with its id and its hash";
  // A receipt has the arguments and the recipients in it. The arbiter gets its hash.
  if (p.kind === "receipt" && p.jws !== undefined) return "it has a whole receipt in it, with what was done and for whom";
  return p.jws !== undefined && !signedPiece(p) ? "a signed piece has a member that it cannot have, or not in its form, or is not one" : null;
}
/** What only one side can say of its own part: the site when somebody objected, the provider what it found. */
function sideProblem(c) {
  if (c.appealed_at !== undefined && !time(c.appealed_at)) return "appealed_at is not a time";
  if (c.checked !== undefined && !(isObject(c.checked) && only(c.checked, ["state", "why"]) && STATES.includes(c.checked.state) && (c.checked.why === undefined || Object.hasOwn(AGAINST, c.checked.why)))) return "checked is not one of the closed values";
  const n = noticeClaims(c.notice); if (!n) return "its notice has a member that a notice does not have, or not in its form, or lacks one";
  if (c.appealed_at !== undefined && c.iss !== n.iss) return "only the site says when somebody objected";
  return c.checked !== undefined && c.iss !== n.aud ? "only the provider says what it found" : null;
}
/** What is wrong with the form of a file, or null. It is closed, down to what is signed inside: an arbiter is given hashes and the data of the case, and a member that nobody knows could be anything else. */
export function fileProblem({ header: h, claims: c }) {
  if (h.typ !== CASE_FILE || h.alg !== "ES256" || !only(h, ["typ", "alg", "kid"]) || !nameable(h.kid)) return "it is not a file about a case";
  if (!isObject(c) || !only(c, FILE_HAS)) return "it has a member that a file about a case does not have";
  if (!text(c.iss, 500) || !text(c.aud, 500) || !time(c.iat) || !time(c.exp) || !nameable(c.jti) || !/^[A-Za-z0-9_-]{16,100}$/.test(c.case_id) || typeof c.notice !== "string") return "a member that it needs is missing or not usable";
  const side = sideProblem(c); if (side) return side;
  if (!Array.isArray(c.decisions) || c.decisions.length > MAX_DECISIONS || !c.decisions.every(d => decisionClaims(d))) return `decisions is a list of at most ${MAX_DECISIONS} signed ones, with the members of a decision and no other`;
  if (!Array.isArray(c.pieces) || c.pieces.length > PIECES) return `pieces is a list of at most ${PIECES}`;
  for (const p of c.pieces) { const bad = pieceProblem(p); if (bad) return bad; }
  const names = c.pieces.filter(p => p.id !== undefined).map(p => `${p.kind} ${p.id}`); return new Set(names).size === names.length ? null : "a piece is in it twice";
}

// --- making one ----------------------------------------------------------------------------------------------
/**
 * The claims of a file, cut so that a reader takes them. A signature that is too large, or that has something else in it,
 * is left out, and the piece stays with its hash. If all of it is still too large, the largest signatures go first.
 */
export function fitFile(claims) {
  const seen = new Set(), fresh = p => { const k = `${p.kind} ${p.id}`; return p.id === undefined || (!seen.has(k) && !!seen.add(k)); };
  const pieces = claims.pieces.filter(fresh).slice(0, PIECES).map(({ jws, ...p }) => jws !== undefined && signedPiece({ ...p, jws }) ? { ...p, jws } : p);
  const c = { ...claims, decisions: claims.decisions.filter(d => decisionClaims(d)).slice(0, MAX_DECISIONS), pieces };
  // Base64 makes four characters of three bytes, and the header and the signature need some more.
  while (Buffer.byteLength(JSON.stringify(c)) * 4 / 3 > MAX_FILE - 1024 && pieces.some(p => p.jws)) { const { jws: _, ...bare } = pieces.reduce((a, b) => (b.jws?.length ?? 0) > (a.jws?.length ?? 0) ? b : a), i = pieces.findIndex(p => p.kind === bare.kind && p.id === bare.id); pieces[i] = bare; }
  return c;
}
/** Throws, in words, if a reader would refuse this file of one's own. Whoever makes one looks at it before giving it away. */
export function checkFile(jws, ctx) { const { read, problems } = readCase([jws], ctx); if (read.length !== 1) throw new Error(`the file about a case cannot be read by an arbiter: ${problems.join(" ")}`); return jws; }

// --- signatures ----------------------------------------------------------------------------------------------
const retiredOf = party => Array.isArray(party?.retired) ? party.retired.filter(isObject) : [];
/**
 * Did one of the published keys of this party make this signature? party: { keys, retired }, or null if they could not be
 * fetched. "yes"; "no": it names a published key, one that signs or a retired one, and does not hold; or "unknown": the party
 * does not publish that key, or not for that moment. begins: false for what a party signs again later with its old date, a
 * notice or a decision of its own.
 */
function signedBy(token, party, iat, { begins = true } = {}) {
  if (!party) return "unknown";
  const { kid } = decodeJwt(token).header, live = signingKeys(party.keys); if (verifiedBy(token, live)) return "yes";
  const old = retiredOf(party).map(r => ({ r, key: signingKeys([r.key])[0] })).filter(({ key }) => key?.kid === kid), made = old.find(({ key }) => verifiedBy(token, [key]))?.r;
  if (made) return iat <= made.until && (!begins || iat >= made.from) ? "yes" : "unknown";
  return old.length || live.some(k => k.kid === kid) ? "no" : "unknown";
}
/** All the keys that may have signed something that this party signs again with its old date. */
const everyKey = (party, iat) => [...signingKeys(party?.keys), ...signingKeys(retiredOf(party).filter(r => iat <= r.until).map(r => r.key))];
const allKeys = party => [...signingKeys(party?.keys), ...signingKeys(retiredOf(party).map(r => r.key))];

/** The rules that a notice names, if this is their exact text. */
const rulesOf = (n, rules) => { try { return typeof rules === "string" && sha256(rules) === n.rule?.s256 ? readRules(rules, n.iss).doc : undefined; } catch { return undefined; } };
/** Did this side sign its file: "yes", "no" or "unknown". Look at this before you ask any other address. */
export const signedFile = (jws, party) => signedBy(jws, party, decodeJwt(jws).claims.iat);
/** Did the site sign this notice, or whoever its rules let sign for it: "yes", "no" or "unknown". Look at this before you ask an address that came with a file for anything. */
export function signedNotice(notice, { rules, field }) {
  const needs = needsOf(notice); if (!needs) return "no";
  const { claims: n } = decodeJwt(notice), held = needs.delegated ? rulesOf(n, rules)?.signers?.find(x => x.id === n.signer)?.jwks : field;
  return held ? signedBy(notice, held, n.iat, { begins: false }) : "unknown";
}

/**
 * Does the provider sign in this file that it checked the notice when it came? The name of a key is only a hint, and the site can
 * put another key under it. Then a notice that seems false is one that nobody can check, for every reader (section 8.2).
 */
export const vouched = file => ["shown", "against_the_rules"].includes(file.checked?.state);

// --- which files count ---------------------------------------------------------------------------------------
/** One file: { r } if it counts, or { no }, why not, in words. read: those that count already. said: what the reader found out about its notice before, if it did. */
function readFile(raw, { id, rules, validUntil, field, provider, signed: said, s }, read) {
  let t; try { if (raw.length > MAX_FILE) throw new Error("too large"); t = decodeJwt(raw); for (const part of raw.split(".").slice(0, 2)) parseIJson(Buffer.from(part, "base64url").toString("utf8")); } catch { return { no: "It cannot be read." }; }
  const c = t.claims, bad = fileProblem(t); if (bad) return { no: `${bad[0].toUpperCase()}${bad.slice(1)}.` };
  if (c.aud !== id) return { no: "It is for another arbiter." };
  const n = noticeClaims(c.notice), by = c.iss === n.iss ? "field" : c.iss === n.aud ? "provider" : null;
  if (!by || c.case_id !== n.case_id || !text(n.sub)) return { no: "Its notice is not one of this case and of whoever signed the file." };
  if (c.iat > s + SKEW || c.iat < n.iat || c.exp !== caseEnd(n) || c.exp <= s) return { no: "Its time is over, or its dates do not fit." };
  const signed = signedBy(raw, by === "field" ? field : provider, c.iat);
  if (signed !== "yes") return { no: signed === "no" ? "It was changed after it was signed." : "Its signature cannot be checked with the keys that its side publishes." };
  if (read.some(r => r.by === by)) return { no: "There is another file of the same side." };
  if (read.length && ["case_id", "iss", "aud", "sub"].some(k => read[0].n[k] !== n[k])) return { no: "It is about another case." };
  let says = said ?? signedNotice(c.notice, { rules, field }); const otherKey = said === undefined && says === "no" && by === "provider" && vouched(c); if (otherKey) says = "unknown";
  if (says === "no") return { no: "The site did not sign its notice." };
  const doc = rulesOf(n, rules), r = { by, c, n, doc, validUntil, parties: { field, provider }, sure: says === "yes", ...(otherKey ? { otherKey } : {}) };
  // What nobody can check has to be as the rules ask, and they have to name whoever reads. An end that the site gives them now keeps nobody out.
  return says === "unknown" && doc && (doc.arbiter?.id !== id || judge(r, doc, undefined).state !== "shown") ? { no: "Nobody can say that the site signed that notice, and it is not as the rules ask." } : { r };
}

// --- the hold ------------------------------------------------------------------------------------------------
/** The notice of a file with these rules, as on the day when it was made, whoever signed it. */
const judge = (r, doc, validUntil) => readNotice(r.c.notice, { clientId: r.n.iss, issuer: r.n.aud, sub: r.n.sub, rules: { doc, validUntil }, now: r.n.iat * 1000, unsigned: true });
const start = n => canonical([n.iat, n.rule, n.facts]), sameStart = (a, b) => start(a) === start(b);
/**
 * The hold, with the rules that its hash names, as on the day when it was made. What a side says of it is another matter.
 * A notice that nobody can check does not weigh against one that holds: else a side would spoil a case with a false copy.
 * Both sides may hold one. The site may have made it end sooner since, and then the shorter one counts; or longer, when a
 * second person confirmed it. If anything else differs, the site signed two things about one case, whatever each of them is
 * worth by itself. twice: the reader saw that before, in a file that it does not have any more.
 */
function readHold(read, twice) {
  const sure = read.filter(r => r.sure), all = (sure.length ? sure : read.slice(0, 1)).sort((a, b) => a.n.until - b.n.until), docOf = r => read.find(x => x.doc && x.n.rule.s256 === r.n.rule.s256)?.doc, doc = docOf(all[0]);
  // Who signed it was looked at when the file was read (sure), and it is not asked again here.
  const seen = all.map(r => ({ ...(docOf(r) ? judge(r, docOf(r), r.validUntil) : { state: "unchecked" }), n: r.n })), grown = seen.find(x => x.n.confirmed && !seen[0].n.confirmed), best = grown ?? seen[0], two = twice || !seen.every(x => sameStart(x.n, best.n)), bad = two ? { state: "against_the_rules", why: "again" } : seen.find(x => x.state !== "shown");
  const { state, why } = bad ?? best, says = { claims: best.n, ...(best.rule ? { rule: best.rule } : {}) };
  return { doc, all, notice: sure.length ? { state, signed: true, ...(why ? { why } : {}), ...says, ...(two ? { twice: true } : {}), ...(!grown && seen.some(x => x.n.until !== best.n.until) ? { shortened: true } : {}) } : { state: "unchecked", signed: false, follows: state === "shown", ...says } };
}

// --- the pieces ----------------------------------------------------------------------------------------------
/**
 * What a piece is worth, given by one side: { class, why, iat }. class null: it counts for nothing, not even as an indication.
 * iat: when it was, if somebody says so whom an early or a late date does not help. A date inside the facts helps the site. So the
 * provider's signature on a call says when, whoever brings it, and the site's own on a message only if the provider brings it.
 */
function weigh(p, by, notice, parties) {
  if (p.jws === undefined) return { class: "one_party", why: "word" };
  const c = signedPiece(p), call = p.kind === "call", signer = call ? "provider" : "field";
  if (!c || (call ? c.approval_id !== p.id || c.body_sha256 !== p.s256 : c.message_id !== p.id || c.content_sha256 !== p.s256) || !time(c.iat)) return { class: null, why: "altered" };
  if (c.iss !== (call ? notice.aud : notice.iss) || c.aud !== (call ? notice.iss : notice.aud) || c.sub !== notice.sub) return { class: null, why: "other" };
  const signed = signedBy(p.jws, parties[signer], c.iat); if (signed !== "yes") return signed === "no" ? { class: null, why: "altered" } : { class: "indication", why: "key" };
  if (c.iat < notice.facts.from - SLACK || c.iat > notice.facts.to + SLACK) return { class: "indication", why: "time" };
  // A signature shows something against whoever made it. For them it is only their word.
  return signer === by ? { class: "one_party", why: "own", ...(by === "provider" ? { iat: c.iat } : {}) } : { class: "third_party", why: "signed", iat: c.iat };
}
/** What the same piece is worth when both sides give it. A copy that does not hold counts as if nobody had given it. */
function together(a, b) {
  if (a.class === null || b.class === null) return a.class === null ? b : a;
  // What is signed against a side stays so, whatever that side signs later about it.
  const signed = [a, b].find(x => x.why === "signed"); if (signed) return signed;
  const late = [a, b].find(x => x.why === "time"); if (late) return late;
  return { class: "third_party", why: "both", iat: a.iat ?? b.iat };
}
/** All the pieces, each once. named: every notice names it, so it can carry the hold. */
function readPieces(read, all, claims) {
  const found = new Map(), naming = p => all.every(r => r.n.evidence.some(e => e.kind === p.kind && e.id === p.id && e.s256 === p.s256));
  for (const { by, c, parties } of read) for (const p of c.pieces) {
    const key = p.id === undefined ? `own ${found.size}` : `${p.kind} ${p.id} ${p.s256 ?? ""}`, had = found.get(key), w = weigh(p, by, claims, parties);
    found.set(key, { kind: p.kind, ...(p.id === undefined ? {} : { id: p.id }), ...(p.s256 ? { s256: p.s256 } : {}), by: [...(had?.by ?? []), by], named: naming(p), ...(had ? together(had, w) : w) });
  }
  return [...found.values()];
}
/**
 * The least that can carry a hold (section 8.2): what the notice names and somebody else can check. The word of one side is not
 * enough for any kind of rule. { need, have, shown }: shown is before the time of the rule is looked at. Where the provider
 * cannot compare the times itself (quantity, form and conduct), only a piece with a time counts (weigh): else a site would leave
 * the token out to hide that the call is from another time, or sign its old message again with a new date.
 */
function enough(pieces, facts, said) {
  const good = pieces.filter(p => p.named && p.class === "third_party"), dated = good.filter(p => p.iat !== undefined), calls = list => list.filter(p => p.kind === "call").length;
  if (!COUNTED.includes(facts.kind)) return { need: 1, have: dated.length, shown: dated.length };
  if (facts.kind === "quantity") return { need: Math.min(facts.count, PIECES), have: calls(dated), shown: calls(dated) };
  return { need: Math.min(facts.count, PIECES), have: carried(pieces, facts, said), shown: calls(good) };
}
/**
 * Of the calls that somebody else can check, how many the notice names and left as close to each other as its rule says. A
 * token says when its call left. Without one nobody here knows, so the call counts only if the provider, which has the times,
 * found that the notice holds: else a site would hide with a token that its calls were far apart.
 */
function carried(pieces, facts, said) {
  const calls = pieces.filter(p => p.kind === "call" && p.named && p.class === "third_party"), timed = calls.filter(p => p.iat !== undefined);
  return (said?.state === "shown" ? calls.length - timed.length : 0) + atOnce(timed.map(p => ({ first: p.iat * 1000, last: p.iat * 1000 })), stretch(facts.window_seconds));
}

// --- the decisions -------------------------------------------------------------------------------------------
/** Both sides bring the same one, and a site signs its own again each time that it sends it: it is one decision. */
function readDecisions(read, all, { arbiter, now }) {
  const decisions = [], seen = new Set(), problems = [];
  for (const { d, field } of read.flatMap(r => r.c.decisions.map(d => ({ d, field: r.parties.field })))) {
    const own = decisionClaims(d), mark = canonical([own.iss, own.jti ?? null, own.outcome ?? null, own.iat ?? null, own.reason ?? null]); if (seen.has(mark)) continue;
    // The two sides may hold notices with different ends (readHold), and it was made for one of them.
    const x = all.map(({ n }) => readDecision(d, { clientId: n.iss, issuer: n.aud, notice: n, keys: everyKey(field, own.iat), arbiter, now })).find(Boolean);
    if (x) { seen.add(mark); decisions.push({ by: x.by, outcome: x.outcome, reason: x.reason, at: x.iat, until: x.until, jws: d }); } else problems.push("A decision in a file does not count: its signature, its case or its dates do not hold.");
  }
  return { decisions, problems };
}

// --- in words, for the person who decides --------------------------------------------------------------------
const WHY = { signed: "signed by the other side, about this case", both: "both sides signed that it is so", word: "only the word of who gives it", own: "signed by the side that it helps, so it is only its word", key: "signed with a key that its side does not publish for that moment", time: "real, but not from the time of the facts", altered: "it is not what was signed", other: "it is about somebody else" };
const CLASS = { third_party: "a third party can check it", one_party: "one side says so", indication: "only an indication", null: "NOTHING" };
const when = v => time(v) ? new Date(v * 1000).toISOString() : "no usable time", capital = v => `${v[0].toUpperCase()}${v.slice(1)}`;
const pieceLine = p => `- ${p.kind}${p.id ? ` ${plain(p.id, 200)}` : ""}: ${CLASS[p.class]}. ${capital(WHY[p.why])}.${p.named ? "" : " THE NOTICE DOES NOT NAME IT, so it carries nothing."}`;
function holdLines({ claims: c, ...notice }) {
  const f = c.facts, found = { shown: "it follows the rules that the site published.", against_the_rules: `it does NOT follow the site's own rules: ${AGAINST[notice.why]}.`,
    unchecked: notice.signed ? "the site signed it, and it could not be compared with the rules." : `NOBODY CAN SAY that the site signed it: its key is not published.${notice.follows ? " It has the form that the site's rules ask for. The hold can be lifted, and not upheld." : ""}` }[notice.state] ?? "it does not hold.";
  return [`The hold: ${(c.tools ?? []).map(t => plain(t, 80)).join(", ")}, from ${when(c.iat)} to ${when(c.until)}.`, ...(notice.twice ? ["THE SITE SIGNED TWO NOTICES with this number that say different things. So the hold can be lifted, and not upheld."] : notice.shortened ? ["The site signed another notice of it with a later end. The sooner one counts."] : []), `The rule: ${notice.rule ? plain(notice.rule.text, 400) : "the rules that the notice names were not found at the site"}`,
    `What the site says: ${COUNTED.includes(f.kind) ? `${plain(f.count, 20)} where the limit is ${plain(f.limit, 20)}` : plain(f.kind, 20)}, between ${when(f.from)} and ${when(f.to)}. ${c.decided_by === "person" ? "A person decided it, says the site." : "A program counted it, says the site."}`, `The notice: ${found}`];
}
const LIMITS = ["- which action a call was, or what it said: there are only hashes here", "- that the calls of a rule about repeating were the same: only the provider knows that", "- that the person approved it: the provider signs the calls (proposal 0001 is about that)", "- that the site and the provider did not act together", "- who the arbiter of the rules is: the site chose it", "- the time: only the clocks of both sides", "- anything in a legal sense"];
function report({ read, problems, notice, pieces, decisions, opposed, said, count, until, shared }) {
  const c = notice.claims;
  return [`Case ${c.case_id}`, `Site: ${plain(c.iss, 500)}`, `Provider: ${plain(c.aud, 200)}`, `Files of: ${read.map(r => r.by === "field" ? "the site" : "the provider").join(" and ")}`, ...problems.map(p => `NOT READ: ${p}`), "", ...holdLines(notice),
    ...(said ? [`What the provider found when it got it: ${said.state}${said.why ? ` (${AGAINST[said.why]})` : ""}.${said.state === "against_the_rules" ? " So the hold cannot be upheld here." : ""}`] : []), ...(shared ? ["The arbiter of these rules has a key of one of the sides, so its decisions count for nothing."] : []), "", "THE PIECES", ...(pieces.length ? pieces.map(pieceLine) : ["- none"]),
    ...(COUNTED.includes(c.facts.kind) ? [`Of the ${plain(c.facts.count, 20)} ${c.facts.kind === "quantity" ? "that the site counts as open" : "calls that the site counts"}, ${notice.signed ? count.shown : 0} can be checked${notice.signed && count.shown > count.have ? `, and ${count.have} of them ${count.have === 1 ? "is" : "are"} within the time of the rule` : ""}.`] : []), ...(count.have < count.need ? [`WHAT THERE IS DOES NOT CARRY THE HOLD: it takes ${count.need} that the notice names and somebody else can check${["rate", "repeat"].includes(c.facts.kind) ? "" : ", with the signature that says when (for a message, brought by the provider)"}, and there ${count.have === 1 ? "is" : "are"} ${count.have}.`] : []), "", "DECISIONS", ...(decisions.length ? decisions.map(d => `- ${d.by === "field" ? "the site" : "the arbiter"}, ${when(d.at)}: ${d.outcome}. "${plain(d.reason, 400)}"`) : ["- none"]),
    ...(opposed ? ["Two of them are OPPOSED. Both are signed. The one that lifts the hold counts."] : []), "", "WHAT THIS DOES NOT SHOW", ...LIMITS, "", `Delete all of this by ${when(until)}: ${CASE_DAYS} days after the hold.`];
}

/**
 * files: what the parties gave, one from each at most. Each is the text of the file or, for a reader that took it before,
 * { file, signed, rules, validUntil, field, provider }: what that reader found out then, which counts for this file in place
 * of what is passed for all. signed: what signedNotice said. So no side changes what was checked by publishing something else
 * later (section 8.2). id: who reads, as the rules name them. rules: the exact text that the
 * site serves under the hash of the notice, or undefined. validUntil: until when that version counted, in milliseconds, as
 * the newest file says (rulesEnd), or undefined while it is the newest. field, provider: { keys, retired } that the reader
 * fetched from the addresses of that side, or null if it could not. twice: this reader saw before that the site signed two
 * notices of this case that say different things. Answers
 *   read       the sides whose file counts: "field", "provider"
 *   problems   why a file or a decision does not count, in words. Nothing of it does
 *   notice     { state, why, signed, claims }: the hold, judged with the rules as on the day when it was made. follows: nobody
 *              can say that the site signed it, and the rest of it is as the rules ask
 *   pieces     [{ kind, id, s256, class, why, by, named }]. outside: those that may be used outside this connection
 *   decisions  [{ by, outcome, reason, at, until, jws }], and opposed: true if two of them contradict each other
 *   mayUphold  true if what stands behind the hold can carry it. Without that it can only be lifted. Whether the person had
 *              their time to answer is for whoever keeps the case (section 8.2)
 *   otherKey   the site publishes another key under the name of the one that signed the notice, and the provider says that it
 *              had checked it. So it is one that nobody can check
 *   until      when the reader deletes all of it, in seconds
 */
export function readCase(files, { id, rules, validUntil, field = null, provider = null, twice = false, now = Date.now() }) {
  const read = [], problems = [], s = Math.floor(now / 1000);
  for (const f of files) { const own = isObject(f) ? f : { file: f }, { r, no } = readFile(String(own.file).trim(), { rules, validUntil, field, provider, ...own, id, s }, read); if (r) read.push(r); else problems.push(no); }
  if (!read.length) return { read: [], problems, notice: null, pieces: [], outside: [], decisions: [], opposed: false, mayUphold: false, until: null, lines: ["No file could be used.", ...problems.map(p => `- ${p}`)] };

  const { notice, doc, all } = readHold(read, twice), claims = notice.claims, until = Math.min(...read.map(r => caseEnd(r.n)));
  const pieces = readPieces(read, all, claims), outside = pieces.filter(p => notice.signed && p.class === "third_party");
  // Nobody judges a case of their own, under another name either (section 7.1).
  const shared = !!doc?.arbiter && (doc.arbiter.id === claims.aud || sharesKey(doc.arbiter, read.flatMap(r => [...allKeys(r.parties.field), ...allKeys(r.parties.provider)])));
  const { decisions, problems: more } = readDecisions(read, all, { arbiter: shared ? undefined : doc?.arbiter, now }); problems.push(...more);
  const opposed = new Set(decisions.map(d => d.outcome)).size > 1, said = read.find(r => r.by === "provider")?.c.checked;
  // Each call that a site counts is signed by the provider. If it does not show them, the count is only an accusation.
  const count = enough(pieces, claims.facts, said), carries = count.have >= count.need;
  const mayUphold = notice.state === "shown" && said?.state !== "against_the_rules" && carries;
  return { read: read.map(r => r.by), problems, caseId: claims.case_id, notice, pieces, outside, decisions, opposed, mayUphold, ...(read.some(r => r.otherKey) ? { otherKey: true } : {}), until, lines: report({ read, problems, notice, pieces, decisions, opposed, said, count, until, shared }) };
}
