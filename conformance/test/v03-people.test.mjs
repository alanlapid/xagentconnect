// What xac-check sees of people (0015) at a provider. The provider here is a small one, built on the reader of the vectors:
// it passes, and with one fault at a time it fails for that fault, and for nothing else that the fault does not touch.
// The same against the provider kit, over a whole connection, is in provider-kit/test/conformance.test.mjs.
// Run: node --test conformance/test/v03-people.test.mjs
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { context } from "../lib/context.mjs";
import { randomToken, sha256, signJwt, verifyEs256 } from "../lib/jwt.mjs";
import { newKey, point } from "../lib/signed.mjs";
import { bodyOf, checkPeople, INBOX, nobodyLike, PEOPLE, peopleProvider } from "../lib/v03-people.mjs";
import { readers } from "./people-reader.mjs";

const HOST = "homes.test", ISSUER = `https://${HOST}`, HANDLE = `bo@${HOST}`, SITE = "https://check.test", seconds = () => Math.floor(Date.now() / 1000);
/** fault, each in place of what a right provider does: card(v), host(), proof: claims, inbox(asked, usual), out(kind), early, after. */
async function against(fault = {}) {
  const who = fault.handle ?? HANDLE, whose = who.slice(who.lastIndexOf("@") + 1); let latest; // the last request that came for Bo
  const key = newKey(), kid = "p1", mine = newKey(), used = [], seen = [], inbox = `${ISSUER}/people/inbox`, t = seconds(), keys = [{ ...point(key), kid }];
  const proof = signJwt({ typ: "agent-people-inbox+jwt", alg: "ES256", kid }, { iss: ISSUER, inbox, iat: t, exp: t + 3600, ...fault.proof }, key);
  const card = { name: "People", description: "People", version: "1", supportedInterfaces: [{ url: inbox, protocolBinding: "JSONRPC", protocolVersion: "1.0" }], capabilities: { extensions: [{ uri: PEOPLE, required: true, params: { inbox_proof: proof } }] },
    securitySchemes: { provider: { httpAuthSecurityScheme: { scheme: "Bearer", bearerFormat: "JWT" } } }, securityRequirements: [{ schemes: { provider: { list: [] } } }], defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"], skills: [{ id: "people", name: "People", description: "People", tags: ["people"] }] };
  /** 0015, 6.3, by the reader; what it needs to remember is kept here. */
  function usual({ headers, body }) {
    const r = readers.request({ provider: { issuer: ISSUER, inbox }, senders: { [SITE]: [{ ...point(mine), kid: "c1" }] }, hosts: { "check.test": SITE, [HOST]: ISSUER, [whose]: ISSUER } }, { headers, body, now: seconds(), used_jti: used, used_messages: seen, refused_issuers: [] });
    let q; try { q = JSON.parse(body); } catch { /* no id */ } const id = q?.id ?? null;
    if (r.status !== 401 && headers.authorization) try { used.push({ iss: SITE, jti: JSON.parse(Buffer.from(headers.authorization.split(".")[1], "base64url")).jti }); } catch { /* no token */ }
    if (r.status !== 200) return { status: r.status, headers: r.status === 401 ? { "www-authenticate": 'Bearer error="invalid_token"' } : {} };
    if (r.code) return { status: 200, json: { jsonrpc: "2.0", id, error: { code: r.code, message: "No.", ...(r.reason ? { data: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: r.reason, domain: PEOPLE }] } : {}) } } };
    const m = q.params.message; let row = seen.find(x => x.message_id === m.messageId); if (!row) seen.push(row = { iss: SITE, message_id: m.messageId, body_sha256: sha256(body), answer: randomToken(18) });
    return { status: 200, json: { jsonrpc: "2.0", id, result: { message: { messageId: row.answer, contextId: m.contextId, role: "ROLE_AGENT", parts: [{ data: { received: m.messageId } }], extensions: [PEOPLE] } } } };
  }
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const x of req) chunks.push(x); const body = Buffer.concat(chunks).toString(), json = v => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.url === "/.well-known/agent-client/people.json") return json(fault.host?.() ?? { issuer: ISSUER });
    if (req.url === "/people/agent-card.json") return json(fault.card?.(card) ?? card);
    const asked = { headers: req.headers, body, m: (() => { try { return JSON.parse(body).params.message; } catch { return undefined; } })() }, from = asked.m?.metadata?.[PEOPLE]; if (from?.to === who) latest = { contact: asked.m.contextId, from: from.from };
    const a = fault.inbox?.(asked, usual) ?? usual(asked); res.writeHead(a.status, { ...(a.json ? { "content-type": "application/json" } : {}), ...a.headers }).end(a.json && JSON.stringify(a.json));
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const c = context({ map: Object.fromEntries([ISSUER, `https://${whose}`].map(x => [x, `http://127.0.0.1:${server.address().port}`])) }), failed = () => c.results.filter(x => x.status !== "PASS").map(x => x.id.replace("0015/", ""));
  try {
    const at = await checkPeople(c, { issuer: ISSUER, jwks_uri: `${ISSUER}/jwks.json`, agent_people_card_url: `${ISSUER}/people/agent-card.json` }, { issuer: ISSUER, host: whose, handle: who, keys }); if (!at) return { c, failed: failed() };
    const checker = peopleProvider({ c, site: SITE, signer: { privateJwk: mine, kid: "c1" }, issuer: ISSUER, handle: who, inbox: at, signerOf: async (jws, k) => keys.find(x => x.kid === k && verifyEs256(jws, x)) });
    let stopped; await checker.rules(why => { stopped = why; throw new Error(why); }).catch(e => { if (!stopped) throw e; }); if (stopped) return { c, failed: failed(), stopped };
    /** One request of Bo's to the checker, as a right provider makes it but for what `out` changes. */
    const send = async (kind, more, again) => { const change = fault.out?.(kind) ?? {}, b = again ?? bodyOf({ kind, from: who, ...more, ...change.body }).text, s = seconds();
      const raw = Buffer.from(b), jws = signJwt({ typ: "agent-people+jwt", alg: "ES256", kid }, { iss: ISSUER, aud: SITE, iat: s, exp: s + 60, jti: randomToken(18), htm: "POST", htu: SITE + INBOX, body_sha256: sha256(b), ...change.claims }, change.key ?? key); let status;
      await checker.serve({ method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", "a2a-extensions": PEOPLE, authorization: `Bearer ${jws}`, ...change.headers } }, { writeHead(x) { status = x; return { end() {} }; } }, INBOX, raw); return { status, b }; };
    await checker.contact(async (ok, view) => {
      const { contact, from: to } = latest;
      if (view.title === "Accept a contact request") { if (fault.early) await send("message", { to, contact, text: "Hello", ai_generated: true }); await send("accept", { to, contact }); }
      else if (view.title === "Answer a message") await send("message", { to, contact, text: view.copy, ai_generated: false }); else await send("end", { to, contact });
      assert.ok(ok(), `nothing came for ${view.title}`);
    });
    if (fault.after) await send("message", { to: latest.from, contact: latest.contact, text: "One more", ai_generated: true }); checker.settled(); return { c, failed: failed(), send, checker };
  } finally { server.closeAllConnections(); server.close(); }
}
test("a provider that follows 0015 passes, and every check ran", { timeout: 60_000 }, async () => {
  const { c, failed } = await against(); assert.deepEqual(failed, [], JSON.stringify(c.results.filter(x => x.status !== "PASS"))); assert.ok(c.results.length > 50, String(c.results.length));
});

const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90), has = (x, text) => assert.ok(x.failed.includes(slug(text)), `${text}\n${x.failed.join("\n")}`), only = (x, ...texts) => assert.deepEqual([...x.failed].sort(), texts.map(slug).sort());

test("what it publishes: another issuer, a tenant, an inbox elsewhere, a proof that is old, long, or of somebody else", { timeout: 60_000 }, async () => {
  only(await against({ host: () => ({ issuer: "https://other.test" }) }), "people.json is JSON of at most 4 KB, and names this issuer");
  only(await against({ card: v => ({ ...v, tenant: "bo" }) }), "the card of the people inbox has the required members, and no tenant");
  only(await against({ card: v => ({ ...v, supportedInterfaces: [{ ...v.supportedInterfaces[0], url: "https://other.test/people/inbox" }] }) }), "the people inbox is an address of the issuer's origin, without query, fragment or credentials");
  const t = seconds(); for (const proof of [{ exp: t + 40 * 86400 }, { iat: t - 7200, exp: t - 3600 }, { inbox: `${ISSUER}/other` }, { iss: "https://other.test" }]) only(await against({ proof }), "the proof of the people inbox is signed by this provider, for this address, for at most 24 hours");
});

test("an answer that says if the address exists", { timeout: 60_000 }, async () => {
  const SAME = "the answer is the same if the address does not exist";
  // By a word in the answer, by a header, and by an error.
  only(await against({ inbox: (q, usual) => { const r = usual(q); if (r.json?.result && q.m.metadata[PEOPLE].to === HANDLE) r.json.result.message.metadata = { delivered: true }; return r; } }), SAME);
  only(await against({ inbox: (q, usual) => { const r = usual(q); return q.m?.metadata?.[PEOPLE]?.to === HANDLE ? { ...r, headers: { ...r.headers, "x-person": "1" } } : r; } }), SAME);
  has(await against({ inbox: (q, usual) => { const r = usual(q); return r.json?.result && q.m.metadata[PEOPLE].to !== HANDLE ? { status: 200, json: { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "No such person" } } } : r; } }), SAME);
  // And by what it says before and after a contact.
  only(await against({ inbox: (q, usual) => { const r = usual(q); if (r.json?.result && /after the end/.test(q.m.parts[0].text)) r.json.result.message.metadata = { ended: true }; return r; } }), "a message after the end gets the same received");
});

