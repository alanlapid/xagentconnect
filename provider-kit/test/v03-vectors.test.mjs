// Every vector of drafts/v0.3 against the code of this kit, not against the reader that came with them. A provider decides
// some of it and the site the rest: what only a site can know (its own records) is listed here by name, and nothing else is left out.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as signBytes } from "node:crypto";
import { thumbprint } from "../src/jose.mjs";
import { same } from "../src/schema.mjs";
import { bytesOf, challengeFor, encode, exact, holderSigned, passkeySigned, readJws, SIGNED, useInput } from "../src/signed.mjs";
import { changedAt, covers, mandateOf, mandateProblem, resumeOf, room, SKEW, USE_MEMBER, useOf, validNow } from "../src/mandate-rules.mjs";
import { APPROVAL_MEMBER, approvalProblem, delegatedOf, delegationOf, delegationProblem } from "../src/delegation-rules.mjs";
import { softwareKey } from "../src/holder.mjs";
import { allows } from "../src/versions.mjs";
import { read, s256 } from "../../conformance/test/v03-reader.mjs";
import { passkey } from "./person.mjs";

const load = name => JSON.parse(read(`drafts/v0.3/vectors/${name}-cases.json`)), mandates = load("mandate"), delegations = load("delegation");
const atOf = ({ provider, site, connection }, more = []) => ({ issuer: provider.issuer, clientId: site.client_id, sub: connection.sub, ref: connection.connection, key: connection.approval_key, others: [...provider.keys, ...site.keys].map(thumbprint).concat(more) });

test("the form of each mandate and delegation", () => {
  let n = 0; for (const [set, kind, of] of [[mandates, "mandate", mandateOf], [delegations, "delegation", delegationOf]]) for (const c of set.cases.filter(c => c.kind === kind)) { n++; assert.equal(!!of(Buffer.from(c.input.statement)), c.expected.accepted, `${kind} ${c.id}: ${c.name}`); }
  assert.ok(n > 50);
});

/** What a site refuses from its own records alone. This provider does not make such an event, and learns it from the 400. */
const ofSite = s => s.ended || s.refuses_all || !s.room || s.others >= 3;
test("what may be made on a connection", () => {
  let refusedHere = 0;
  for (const [set, noun, problem] of [[mandates, "mandate", mandateProblem], [delegations, "delegation", delegationProblem]]) for (const c of set.cases.filter(c => c.kind === "created")) {
    const { event, state, now, connection_version: version, served_tools: tools = set.given.site.tools, exit_tools: exits = set.given.site.exit_tools } = c.input, member = event[noun], o = bytesOf(member.statement) && JSON.parse(bytesOf(member.statement));
    const here = allows({ version }, `${noun === "mandate" ? "mandates" : "delegates"}`) && event.connection === set.given.connection.connection && exact(member, ["statement", "authenticatorData", "clientDataJSON", "signature"]) && !problem(member, atOf(set.given, state.other_keys), now) && (noun === "mandate" ? !changedAt(o, { tools, complete: true, exits }) : o.actions.every(a => tools.some(t => same(t, a.tool))));
    if (!here) refusedHere++; const known = state.known && !state.ended; // told before: the same bytes again
    assert.equal(here && (known || !ofSite(state)) ? "202" : "400", c.expected.answer, `${noun} ${c.id}: ${c.name}`);
  }
  assert.ok(refusedHere > 10);
});

