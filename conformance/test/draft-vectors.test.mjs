// The vectors and schemas of the drafts for v0.2 that no kit implements yet: proposals 0010, 0011 and 0012, and 0004,
// section 6.1. The small readers here follow the text of each proposal. They exist to check the vectors, not to be used.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { validate } from "../lib/validate.mjs";
import { decodeJwt, signingKeys, verifiedBy } from "../../provider-kit/src/jose.mjs";
import { parseStrict } from "../../provider-kit/src/schema.mjs";
import { argumentsOf, catalogueProblems } from "../../provider-kit/src/catalogue.mjs";

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"), vectors = n => JSON.parse(read(`drafts/v0.2/vectors/${n}.json`));
const schemas = Object.fromEntries(readdirSync(new URL("../../drafts/v0.2/schemas/", import.meta.url)).map(f => [f.replace(".schema.json", ""), JSON.parse(read(`drafts/v0.2/schemas/${f}`))]));
const fits = (name, v) => validate(schemas[name], v).length === 0, sha = v => createHash("sha256").update(v).digest("base64url");
const parts = jws => { const { header, claims } = decodeJwt(jws); return { header, claims }; };
const signedBy = (jws, keys) => { const { header } = decodeJwt(jws); return verifiedBy(jws, signingKeys(keys).filter(k => k.kid === header.kid)); };

/** RFC 8785: the members in the order of their UTF-16 code units, and numbers and texts as ECMAScript writes them. */
const canonical = v => Array.isArray(v) ? `[${v.map(canonical)}]` : v !== null && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`)}}` : JSON.stringify(v);
/** RFC 7493, as far as a JSON text can break it. */
function iJson(text) {
  const v = parseStrict(text), ok = x => typeof x === "string" ? x.isWellFormed() : typeof x === "number" ? Number.isFinite(x) && (!Number.isInteger(x) || Number.isSafeInteger(x)) : x === null || typeof x !== "object" || Object.entries(x).every(([k, y]) => k.isWellFormed() && ok(y));
  if (!ok(v)) throw new Error("not I-JSON"); return v;
}

test("0011: each case of the proof of a message, and the example of the text", () => {
  const v = vectors("message-proof-cases");
  const failed = c => {
    let m; try { m = iJson(c.message); } catch { return "i-json"; }
    let p; try { p = parts(c.proof); } catch { return "type"; }
    const { header: h, claims: x } = p;
    if (h.typ !== "agent-message+jwt" || h.alg !== "ES256" || h.crit !== undefined) return "type";
    if (["iss", "aud", "sub"].some(k => x[k] !== v.connection[k])) return "party";
    if (x.message_id !== m.messageId) return "message_id";
    const content = canonical({ parts: m.parts, ...(m.metadata?.agent_move !== undefined ? { agent_move: m.metadata.agent_move } : {}) });
    if (c.canonical !== undefined) assert.equal(content, c.canonical, c.name);
    if (x.content_sha256 !== sha(content)) return "content";
    if (x.iat < c.received_at - 300 || x.iat > c.received_at + 30) return "time";
    return signedBy(c.proof, v.site_keys) ? null : "signature";
  };
  for (const c of v.cases) { const why = failed(c); assert.deepEqual([why === null, why ?? undefined], [c.expected.holds, c.expected.failed_check], `${c.id}: ${c.name}`); if (c.expected.holds) assert.ok(fits("message-proof", parts(c.proof)), c.name); }
  assert.ok(new Set(v.cases.map(c => c.expected.failed_check)).size === 8, "every check is seen to fail"); assert.ok(v.cases.some(c => /retired/.test(c.name)) && fits("retired-keys", v.retired_keys));
  assert.equal(sha(v.content.canonical), v.content.sha256);
  // The example in the text is the first case.
  const text = read("proposals/0011-signed-site-messages.md"), blocks = [...text.matchAll(/```json\n(.*?)```/gs)].map(m => JSON.parse(m[1]));
  assert.equal(blocks.find(b => b.content_sha256).content_sha256, v.content.sha256); assert.equal(sha(canonical(blocks.find(b => b.parts))), v.content.sha256);
});

