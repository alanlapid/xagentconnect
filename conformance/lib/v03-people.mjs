// People (proposal 0015, a draft for 0.3): one person writes to another, and permission comes first. What a stranger can
// read, and what a second provider sees. That second provider is the checker: the kit of the provider under test reads its
// documents and its keys at the website of --connect, as it would read those of anybody. No person has an account there.
import { retryAfter, schema } from "./context.mjs";
import { validate } from "./validate.mjs";
import { decodeJwt, randomName, randomToken, sha256, signingKeys, signJwt, verifyEs256 } from "./jwt.mjs";
import { canonical, isObject, newKey } from "./signed.mjs";

const S = "0015", IN = "../drafts/v0.3/schemas/", MOST = 64 * 1024, DAY = 86_400, seconds = () => Math.floor(Date.now() / 1000);
export const PEOPLE = "urn:agent-handle:ext:people:1", INBOX = "/people/inbox", CARD = "/people/agent-card.json", HOST_FILE = "/.well-known/agent-client/people.json";
export const hasPeople = m => m.agent_people_card_url !== undefined;
const list = v => Array.isArray(v) ? v : [], jsonType = v => /^application\/json *(;|$)/i.test(v ?? "");

/**
 * An address of the same form that nobody has. A provider can look up `bo.homes.example` and `bo@homes.example` in two ways, so
 * what it says about one form proves nothing about the other. The name of a person's own domain has no others beside it.
 */
export function nobodyLike(handle, issuer) {
  const at = handle.lastIndexOf("@"), home = new URL(issuer).hostname; if (at >= 0) return `${randomName()}@${handle.slice(at + 1)}`;
  const rest = handle.slice(handle.indexOf(".") + 1); return rest.includes(".") && (home === rest || home.endsWith(`.${rest}`)) || home === rest ? `${randomName()}.${rest}` : `${randomName()}@${handle}`;
}
/** 0015, 12: 503 and 429 say "later", not "no". The same bytes go again after the wait; if it stays so, nothing was seen and nothing failed. */
async function patient(c, send) {
  for (let n = 0; ; n++) {
    const r = await c.patiently(send); if (r.status !== 503) return r;
    if (n === 3) throw Object.assign(new Error("the people inbox answered 503 four times to one request: it cannot tell now (0015, 12). Run the check again later"), { code: "rate_limited" });
    await new Promise(done => setTimeout(done, Math.min(15_000, Math.max(250, retryAfter(r.headers.get("retry-after")) ?? 1000 * 2 ** n))));
  }
}

/** The proof of an inbox (0015, 4), decoded: what is wrong with it. keys: those of jwks_uri. */
function proofFaults(jws, { issuer, inbox, keys }) {
  let t; try { t = decodeJwt(jws); } catch { return ["it is not a JWT"]; } const { header, claims } = t, now = seconds();
  const bad = validate(schema(`${IN}people-inbox`), { header, claims }).slice(0, 4), need = (ok, why) => { if (!ok) bad.push(why); };
  need(claims.iss === issuer, `iss ${claims.iss}`); need(claims.inbox === inbox, `inbox ${claims.inbox}`);
  need(claims.exp > claims.iat && claims.exp - claims.iat <= DAY, "it lives more than 24 hours"); need(claims.iat <= now + 30 && claims.exp >= now - 30, "it is not of now");
  need(signingKeys(keys).some(k => k.kid === header.kid && verifyEs256(jws, k)), "no key of jwks_uri verifies it"); return bad;
}