/** A lifetime out of bounds is part of the form here, and one of the dates in the table for sites (check 9). Is it only that? */
const onlyDates = (of, raw) => { try { const o = JSON.parse(raw); return !of(raw) && encode(o).equals(raw) && !!of(encode({ ...o, exp: o.iat + 1 })); } catch { return false; } };
/** Checks that need the records of the site: its version of 1 to 3, whether it can sign, whether it knows the object. */
const SITE_ONLY = new Set([1, 2, 3, 10, 11, 12]);
test("calls under a mandate: each part that the provider checks before it sends one", () => {
  const seen = new Set();
  for (const c of mandates.cases.filter(c => c.kind === "call")) {
    const { call: { approval_id: id, params }, state, now, connection_version: version, served_tools: tools = mandates.given.site.tools, exit_tools: exits = mandates.given.site.exit_tools } = c.input, name = `${c.id}: ${c.name}`, member = params._meta[USE_MEMBER], at = atOf(mandates.given);
    if (SITE_ONLY.has(c.expected.check)) { seen.add(c.expected.check); if (c.expected.check === 1) assert.ok(!allows({ version }, "mandates")); continue; }
    const text = bytesOf(member?.mandate?.statement), raw = bytesOf(member?.use?.statement), signature = bytesOf(member?.use?.signature), m = text && mandateOf(text), u = raw && useOf(raw), part = v => { const b = bytesOf(v); return !!b; };
    const shape = exact(member, ["type", "mandate", "use"]) && member.type === "mandate-1" && exact(member.mandate, ["statement", "authenticatorData", "clientDataJSON", "signature"]) && exact(member.use, ["statement", "signature"]) && Object.values(member.mandate).every(part) && params._meta["com.xagentconnect/receipt-request"] === "execution-1" && signature?.length === 64;
    // The dates of a mandate at a site have the skew of 0001 at the end of a use; here nothing leaves after it. So check 9 is asked with that skew.
    const step = shape && m && onlyDates(useOf, raw) ? 9 : !shape || !m || !u ? 4 : !passkeySigned("mandate", member.mandate, text, at.key) ? 5 : m.iss !== at.issuer || m.aud !== at.clientId || m.sub !== at.sub || m.connection !== at.ref ? 6 : !holderSigned(useInput(raw), signature, m.holder.cnf.jwk) ? 7 : u.mandate !== s256(text) || u.aud !== at.clientId || u.use_id !== id || u.tool !== params.name || !same(u.arguments, params.arguments) ? 8 :
      !(validNow(u, m, now) || (validNow(u, m, now - SKEW) && u.exp + SKEW >= now)) || m.iat > now + SKEW ? 9 : changedAt(m, { tools, complete: true, exits }) ? 13 : !covers(m, u) ? 14 : u.seq <= state.last_seq || room(state.units, u.iat, m.limits) ? 16 : null;
    assert.equal(step, c.expected.check, name); seen.add(step);
    if (step === 16) assert.equal(state.units.length >= m.limits.total ? "ended" : u.seq <= state.last_seq ? "needs_person" : "limit", c.expected.answer, name);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16].sort((a, b) => a - b));
});

test("calls that a delegate approved", () => {
  const seen = new Set();
  for (const c of delegations.cases.filter(c => c.kind === "call")) {
    const { call: { approval_id: id, act, params }, now, connection_version: version, served_tools: tools = delegations.given.site.tools } = c.input, name = `${c.id}: ${c.name}`, member = params._meta[APPROVAL_MEMBER], at = atOf(delegations.given);
    if (SITE_ONLY.has(c.expected.check)) { seen.add(c.expected.check); if (c.expected.check === 1) assert.ok(!allows({ version }, "delegates")); continue; }
    const four = ["statement", "authenticatorData", "clientDataJSON", "signature"], text = bytesOf(member?.delegation?.statement), raw = bytesOf(member?.approval?.statement), d = text && delegationOf(text), a = raw && delegatedOf(raw), whole = x => exact(x, four) && Object.values(x).every(v => bytesOf(v));
    const shape = exact(member, ["type", "delegation", "approval"]) && member.type === "delegation-1" && whole(member.delegation) && whole(member.approval) && params._meta["com.xagentconnect/receipt-request"] === "execution-1"; let step = null;
    if (shape && d && onlyDates(delegatedOf, raw)) step = 9; else if (!shape || !d || !a) step = 4; else {
      const made = delegationProblem(member.delegation, at, Math.min(now, d.exp - 1)), said = approvalProblem(member.approval, d, s256(text), { approvalId: id, name: params.name, args: params.arguments }, now), skewed = said === "time" ? approvalProblem(member.approval, d, s256(text), { approvalId: id, name: params.name, args: params.arguments }, now - SKEW) : said;
      step = made === "signature" ? 5 : made === "connection" || said === "connection" ? 6 : made === "time" ? 9 : said === "signature" ? 7 : said === "call" || !same(act, { sub: d.delegate.id }) ? 8 : said === "time" && (skewed === "time" || a.iat > now + SKEW) ? 9 : skewed === "not_covered" || !tools.some(t => same(t, a.tool)) ? 13 : null;
    }
    assert.equal(step, c.expected.check, name); seen.add(step);
  }
  for (const n of [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13]) assert.ok(seen.has(n), String(n));
});