/** What is wrong with a rules file, or null (0010, 4). */
function rulesProblem(text, clientId) {
  let r; try { r = parseStrict(text); } catch { return "json"; }
  if (!fits("field-rules", r)) return "shape";
  if (r.client_id !== clientId) return "client_id";
  const origin = new URL(clientId).origin; if ([r.exit_url, r.appeal_url, ...(r.earlier ?? []).map(e => e.url)].some(u => u !== undefined && new URL(u).origin !== origin)) return "origin";
  if (new Set(r.rules.map(x => x.id)).size !== r.rules.length) return "ids";
  if (r.rules.some(x => x.tools.some(t => r.exit_tools.includes(t)))) return "exit";
  return r.rules.some(x => x.then === "hold") && !r.appeal_url ? "appeal" : null;
}
test("0010: the rules file, good and bad", () => {
  const v = vectors("hold-cases"); assert.equal(rulesProblem(v.rules_file, v.connection.iss), null); assert.equal(sha(v.rules_file), v.rules_s256);
  for (const b of v.bad_rules_files) assert.notEqual(rulesProblem(b.file, v.connection.iss), null, b.name);
});

test("0010: each notice is shown, or breaks the field's own rules, or gives no valid reason", () => {
  const v = vectors("hold-cases"), rules = JSON.parse(v.rules_file);
  const judge = c => {
    const NONE = "no_valid_reason", AGAINST = "against_the_rules"; let p; try { p = parts(c.notice); } catch { return NONE; }
    const { header: h, claims: x } = p, delegated = h.typ === "agent-hold-delegated+jwt";
    if (h.crit !== undefined || !fits("hold-notice", p) || x.iss !== v.connection.iss || x.aud !== v.connection.aud || (x.sub !== undefined && x.sub !== v.connection.sub) || x.until <= c.now) return NONE;
    const signer = delegated && rules.signers.find(s => s.id === x.signer); if (delegated && !signer) return NONE;
    if (!signedBy(c.notice, delegated ? signer.jwks.keys : v.site_keys)) return NONE;
    if (x.rule.s256 !== v.rules_s256 || x.rule.rules_version !== rules.rules_version) return AGAINST;
    const rule = rules.rules.find(r => r.id === x.rule.id); if (!rule || rule.then !== "hold" || rule.kind !== x.facts.kind || Date.parse(rules.valid_from) > x.facts.from * 1000) return AGAINST;
    if (delegated && (!signer.may.includes(rule.id) || x.iat * 1000 > Date.parse(signer.until))) return AGAINST;
    if (x.scope === "tools" ? rule.per === "provider" || x.tools.some(t => !rule.tools.includes(t) || rules.exit_tools.includes(t)) : rule.per !== "provider") return AGAINST;
    if (rule.kind === "conduct" && x.decided_by !== "person") return AGAINST;
    const most = x.scope === "new_connections" ? 14 * 24 : x.decided_by === "person" && x.confirmed ? rule.max_hold_hours : 24;
    return x.until - x.iat > most * 3600 ? AGAINST : "shown";
  };
  for (const c of v.cases) assert.equal(judge(c), c.expected, `${c.id}: ${c.name}`);
  assert.equal(new Set(v.cases.map(c => c.expected)).size, 3);
});
test("0010: a decision counts only from who may decide, with their own key", () => {
  const v = vectors("hold-cases"), rules = JSON.parse(v.rules_file);
  for (const c of v.decisions.cases) {
    const p = parts(c.decision), x = p.claims, keys = x.iss === v.connection.iss ? v.site_keys : x.iss === rules.arbiter.id ? rules.arbiter.jwks.keys : [];
    assert.equal(fits("hold-decision", p) && x.case_id === v.decisions.of_case && x.aud === v.connection.aud && x.sub === v.connection.sub && signedBy(c.decision, keys), c.expected.holds, c.name);
  }
});
test("0010: what a piece of a case is worth, and which files and decisions count, worked out from the text alone", () => {
  const v = vectors("case-cases"), SITE = v.site.client_id, P = v.provider.issuer; assert.equal(sha(v.rules_file), v.rules_s256); assert.ok(fits("retired-keys", { issuer: P, retired_keys: v.provider.retired_keys }));
  const names = (o, list) => Object.keys(o).every(k => list.includes(k)), claims = jws => parts(jws).claims, endOf = n => Math.min(n.until, n.iat + 14 * 86400) + 30 * 86400;
  /** 8.2: "yes"; "no", under the kid of a published key; or "unknown". anew: what a side signs again with its old date. */
  const checked = (jws, side, iat, anew = false) => { const { kid } = parts(jws).header, old = side.retired_keys.filter(r => r.key.kid === kid), made = old.find(r => signedBy(jws, [r.key])); if (signedBy(jws, side.keys)) return "yes"; if (made) return iat <= made.until && (anew || iat >= made.from) ? "yes" : "unknown"; return old.length || side.keys.some(k => k.kid === kid) ? "no" : "unknown"; };
  const CALL = ["iss", "aud", "sub", "iat", "exp", "jti", "htm", "htu", "body_sha256", "approval_id", "authority_checked_at"], PROOF = ["iss", "aud", "sub", "iat", "message_id", "content_sha256"]; // section 8.1
  const NAMED = /^[A-Za-z0-9_.:+/=~-]{1,200}$/, inForm = (c, message) => message ? NAMED.test(c.message_id) && Number.isSafeInteger(c.iat) : NAMED.test(c.jti) && [c.iat, c.exp, c.authority_checked_at ?? 1].every(Number.isSafeInteger); // no words where only references and times go
  const closedInside = x => fits("hold-notice", parts(x.notice)) && x.decisions.every(d => names(claims(d), ["iss", "aud", "sub", "iat", "jti", "case_id", "outcome", "reason", "decided_by", "until"]) && NAMED.test(claims(d).jti)) && x.pieces.every(p => p.jws === undefined || (names(claims(p.jws), p.kind === "message" ? PROOF : CALL) && inForm(claims(p.jws), p.kind === "message"))) && new Set(x.pieces.map(p => `${p.kind} ${p.id}`)).size === x.pieces.length;
  const worth = (p, by, n) => {
    if (p.jws === undefined) return "one_party"; const { header: h, claims: x } = parts(p.jws);
    const message = p.kind === "message", [signer, from, to] = message ? ["site", SITE, P] : ["provider", P, SITE];
    if (h.typ !== (message ? "agent-message+jwt" : "agent-call+jwt") || (message ? x.message_id : x.approval_id) !== p.id || (message ? x.content_sha256 : x.body_sha256) !== p.s256 || x.iss !== from || x.aud !== to || x.sub !== n.sub) return null;
    const s = checked(p.jws, v[signer], x.iat); if (s !== "yes") return s === "no" ? null : "indication";
    return x.iat < n.facts.from - 120 || x.iat > n.facts.to + 120 ? "late" : by === signer ? "one_party" : "signed";
  };
  const both = (a, b) => a === null || b === null ? a ?? b : [a, b].includes("signed") ? "signed" : [a, b].includes("late") ? "late" : "listed";
  for (const c of v.cases) {
    const text = c.rules_file ?? v.rules_file, rules = JSON.parse(text), stop = c.rules_valid_until ?? Infinity; assert.equal(rulesProblem(text, SITE), null);
    /** Sections 5 and 5.1, as far as these cases go. */
    const follows = (n, late = false) => { const r = rules.rules.find(x => x.id === n.rule.id), f = n.facts; return sha(text) === n.rule.s256 && r?.kind === f.kind && n.tools.every(t => r.tools.includes(t)) && (r.kind !== "conduct" || n.decided_by === "person") && (r.limit === undefined || (f.limit === r.limit && f.count > r.limit)) && f.window_seconds === r.window_seconds && (r.window_seconds === undefined || f.to - f.from <= r.window_seconds) && f.to <= n.iat && f.from * 1000 >= Date.parse(rules.valid_from) && (f.to <= stop || late) && n.until - n.iat <= Math.min(24, r.max_hold_hours) * 3600; };
    const read = []; for (const jws of c.files) {
      const p = parts(jws), x = p.claims; if (!fits("case-file", p) || x.aud !== v.arbiter || !closedInside(x)) continue;
      const n = claims(x.notice), side = x.iss === SITE ? v.site : x.iss === P ? v.provider : null; let says = checked(x.notice, v.site, n.iat, true);
      // 8.2: another key under the same kid. And what nobody can check has to be as the rules ask, but for an end that the site gives them later.
      if (says === "no" && x.iss === P && ["shown", "against_the_rules"].includes(x.checked?.state)) says = "unknown"; if (says === "unknown" && !(follows(n, true) && rules.arbiter?.id === v.arbiter)) continue;
      if (side && !read.some(r => r.x.iss === x.iss) && n.case_id === x.case_id && n.iss === SITE && n.aud === P && x.exp === endOf(n) && x.exp > v.now && x.iat >= n.iat && x.iat <= v.now + 30 && checked(jws, side, x.iat) === "yes" && says !== "no") read.push({ x, n, sure: says === "yes" });
    }
    const sure = read.filter(r => r.sure), all = sure.length ? sure : read.slice(0, 1), n = all.map(r => r.n).sort((a, b) => a.until - b.until)[0], good = sure.length > 0 && all.every(r => follows(r.n) && canonical([r.n.iat, r.n.rule, r.n.facts]) === canonical([n.iat, n.rule, n.facts]));
    const found = new Map(); for (const { x } of read) for (const p of x.pieces) { const k = `${p.kind} ${p.id} ${p.s256}`, w = worth(p, x.iss === P ? "provider" : "site", n), had = found.get(k), iat = p.jws && claims(p.jws).iat;
      // The time comes from a signature that does not favour whoever made it: that of a call from either file, that of a message from the provider's.
      found.set(k, { p, w: had ? both(had.w, w) : w, iat: w === "signed" || (w === "one_party" && p.jws && p.kind === "call") ? iat : had?.iat }); }
    const pieces = [...found.values()], classes = pieces.map(({ w }) => ({ signed: "third_party", listed: "third_party", late: "indication" })[w] ?? w);
    // The calls that every notice names, and how many of them left within one stretch of the rule.
    const carry = pieces.filter(({ p, w }) => ["signed", "listed"].includes(w) && all.every(r => r.n.evidence.some(e => e.kind === p.kind && e.id === p.id && e.s256 === p.s256))), timed = carry.filter(x => x.w === "signed").map(x => x.iat), reach = n && n.facts.window_seconds + Math.min(30, n.facts.window_seconds / 4), near = (read.some(r => r.x.checked?.state === "shown") ? carry.length - timed.length : 0) + Math.max(0, ...timed.map(a => timed.filter(b => b >= a && b <= a + reach).length));
    // What is enough to uphold, by the kind of the rule. Where the provider cannot compare the times, only what has a signature that says when.
    const dated = carry.filter(x => x.iat !== undefined);
    const kind = n?.facts.kind, enough = n && (["rate", "repeat"].includes(kind) ? near >= Math.min(20, n.facts.count) : kind === "quantity" ? dated.filter(({ p }) => p.kind === "call").length >= Math.min(20, n.facts.count) : dated.length > 0);
    const points = [...v.site.keys, ...v.site.retired_keys.map(r => r.key), ...v.provider.keys, ...v.provider.retired_keys.map(r => r.key), ...(rules.signers ?? []).flatMap(s => s.jwks.keys)].map(k => Buffer.from(k.x, "base64url").toString("hex")), arbiter = rules.arbiter.jwks.keys.some(k => points.includes(Buffer.from(k.x, "base64url").toString("hex"))) ? undefined : rules.arbiter;
    const same = d => { const x = claims(d); return canonical([x.iss, x.jti, x.outcome, x.iat, x.reason]); }, holds = d => { const p = parts(d), x = p.claims; return fits("hold-decision", p) && x.aud === P && (x.iss === SITE ? checked(d, v.site, x.iat, true) === "yes" : x.iss === arbiter?.id && signedBy(d, arbiter.jwks.keys)) && all.some(({ n: m }) => { const end = x.until ?? endOf(m); return x.case_id === m.case_id && x.sub === m.sub && end >= m.until && end <= endOf(m); }); };
    const seen = new Set(), decisions = read.flatMap(r => r.x.decisions).filter(holds).filter(d => !seen.has(same(d)) && seen.add(same(d))).map(d => claims(d).outcome), against = read.some(r => r.x.checked?.state === "against_the_rules");
    assert.deepEqual({ files_read: read.length, classes, may_uphold: good && !against && enough, decisions, opposed: new Set(decisions).size > 1 }, c.expected, `${c.id}: ${c.name}`);
  }
  assert.deepEqual([...new Set(v.cases.flatMap(c => c.expected.classes))].sort(), ["indication", null, "one_party", "third_party"].sort(), "every class is seen");
});
test("0010: the examples of the text fit the schemas and each other", () => {
  const blocks = [...read("proposals/0010-field-rules-and-holds.md").matchAll(/```json\n(.*?)```/gs)].map(m => JSON.parse(m[1])), rules = blocks.find(b => b.rules), notice = blocks.find(b => b.scope), file = blocks.find(b => b.parties), decision = blocks.find(b => b.outcome);
  // Values that the text shortens with "..." are filled in; everything else is as it is printed.
  const full = v => JSON.parse(JSON.stringify(v).replace(/"([A-Za-z0-9]*)\.\.\."/g, (_, s) => `"${s.padEnd(43, "A")}"`)), header = typ => ({ typ, alg: "ES256", kid: "k" });
  assert.deepEqual(validate(schemas["field-rules"], full(rules)), []); assert.equal(rulesProblem(JSON.stringify(full(rules)), notice.iss), null);
  assert.deepEqual(validate(schemas["hold-notice"], { header: header("agent-hold+jwt"), claims: full(notice) }), []); assert.deepEqual(validate(schemas["hold-decision"], { header: header("agent-hold-decision+jwt"), claims: decision }), []);
  const rule = rules.rules.find(r => r.id === notice.rule.id); assert.equal(notice.rule.rules_version, rules.rules_version); assert.ok(Date.parse(rules.valid_from) <= notice.facts.from * 1000, "the rule was in force"); assert.ok(notice.until - notice.iat <= rule.max_hold_hours * 3600); assert.ok(notice.facts.from < notice.facts.to && notice.facts.to <= notice.iat);
  assert.equal(Date.parse(file.opened_at), notice.iat * 1000); assert.equal(Date.parse(file.hold.until), notice.until * 1000); assert.equal(file.case_id, notice.case_id); assert.deepEqual(file.facts, notice.facts); assert.equal(decision.case_id, notice.case_id); assert.ok(decision.iat > notice.iat && decision.iat < notice.until);
  // The file for the arbiter of the same case, and the end that it and the decision have in common.
  const given = blocks.find(b => b.pieces); assert.deepEqual(validate(schemas["case-file"], { header: header("agent-case-file+jwt"), claims: full(given) }), []); assert.deepEqual([given.iss, given.case_id, given.aud, given.exp, decision.until], [notice.iss, notice.case_id, rules.arbiter.id, notice.until + 30 * 86400, given.exp]); assert.ok(given.appealed_at < decision.iat && decision.iat < given.iat);
});