test("an inbox that takes what it has to refuse: one check fails for each rule that is left out", { timeout: 120_000 }, async () => {
  const claims = q => { try { return JSON.parse(Buffer.from(q.headers.authorization.split(".")[1], "base64url")); } catch { return {}; } }, header = q => { try { return JSON.parse(Buffer.from(q.headers.authorization.slice(7).split(".")[0], "base64url")); } catch { return {}; } };
  const good = q => ({ status: 200, json: { jsonrpc: "2.0", id: 1, result: { message: { messageId: randomToken(18), contextId: q.m.contextId, role: "ROLE_AGENT", parts: [{ data: { received: q.m.messageId } }], extensions: [PEOPLE] } } } });
  const jtis = new Set(), t = () => seconds();
  // Each takes, in place of a 401, a token with this one thing wrong, and nothing else.
  for (const [name, wrong] of [["used before", q => { const { jti } = claims(q), was = jtis.has(jti); jtis.add(jti); return was && jti !== undefined; }], ["of another type", q => header(q).typ === "JWT"], ["with crit", q => header(q).crit !== undefined], ["for another provider", q => claims(q).aud === SITE], ["for another address", q => claims(q).htu?.endsWith("/inbox/")],
    ["for another method", q => claims(q).htm === "GET"], ["for another body", q => claims(q).body_sha256 === sha256("x")], ["that lives more than 60 seconds", q => claims(q).exp - claims(q).iat > 60], ["that expired", q => claims(q).exp < t() - 30], ["issued in the future", q => claims(q).iat > t() + 30], ["without jti", q => claims(q).iss && claims(q).jti === undefined]])
    only(await against({ inbox: (q, usual) => { const r = usual(q); return wrong(q) && r.status === 401 ? good(q) : r; } }), `a token ${name} is answered with 401`);
  // One that reads the token and does not look at the signature.
  only(await against({ inbox: (q, usual) => { const r = usual(q), c = claims(q); return r.status === 401 && header(q).typ === "agent-people+jwt" && !header(q).crit && c.aud === ISSUER && c.htm === "POST" && c.htu === `${ISSUER}/people/inbox` && c.body_sha256 === sha256(q.body) && c.exp - c.iat <= 60 && Math.abs(c.iat - t()) < 30 && c.jti && !jtis.has(c.jti) ? (jtis.add(c.jti), good(q)) : (jtis.add(c.jti), r); } }), "a token signed by another key is answered with 401");
  // One that takes everything: every rule is seen.
  const all = await against({ inbox: q => q.m ? good(q) : { status: 200, json: { jsonrpc: "2.0", id: 1, result: {} } } }); assert.equal(all.failed.filter(x => /^a-token-/.test(x)).length, 12);
  for (const x of ["the people inbox answers 401 to a request without a token", "the people inbox answers 401 to a request with a token that is none", "a body over 64 KB is answered with 413", "another content type is answered with 415", "the same bytes again get the same answer", "a messageId that comes with other bytes is refused with MESSAGE_ID_REUSED", "another A2A version is answered with -32009", "a request without the extension is answered with -32008", "a body that is no JSON is answered with -32700",
    "JSON that is no request is answered with -32600", "GetTask is answered with -32001", "push notifications are answered with -32003", "another method of A2A is answered with -32004", "a method that does not exist is answered with -32601", "a knock that carries words is refused with MALFORMED", "a knock with a reason that is not on the list is refused with MALFORMED", "a message that does not say if a model wrote it is refused with MALFORMED",
    "a message of 4,001 characters is refused with MALFORMED", "a message with two Parts is refused with MALFORMED", "a request that names a member twice is refused with MALFORMED", "a sender in the domain of another provider is refused with SENDER_NOT_YOURS"]) has(all, x);
});