test("each signed object passes where it is expected, and nowhere else [4]", async () => {
  const person = passkey(), delegate = passkey(), holder = softwareKey(), RP = "agents.test", ORIGIN = "https://agents.test", jwkOf = p => { const { kty, crv, x, y } = p.publicKey.export({ format: "jwk" }); return { kty, crv, x, y }; };
  const raw = encode({ any: "bytes" }), sign = (p, challenge) => JSON.parse(p.get({ challenge, rpId: RP }, ORIGIN)), keyed = p => ({ rp_id: RP, origin: ORIGIN, jwk: jwkOf(p) }), kinds = Object.keys(SIGNED); assert.equal(new Set(Object.values(SIGNED).flatMap(v => [v.type, v.prefix])).size, kinds.length * 2);
  for (const made of kinds) for (const wanted of kinds) for (const [i, p] of [person, delegate].entries()) for (const [j, k] of [person, delegate].entries()) assert.equal(passkeySigned(wanted, sign(p, challengeFor(made, raw)), raw, keyed(k)), made === wanted && i === j, `${made} as ${wanted}`);
  assert.equal(passkeySigned("mandate", sign(person, createHash("sha256").update(raw).digest("base64url")), raw, keyed(person)), false); // no prefix at all
  const good = await holder.sign(useInput(raw)); assert.ok(holderSigned(useInput(raw), good, holder.jwk)); for (const kind of kinds.filter(k => k !== "use")) assert.ok(!holderSigned(useInput(raw), await holder.sign(Buffer.concat([Buffer.from(`${SIGNED[kind].prefix}\0`), raw])), holder.jwk));
  assert.ok(!holderSigned(useInput(raw), good, jwkOf(person))); const pair = generateKeyPairSync("ec", { namedCurve: "P-256" }); assert.ok(!holderSigned(useInput(raw), signBytes("sha256", useInput(raw), pair.privateKey), pair.publicKey.export({ format: "jwk" }))); // DER
  // A text of one kind is not one of another, whatever its members.
  const use = { type: SIGNED.use.type, mandate: s256("m"), aud: "https://a.test", use_id: "u".repeat(22), seq: 1, tool: "t", arguments: {}, iat: 1, exp: 2 }; assert.ok(useOf(encode(use))); for (const k of kinds.filter(k => k !== "use")) assert.equal(useOf(encode({ ...use, type: SIGNED[k].type })), null);
  assert.throws(() => challengeFor("anything", raw)); assert.equal(readJws("a.b.c", ["alg"], []), null); assert.equal(resumeOf("m", ["b", "a", "b"], 1, "n").signals.join(), "a,b");
});

test("which module works on a connection of which version", () => {
  const NAME = { "0002": "standing", "0005": "starts", "0007": "playbook", "0009": "bell", "0014": "delegates", "0016": "mandates" }; let n = 0; // the others relax no rule, and this kit does not ask for them
  for (const { id, name, input: { module, version }, expected } of load("version").cases) if (NAME[module]) { n++; assert.equal(allows({ version: version ?? undefined }, NAME[module]), expected.works, `${id}: ${name}`); } else assert.equal(expected.works, true, id);
  assert.ok(n >= 14);
});