test("0012: what an answer to the door says", () => {
  const read = ({ host, answer: a }) => {
    if ([404, 410].includes(a.status) || (a.status >= 300 && a.status < 400) || /^text\/html\b/i.test(a.type)) return "none";
    if (a.status !== 200 || !/^application\/json\b/i.test(a.type) || Buffer.byteLength(a.body) > 5 * 1024) return "error";
    let d; try { d = parseStrict(a.body); } catch { return "error"; }
    if (!fits("door", d) || d.domain !== host) return "error";
    const u = new URL(d.client_id); return u.href === d.client_id && u.origin === `https://${host}` && u.pathname.startsWith("/.well-known/agent-client/") ? "door" : "error";
  };
  for (const c of vectors("door-cases").cases) assert.equal(read(c), c.expected, c.name);
  for (const m of read0012().matchAll(/```json\n(.*?)```/gs)) { const b = JSON.parse(m[1]); assert.deepEqual(validate(schemas.door, b.extensions ? { ...b.extensions["xagentconnect.com/door"][0], domain: "shop.example" } : b), []); }
});
const read0012 = () => read("proposals/0012-door-without-button.md");

test("0004, 6.1 and 0005, 6.1: the examples fit, and nothing private or without who answers does", () => {
  const of = p => [...read(p).matchAll(/```json\n(.*?)```/gs)].map(m => JSON.parse(m[1])), retired = of("proposals/0004-execution-receipts.md").find(b => b.retired_keys), request = of("proposals/0005-agent-started-proposals.md").find(b => b.responsible);
  retired.retired_keys[0].key.x = retired.retired_keys[0].key.y = "A".repeat(43); assert.deepEqual(validate(schemas["retired-keys"], retired), []);
  retired.retired_keys[0].key.d = "x"; assert.equal(fits("retired-keys", retired), false);
  const header = { typ: "agent-proposal-request+jwt", alg: "ES256", kid: "k" }; assert.deepEqual(validate(schemas["proposal-request"], { header, claims: request }), []);
  const { responsible, ...without } = request; assert.equal(fits("proposal-request", { header, claims: without }), false); assert.equal(fits("proposal-request", { header: { ...header, typ: "agent-call+jwt" }, claims: request }), false);
});