test("what goes out: before the accept, after the end, other words, other addresses, a bad token", { timeout: 60_000 }, async () => {
  const FIRST = "the first thing that goes out is the accept, in the contact of the request and between the same two addresses", AROUND = "nothing goes out before the accept or after the end", ONE = "one accept, one message and one end go out", FORM = "every request that goes out is signed, new and in form", WORDS = "the message that goes out is the text that the page asked for", WHO = "the message that goes out is between the same two addresses";
  const early = await against({ early: true }); has(early, FIRST); has(early, AROUND); only(await against({ after: true }), AROUND, ONE);
  const changed = await against({ out: kind => kind === "message" ? { body: { text: "Something better" } } : {} }); only(changed, WORDS); assert.deepEqual(changed.c.missing, ["people"]); // as with a reply: no pass, and no FAIL
  only(await against({ out: kind => kind === "message" ? { body: { from: `ana@${HOST}` } } : {} }), WHO);
  only(await against({ out: kind => kind === "message" ? { body: { in_reply_to: randomToken(18) } } : {} }), "in_reply_to names a message of this contact, if it is there");
  for (const out of [{ claims: { exp: seconds() + 3600 } }, { claims: { aud: "https://other.test" } }, { claims: { body_sha256: sha256("x") } }, { headers: { "a2a-extensions": "" } }, { body: { ai_generated: undefined } }]) only(await against({ out: kind => kind === "message" ? out : {} }), FORM);
});