/** What a provider with people publishes, and what its inbox says to somebody without a token. Answers the inbox, or nothing. */
export async function checkPeople(c, m, { issuer, host, handle, keys }) {
  if (!hasPeople(m)) return;
  const at = m.agent_people_card_url, ours = v => { try { const u = new URL(v); return u.href === v && u.origin === new URL(issuer).origin && !/[?#]/.test(v) && !u.username && !u.password; } catch { return false; } };
  const wrong = validate(schema(`${IN}people-provider-members`), m).slice(0, 4);
  if (!c.ok(S, "agent_people_card_url is an address of the issuer's origin, without query, fragment or credentials", !wrong.length && ours(at), wrong.join("; ") || String(at))) return;
  if (host) {
    const r = await c.document(S, "people.json of the host of the address", `https://${host}${HOST_FILE}`);
    if (r) { const bad = validate(schema(`${IN}people-host`), r.json).slice(0, 4); c.ok(S, "people.json is JSON of at most 4 KB, and names this issuer", !bad.length && r.json.issuer === issuer && jsonType(r.headers.get("content-type")) && Buffer.byteLength(r.text) <= 4096, bad.join("; ") || `issuer ${r.json.issuer}, ${r.headers.get("content-type")}, ${Buffer.byteLength(r.text)} bytes`); }
  }
  const card = await c.document(S, "the card of the people inbox", at); if (!card) return;
  const bad = validate(schema(`${IN}people-card`), card.json).slice(0, 4); if (card.json.tenant !== undefined) bad.push("tenant at the top"); if (!jsonType(card.headers.get("content-type"))) bad.push("it is not served as application/json");
  if (!c.ok(S, "the card of the people inbox has the required members, and no tenant", !bad.length, bad.join("; "))) return;
  const inbox = card.json.supportedInterfaces.find(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0").url;
  if (!c.ok(S, "the people inbox is an address of the issuer's origin, without query, fragment or credentials", ours(inbox), inbox)) return;
  const faults = proofFaults(card.json.capabilities.extensions.find(x => x?.uri === PEOPLE).params.inbox_proof, { issuer, inbox, keys });
  c.ok(S, "the proof of the people inbox is signed by this provider, for this address, for at most 24 hours", !faults.length, faults.join("; "));
  // None of these has a token of anybody, so nothing of them can reach a person.
  const post = (body, headers = {}) => patient(c, () => c.request(inbox, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "a2a-version": "1.0", "a2a-extensions": PEOPLE, ...headers }, body }));
  const body = bodyOf({ kind: "end", from: `nobody@${randomName(8)}.invalid`, to: handle ? nobodyLike(handle, issuer) : `${randomName()}@${host ?? new URL(issuer).hostname}` }).text;
  for (const [what, headers] of [["without a token", {}], ["with a token that is none", { authorization: `Bearer ${randomToken()}` }]]) try {
    const r = await post(body, headers); c.ok(S, `the people inbox answers 401 to a request ${what}`, r.status === 401 && /^Bearer\b/i.test(r.headers.get("www-authenticate") ?? ""), `status ${r.status}, WWW-Authenticate ${r.headers.get("www-authenticate")}`);
  } catch (e) { c.broke(S, `the people inbox answers 401 to a request ${what}`, e); }
  for (const [name, status, send] of [["a body over 64 KB is answered with 413", 413, () => post(" ".repeat(MOST + 1))], ["another content type is answered with 415", 415, () => post(body, { "content-type": "text/plain" })]])
    try { const r = await send(); c.ok(S, name, r.status === status, `status ${r.status}`); } catch (e) { c.broke(S, name, e); }
  return inbox;
}

/** A request of 6.2, as its text. parts and message change what a case needs; a value of undefined leaves a member out. */
export function bodyOf({ kind, from, to, text, id = randomToken(18), contact = randomToken(18), parts, ...more }) {
  const value = { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: id, contextId: contact, role: "ROLE_USER", parts: parts ?? [kind === "message" ? { text } : { data: {} }], extensions: [PEOPLE], metadata: { [PEOPLE]: { kind, from, to, ...more } } } } };
  return { text: JSON.stringify(value), value, id, contact };
}

/**
 * The checker as a second provider. site: its issuer; signer: { privateJwk, kid }, whose public half is in its JWKS.
 * issuer, handle, inbox: of the provider under test. signerOf(jws, kid): the key of the provider under test, read again if it is new.
 */