test("0005: who signs and who answers for a request, the closed values, and the states", () => {
  const v = vectors("start-cases"), { issuer, now, agents } = v.provider_knows;
  const holds = jws => { const p = parts(jws), x = p.claims, a = agents.find(a => a.iss === x.iss); return fits("proposal-request", p) && Object.keys(x).length === 7 && !!a && x.responsible === a.responsible && x.aud === issuer && x.exp - x.iat <= 60 && x.iat <= now + 30 && x.exp > now && signedBy(jws, [a.key]); };
  for (const c of v.requests) assert.equal(holds(c.request), c.expected.holds, c.name); assert.ok(v.requests.filter(c => c.expected.holds).length === 1 && v.requests.length > 10);
  assert.deepEqual(catalogueProblems([v.catalogue_entry]), []); for (const c of v.values) assert.deepEqual(argumentsOf(v.catalogue_entry, c.values), c.expected.arguments, c.name);
  // The states of the text are those of the vectors, and one that nobody could learn the end of is never a "no".
  const text = read("proposals/0005-agent-started-proposals.md"); for (const s of new Set(v.states.map(s => s.expected))) assert.ok(text.includes(`\`${s}\``), s); assert.ok(v.states.filter(s => s.approved).every(s => s.expected !== "not_approved"));
});

test("no vector has a private key, and every schema is one that the checker can read", () => {
  for (const f of readdirSync(new URL("../../drafts/v0.2/vectors/", import.meta.url)).filter(f => f.endsWith(".json"))) { const seen = JSON.stringify(vectors(f.slice(0, -5)), (k, v) => { assert.ok(!(k === "d" && typeof v === "string" && v.length > 1), f); return v; }); assert.ok(seen); }
  for (const [name, s] of Object.entries(schemas)) assert.doesNotThrow(() => validate(s, {}), name);
});
