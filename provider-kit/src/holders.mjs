// The holder of a mandate at the provider (proposal 0016, section 7): the three addresses that a machine or an agent speaks
// to, and the registration of its key before the owner signs. Without a good signature they say nothing and change nothing.
import { randomInt } from "node:crypto";
import { random, sha256 } from "./jose.mjs";
import { refuse } from "./sites.mjs";
import { holderSigned, isPublicJwk, readJws, isMedia } from "./signed.mjs";
import { parseIJson } from "./i-json.mjs";
import { SKEW } from "./mandate-rules.mjs";
import { ALPHABET } from "./recovery.mjs";
import { NOBODY } from "./mandates.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, CODE = 10 * MINUTE, DRAFT = 2 * 60 * MINUTE, FRESH = 300, ASK = 60, WRONG = 3, MAX_JWT = 4096, MAX_USE = 8 * 1024;
const no = (status, error, after) => ({ status, body: { error }, ...(after === undefined ? {} : { after }) });
const VOID = () => no(400, "invalid_registration"), UNKNOWN = () => no(401, "invalid_signature"), SLOW = () => no(429, "slow_down", 60);

export function createHolders({ store, now, issuer, connections, limit, limitVisitor, respond, onError, mandates, ownKeys }, { perMinute = 600 } = {}) {
  const seconds = () => Math.floor(now() / 1000);
  const options = d => ({ group: d.ownerId, expiresAt: d.until + DRAFT });
  async function amend(id, fn) {
    for (let n = 0; n < 10; n++) { const held = await store.get("holder-draft", id), next = held && fn(held.value); if (!next) return null; if (await store.replace("holder-draft", id, held.version, next, options(next))) return next; }
    throw new Error("the registration is changing too often");
  }
  // --- the owner begins, and reads the code to the device (7.1, 1) ----------------------------------------------------------
  /** kind: "machine" or "agent". name: the owner's own word for it, which the site never learns. Answers { id, code }, the code this once. */
  async function begin(ownerId, connection, { kind, name }) {
    if (!["machine", "agent"].includes(kind)) throw refuse(400, "Say whether it is a machine or an agent.");
    if (typeof name !== "string" || !name.trim() || [...name].length > 60) throw refuse(400, "Give it a name of at most 60 characters, so that you know it later.");
    if (!await limit(`holder-begin:${ownerId}`, 20, 60 * MINUTE)) throw refuse(429, "Too many at once. Try again in an hour.");
    const c = (await connections.get(connection))?.value, id = random(18), d = { ownerId, connection, grantId: c.grantId, kind, name: name.trim(), state: "waiting", until: now() + CODE, wrong: 0 };
    await store.create("holder-draft", id, d, options(d));
    for (;;) { const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""); if (await store.create("holder-code", sha256(code), { draft: id }, { expiresAt: d.until })) return { id, code }; }
  }
  const draft = async (ownerId, id) => { const d = (await store.get("holder-draft", id))?.value; return d?.ownerId === ownerId && (d.state === "checked" ? now() < d.until + DRAFT : now() < d.until) ? d : null; };

  /** The device sends its key, signed with it (7.1, 2 and 3). text: the JWT. */
  async function register(text, wrong = async () => VOID()) {
    const t = readJws(text, ["typ", "alg", "jwk"], ["aud", "iat", "jti", "code"]);
    // The code first. Wrong ones count against their own network, and nothing that anybody sends keeps out a code that waits.
    const code = t?.claims.code, id = sha256(typeof code === "string" ? code : ""), waits = (await store.get("holder-code", id))?.value, d = waits && (await store.get("holder-draft", waits.draft))?.value;
    if (!d || d.state !== "waiting" || now() >= d.until) return wrong();
    if (!await limit(`holder-code:${id}`, 20, CODE)) return SLOW(); // only somebody who has the code gets here
    if (t.header.typ !== "agent-holder-key+jwt" || !isPublicJwk(t.header.jwk) || !holderSigned(t.input, t.signature, t.header.jwk)) return VOID();
    const { aud, iat, jti } = t.claims;
    if (aud !== issuer || !Number.isInteger(iat) || Math.abs(iat - seconds()) > FRESH || typeof jti !== "string" || !jti) return VOID();
    const c = await connections.usable(d.connection, d.grantId); if (!c) return VOID();
    try { if (!await ownKeys.claim(c, t.header.jwk)) return VOID(); } catch (e) { if (!e.expected) onError(e, "holder"); return no(503, "temporarily_unavailable", 30); }
    if (!await store.take("holder-code", id)) return VOID(); // somebody else was first
    const holderId = `h_${random(18)}`, check = String(randomInt(1_000_000)).padStart(6, "0"), { kty, crv, x, y } = t.header.jwk;
    await store.create("holder", holderId, { draft: waits.draft, jwk: { kty, crv, x, y } }, { expiresAt: now() + CODE + DRAFT });
    if (!await amend(waits.draft, v => v.state === "waiting" ? { ...v, state: "check", holderId, jwk: { kty, crv, x, y }, check, until: now() + CODE } : undefined)) return VOID();
    return { status: 201, body: { holder_id: holderId, check } };
  }
  /** The owner types the digits that the device shows (7.1, 4). Answers "right", "wrong" or "void". */
  async function check(ownerId, id, digits) {
    let said = "void";
    await amend(id, d => {
      if (d.ownerId !== ownerId || d.state !== "check" || now() >= d.until) { said = d.ownerId === ownerId && d.state === "checked" ? "right" : "void"; return undefined; }
      if (String(digits ?? "").replace(/\s/g, "") === d.check) { said = "right"; return { ...d, state: "checked", check: undefined, until: now() }; }
      said = d.wrong + 1 >= WRONG ? "void" : "wrong"; return { ...d, wrong: d.wrong + 1, ...(said === "void" ? { state: "void", check: undefined } : {}) };
    });
    return said;
  }
  /** The mandate exists: from now on the holder asks about it. Only once for each registration. */
  const use = async id => store.take("holder-draft", id);
  const bind = async (d, s256, exp) => { const held = await store.get("holder", d.holderId), next = { jwk: d.jwk, s256 }, o = { expiresAt: exp * 1000 + 30 * 24 * 60 * MINUTE }; if (held ? !await store.replace("holder", d.holderId, held.version, next, o) : !await store.create("holder", d.holderId, next, o)) throw new Error("the holder is changing"); };

  // --- how does it stand (7.2) ----------------------------------------------------------------------------------------------
  async function status(text, stranger = async no => no) {
    const t = readJws(text, ["typ", "alg"], ["iss", "aud", "iat", "exp", "jti"]), at = seconds(), id = typeof t?.claims.iss === "string" ? t.claims.iss : "-";
    const h = (await store.get("holder", id))?.value, good = holderSigned(t?.input ?? Buffer.alloc(0), t?.signature ?? Buffer.alloc(64, 1), h?.jwk ?? NOBODY);
    if (!t || !h || !good || t.header.typ !== "agent-holder-status+jwt" || t.claims.aud !== issuer) return stranger(UNKNOWN());
    const { iat, exp, jti } = t.claims;
    if (!Number.isInteger(iat) || !Number.isInteger(exp) || iat > at + SKEW || exp <= at || exp <= iat || exp - iat > ASK || typeof jti !== "string" || !jti || jti.length > 200) return stranger(UNKNOWN());
    if (!await limit(`holder:${id}`, 30)) return SLOW();
    if (!await store.create("holder-jti", sha256(`${id}\n${jti}`), {}, { expiresAt: (exp + 1) * 1000 })) return stranger(UNKNOWN());
    if (!h.s256) { const d = (await store.get("holder-draft", h.draft))?.value; return d && ["check", "checked"].includes(d.state) && now() < d.until + (d.state === "checked" ? DRAFT : 0) ? { status: 200, body: { state: "pending" } } : UNKNOWN(); }
    const r = await mandates.current(h.s256); if (!r) return UNKNOWN(); if (r.state === "pending") return { status: 200, body: { state: "pending" } };
    const m = mandates.statementOf(r);
    return { status: 200, body: { state: r.state, mandate: h.s256, aud: m.aud, actions: m.actions.map(a => ({ tool: a.tool.name, arguments: a.arguments })), limits: m.limits, iat: m.iat, exp: m.exp, last_seq: r.lastSeq } };
  }

  // --- over the network -----------------------------------------------------------------------------------------------------
  const answer = ({ status, body, after }) => respond.json(body, status, after === undefined ? {} : { "retry-after": String(after) });
  /**
   * A question or a use that no holder signed counts against its network. That changes the answer, and never what becomes of a good one:
   * strangers would otherwise keep out the devices, those of one network or all. perMinute: from how many a minute the operator hears.
   */
  async function stranger(ip, no) {
    if (await store.count("holders", MINUTE) === perMinute + 1) onError(new Error(`more than ${perMinute} requests in a minute that no holder signed`), "holder");
    return await limitVisitor("holder", ip, 120) ? no : SLOW();
  }
  /** The addresses below agent_mandate_endpoint. what: "holders", "status" or "uses". */
  async function route(request, what, ip) {
    if (request.method !== "POST") return respond.json({ error: "invalid_request" }, 405, { allow: "POST" });
    const bad = what === "holders" ? VOID() : what === "status" ? UNKNOWN() : no(400, "invalid_request"), type = what === "uses" ? "application/json" : "application/jwt";
    const wrong = what === "holders" ? async v => v : v => stranger(ip, v);
    try {
      if (!isMedia(request.headers.get("content-type"), type)) return answer(await wrong(bad));
      let text; try { text = await respond.body(request, what === "uses" ? MAX_USE : MAX_JWT); } catch (e) { if (e.expected) return answer(await wrong(bad)); throw e; }
      if (what === "holders") return answer(await register(text.trim(), async () => await limitVisitor("holder-wrong", ip, 100, CODE) ? VOID() : SLOW())); if (what === "status") return answer(await status(text.trim(), wrong));
      let input; try { input = parseIJson(text, 4); } catch { return answer(await wrong(bad)); }
      return answer(await mandates.use(input, wrong));
    } catch (e) { onError(e, "holder"); return answer(no(503, "temporarily_unavailable", 30)); }
  }
  return { begin, draft, register, check, use, bind, status, route };
}