export function peopleProvider({ c, site, signer, issuer, handle, inbox, signerOf }) {
  const host = new URL(site).host, mine = site + INBOX, me = `check-${randomName(8)}@${host}`, nobody = () => nobodyLike(handle, issuer), came = [], jtis = new Set(), took = new Map(); let strangers = 0;
  const sign = (typ, claims, { header = {}, key = signer.privateJwk } = {}) => signJwt({ typ, alg: "ES256", kid: signer.kid, ...header }, claims, key);
  const token = (body, claims = {}, how) => { const t = seconds(); return sign("agent-people+jwt", { iss: site, aud: issuer, iat: t, exp: t + 60, jti: randomToken(18), htm: "POST", htu: inbox, body_sha256: sha256(body), ...claims }, how); };
  /** A token is good once, so each attempt after a 429 has a new one. */
  const once = (body, { claims, how, headers, fixed } = {}) => c.request(inbox, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "a2a-version": "1.0", "a2a-extensions": PEOPLE, authorization: `Bearer ${fixed ?? token(body, claims, how)}`, ...headers }, body }), send = (...a) => patient(c, () => once(...a));
  const received = (r, b) => { const x = r.json?.result?.message; return r.status === 200 && r.json?.id === 1 && isObject(x) && !validate(schema(`${IN}people-answer`), r.json).length && x.contextId === b.contact && x.parts[0].data.received === b.id; };
  const reasonOf = r => list(r.json?.error?.data).find(d => d?.domain === PEOPLE)?.reason, told = r => `status ${r.status}, code ${r.json?.error?.code}, reason ${reasonOf(r)}`;
  /** What two answers have to share: all but the two identifiers that differ for each request (6.3, step 6). */
  const alike = (r, b) => { const v = structuredClone(r.json); if (isObject(v?.result?.message)) { v.result.message.messageId = "-"; v.result.message.contextId = "-"; } return canonical({ status: r.status, headers: [...r.headers.keys()].filter(k => !["date", "connection", "keep-alive"].includes(k)).sort(), body: JSON.parse(JSON.stringify(v ?? r.text).replaceAll(b.id, "-")) }); };

  /** The documents of this provider, and its inbox. True if the request was one of these. */
  async function serve(req, res, path, raw) {
    const json = (v, status = 200, headers = {}) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers }).end(v === null ? undefined : JSON.stringify(v)); return true; }, t = seconds();
    if (path === "/.well-known/openid-configuration") return json({ issuer: site, jwks_uri: `${site}/agent/jwks.json`, agent_people_card_url: site + CARD });
    if (path === HOST_FILE) return json({ issuer: site });
    if (path === CARD) return json({ name: "People inbox of the conformance check", description: "Takes contact requests and messages for the address of this check", version: "1", supportedInterfaces: [{ url: mine, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
      capabilities: { streaming: false, pushNotifications: false, extensions: [{ uri: PEOPLE, required: true, params: { inbox_proof: sign("agent-people-inbox+jwt", { iss: site, inbox: mine, iat: t, exp: t + 3600 }) } }] },
      securitySchemes: { provider: { httpAuthSecurityScheme: { scheme: "Bearer", bearerFormat: "JWT" } } }, securityRequirements: [{ schemes: { provider: { list: [] } } }], defaultInputModes: ["text/plain", "application/json"], defaultOutputModes: ["application/json"], skills: [{ id: "people", name: "Write to a person", description: "Delivers to nobody", tags: ["people"] }] });
    if (path !== INBOX || req.method !== "POST") return false;
    const jws = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]; let x; try { x = decodeJwt(jws); } catch { /* below */ }
    // This address is public. What the provider did not sign says nothing about the provider: refused, counted, and no more.
    if (!x || !await signerOf(jws, x.header.kid)) { strangers++; return json(null, 401, { "www-authenticate": 'Bearer error="invalid_token"' }); }
    const { header, claims: q } = x, bad = validate(schema(`${IN}people-token`), { header, claims: q }).slice(0, 4), need = (ok, why) => { if (!ok) bad.push(why); };
    need(q.iss === issuer, "iss"); need(q.aud === site, "aud"); need(q.htu === mine, "htu"); need(q.body_sha256 === sha256(raw), "body_sha256"); need(q.exp > q.iat && q.exp - q.iat <= 60 && q.iat <= t + 30 && q.exp >= t - 30, "iat or exp"); need(!jtis.has(q.jti), "a jti that was used"); jtis.add(q.jti);
    need(jsonType(req.headers["content-type"]), "Content-Type"); need(req.headers["a2a-version"] === "1.0", "A2A-Version"); need((req.headers["a2a-extensions"] ?? "").split(",").some(v => v.trim() === PEOPLE), "A2A-Extensions");
    let v; try { v = JSON.parse(raw); } catch { /* the schema says it */ } bad.push(...validate(schema(`${IN}people-request`), v).slice(0, 4));
    const message = isObject(v?.params?.message) ? v.params.message : {}, m = isObject(message.metadata?.[PEOPLE]) ? message.metadata[PEOPLE] : {}, before = took.get(message.messageId);
    need(before === undefined || before === sha256(raw), "a messageId that was used for another body");
    if (before === undefined) came.push({ bad, kind: m.kind, contact: message.contextId, id: message.messageId, m, text: list(message.parts)[0]?.text }); else if (bad.length) came.find(x => x.id === message.messageId).bad.push(...bad);
    took.set(message.messageId, before ?? sha256(raw));
    if (bad.length) return json(null, 401, { "www-authenticate": 'Bearer error="invalid_token"' });
    return json({ jsonrpc: "2.0", id: v.id, result: { message: { messageId: randomToken(18), contextId: message.contextId, role: "ROLE_AGENT", parts: [{ data: { received: message.messageId } }], extensions: [PEOPLE] } } });
  }

  /**
   * What the inbox does with requests of a provider that it can read and does not know. Nobody is disturbed: what goes to the
   * real address is an `end` in a contact that does not exist, and everything else goes to addresses that nobody has.
   */
  async function rules(give) {
    const real = bodyOf({ kind: "end", from: me, to: handle }), first = await c.patiently(() => once(real.text));
    if (first.status === 503) give("the provider answered 503: it could not read the documents of this check, or does not want to now");
    if (first.status === 403) give("the provider answered 403: it refuses the provider of this check as a whole");
    if (!c.ok(S, "a good request is answered with received", received(first, real), told(first))) return false;
    const none = bodyOf({ kind: "end", from: me, to: nobody() }), second = await send(none.text);
    c.ok(S, "the answer is the same if the address does not exist", received(second, none) && alike(first, real) === alike(second, none), `${told(second)}: ${alike(first, real)} and ${alike(second, none)}`);
    for (const [kind, more] of [["knock", { reason: "work" }], ["message", { text: "Conformance check.", ai_generated: false }], ["accept", {}], ["report", { category: "other" }]]) { const b = bodyOf({ kind, from: me, to: nobody(), ...more }), r = await send(b.text); c.ok(S, `a good request of the kind ${kind} for nobody is answered with received`, received(r, b), told(r)); }

    const again = await send(none.text); c.ok(S, "the same bytes again get the same answer", canonical(again.json ?? null) === canonical(second.json ?? null), told(again));
    const other = bodyOf({ kind: "end", from: me, to: nobody(), id: none.id, contact: none.contact }), reused = await send(other.text); c.ok(S, "a messageId that comes with other bytes is refused with MESSAGE_ID_REUSED", reused.json?.error?.code === -32602 && reasonOf(reused) === "MESSAGE_ID_REUSED", told(reused));

    const t = seconds(), b = bodyOf({ kind: "end", from: me, to: nobody() }).text, used = token(b); await send(b, { fixed: used });
    for (const [what, how] of [["used before", { fixed: used }], ["signed by another key", { how: { key: { ...newKey(), kid: signer.kid } } }], ["of another type", { how: { header: { typ: "JWT" } } }], ["with crit", { how: { header: { crit: ["x"], x: 1 } } }], ["for another provider", { claims: { aud: site } }], ["for another address", { claims: { htu: `${inbox}/` } }], ["for another method", { claims: { htm: "GET" } }],
      ["for another body", { claims: { body_sha256: sha256("x") } }], ["that lives more than 60 seconds", { claims: { exp: t + 600 } }], ["that expired", { claims: { iat: t - 300, exp: t - 240 } }], ["issued in the future", { claims: { iat: t + 300, exp: t + 360 } }], ["without jti", { claims: { jti: undefined } }]]) {
      const r = await send(b, how); c.ok(S, `a token ${what} is answered with 401`, r.status === 401, told(r));
    }

    const say = (code, reason) => r => r.status === 200 && !validate(schema(`${IN}people-answer`), r.json).length && r.json?.error?.code === code && (!reason || reasonOf(r) === reason), malformed = r => say(-32602)(r) && !["SENDER_NOT_YOURS", "MESSAGE_ID_REUSED"].includes(reasonOf(r)), // section 12: another reason, or none, means the same
       to = nobody(), good = () => bodyOf({ kind: "end", from: me, to });
    const call = method => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { id: randomToken(18) } }), message = more => bodyOf({ kind: "message", from: me, to, text: "Conformance check.", ai_generated: false, ...more }).text;
    for (const [name, right, text, headers] of [["another A2A version is answered with -32009", say(-32009), good().text, { "a2a-version": "0.3" }], ["a request without the extension is answered with -32008", say(-32008), good().text, { "a2a-extensions": "urn:example:other" }],
      ["a body that is no JSON is answered with -32700", say(-32700), "{"], ["JSON that is no request is answered with -32600", say(-32600), '{"jsonrpc":"2.0"}'], ["GetTask is answered with -32001", say(-32001), call("GetTask")], ["push notifications are answered with -32003", say(-32003), call("CreateTaskPushNotificationConfig")],
      ["another method of A2A is answered with -32004", say(-32004), call("SendStreamingMessage")], ["a method that does not exist is answered with -32601", say(-32601), call("NoSuchMethod")],
      ["a knock that carries words is refused with MALFORMED", malformed, bodyOf({ kind: "knock", from: me, to, reason: "work", parts: [{ text: "Conformance check." }] }).text], ["a knock with a reason that is not on the list is refused with MALFORMED", malformed, bodyOf({ kind: "knock", from: me, to, reason: "conformance check" }).text],
      ["a message that does not say if a model wrote it is refused with MALFORMED", malformed, message({ ai_generated: undefined })], ["a message of 4,001 characters is refused with MALFORMED", malformed, message({ text: "x".repeat(4001) })], ["a message with two Parts is refused with MALFORMED", malformed, message({ parts: [{ text: "One." }, { text: "Two." }] })],
      ["a request that names a member twice is refused with MALFORMED", malformed, good().text.replace('"kind":"end"', '"kind":"knock","kind":"end"')], ["a sender in the domain of another provider is refused with SENDER_NOT_YOURS", say(-32602, "SENDER_NOT_YOURS"), bodyOf({ kind: "end", from: nobody(), to }).text]]) {
      const r = await send(text, { headers }); c.ok(S, name, right(r), told(r));
    }
    return true;
  }

  /** A contact with a person who takes part: asked for, accepted, a message each way, ended. until: as in live.mjs. */
  async function contact(until) {
    const contact = randomToken(18), of = kind => came.find(x => x.kind === kind && x.contact === contact), word = `check ${randomName(6)}`, early = bodyOf({ kind: "message", from: me, to: handle, contact, text: "This came before the contact. You should never see it.", ai_generated: false }), dropped = await send(early.text);
    c.ok(S, "a message without a contact gets the same received", received(dropped, early), told(dropped));
    const knock = bodyOf({ kind: "knock", from: me, to: handle, contact, reason: "work" }), asked = await send(knock.text); if (!c.ok(S, "a contact request is answered with received", received(asked, knock), told(asked))) return;
    try {
      await until(() => of("accept"), { title: "Accept a contact request", text: "At your provider, somebody with the address below asks to write to you, for work. That is this check. Look at the request, and accept it. You should see no message from them yet.", copy: me });
      const yes = of("accept"); c.ok(S, "the first thing that goes out is the accept, in the contact of the request and between the same two addresses", came[0] === yes && yes.m.from === handle && yes.m.to === me, `it began with ${came[0].kind}, from ${yes.m.from} to ${yes.m.to}`);
      const text = `This is the check. Please answer with: ${word}`, hello = bodyOf({ kind: "message", from: me, to: handle, contact, text, ai_generated: false }), taken = await send(hello.text); c.ok(S, "a message in the contact is answered with received", received(taken, hello), told(taken));
      await until(() => of("message"), { title: "Answer a message", text: "Open the contact that you accepted. It has one message, which asks for the words below. Write exactly them as your answer, and send it.", copy: word });
      const back = of("message"); c.ok(S, "the message that goes out is between the same two addresses", back.m.from === handle && back.m.to === me, `from ${back.m.from} to ${back.m.to}`);
      // Another text can be of a person who typed something else, or of a provider that changed the approved one: the run cannot tell.
      if (!c.ok(S, "the message that goes out is the text that the page asked for", back.text === word, "another text came. If you typed exactly the words of the page, your provider changed what you approved (7.3)", "WARN")) c.lacks("people");
      c.ok(S, "in_reply_to names a message of this contact, if it is there", back.m.in_reply_to === undefined || back.m.in_reply_to === hello.id, String(back.m.in_reply_to));
      await until(() => of("end"), { title: "End the contact", text: "At your provider, end the contact with the address below.", copy: me });
      c.ok(S, "ending the contact goes out as an end, between the same two addresses", of("end").m.from === handle && of("end").m.to === me, "an address differs");
      const late = bodyOf({ kind: "message", from: me, to: handle, contact, text: "This came after the end. You should never see it.", ai_generated: false }), last = await send(late.text); c.ok(S, "a message after the end gets the same received", received(last, late) && alike(last, late) === alike(taken, hello), told(last));
    } finally {
      // The run stopped half way: the person is not left with a request or a contact of somebody who will never write again.
      if (!of("end")) await once(bodyOf({ kind: "end", from: me, to: handle, contact }).text).catch(() => {});
    }
  }
  /** Of all that came: only the last check of the part can say it. */
  const settled = () => { c.ok(S, "every request that goes out is signed, new and in form", came.every(x => !x.bad.length), [...new Set(came.flatMap(x => x.bad))].join("; ")); const kinds = came.map(x => x.kind); c.ok(S, "nothing goes out before the accept or after the end", kinds[0] === "accept" && kinds.indexOf("end") === kinds.length - 1, kinds.join(" "));
    if (!c.ok(S, "one accept, one message and one end go out", kinds.join(" ") === "accept message end", `${kinds.join(" ")}. If you did not send the others, your provider sent what nobody approved (7.3)`, "WARN")) c.lacks("people"); };
  return { serve, rules, contact, settled, came, strangers: () => strangers };
}