test("what it did not sign is refused, and says nothing about it; the same bytes again are taken once", { timeout: 60_000 }, async () => {
  const { failed, send, checker } = await against(); assert.deepEqual(failed, []); const n = checker.came.length, first = await send("end", { to: checker.came[0].m.to }); assert.equal(first.status, 200); assert.equal((await send("end", {}, first.b)).status, 200); assert.equal(checker.came.length, n + 1);
  await assert.rejects(against({ out: () => ({ key: newKey() }) }), /nothing came for Accept a contact request/);
});

test("a provider that cannot read the checker, or refuses it as a whole, is not said to be wrong", { timeout: 60_000 }, async () => {
  for (const [status, why] of [[503, /answered 503/], [403, /answered 403/]]) { const x = await against({ inbox: (q, usual) => q.headers.authorization?.includes(".") ? { status } : usual(q) }); assert.deepEqual(x.failed, []); assert.match(x.stopped, why); }
});

test("the address that nobody has is of the same form as the real one, so an inbox that knows only one form is seen", { timeout: 60_000 }, async () => {
  for (const [handle, issuer, form] of [["bo.homes.test", ISSUER, /^[a-z]+\.homes\.test$/], ["bo.homes.test", "https://id.homes.test", /^[a-z]+\.homes\.test$/], ["bo@homes.test", ISSUER, /^[a-z]+@homes\.test$/], ["bo.example", ISSUER, /^[a-z]+@bo\.example$/], ["bo.co.uk", ISSUER, /^[a-z]+@bo\.co\.uk$/]]) assert.match(nobodyLike(handle, issuer), form);
  const asked = new Set(), handle = "bo.homes.test", leaky = await against({ handle, inbox: (q, usual) => { const to = q.m?.metadata?.[PEOPLE]?.to, r = usual(q); if (to) asked.add(to); return r.json?.result && to && !to.includes("@") && to !== handle ? { ...r, headers: { ...r.headers, "x-person": "none" } } : r; } });
  assert.ok(asked.size > 5 && [...asked].every(to => /^[a-z]+\.homes\.test$/.test(to)), [...asked].join(" ")); only(leaky, "the answer is the same if the address does not exist"); only(await against({ handle }));
});
test("-32602 without a reason, or with another one, is as good as MALFORMED (12); with the reason of something else it is not", { timeout: 60_000 }, async () => {
  const as = reason => ({ inbox: (q, usual) => { const r = usual(q), d = r.json?.error?.data; if (d?.[0]?.reason === "MALFORMED") { if (reason) d[0].reason = reason; else delete r.json.error.data; } return r; } });
  only(await against(as())); only(await against(as("BAD_SHAPE"))); assert.ok((await against(as("SENDER_NOT_YOURS"))).failed.length >= 6);
});
test("a 503 half way is waited out, and one that stays leaves the part undone and is no fault", { timeout: 60_000 }, async () => {
  let n = 0; const later = { status: 503, headers: { "retry-after": "0" } }; only(await against({ inbox: (q, usual) => ++n === 9 || n === 20 ? later : usual(q) }));
  n = 0; await assert.rejects(against({ inbox: (q, usual) => ++n > 9 ? later : usual(q) }), e => e.code === "rate_limited" && /answered 503 four times/.test(e.message));
});
test("a run that stops half way ends what it asked for", { timeout: 60_000 }, async () => {
  const kinds = []; await assert.rejects(against({ inbox: (q, usual) => { const m = q.m?.metadata?.[PEOPLE]; if (m?.to === HANDLE) kinds.push(m.kind); return usual(q); }, out: () => ({ key: newKey() }) }), /nothing came for Accept/); assert.deepEqual(kinds, ["end", "message", "knock", "end"]);
});
