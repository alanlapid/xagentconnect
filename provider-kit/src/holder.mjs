// The holder of a mandate (proposal 0016, section 7), for a device or for an agent that is not inside the provider. It has a
// key of its own, signs each use, and speaks to the provider only. Code decides that there is a use and checks its values. A
// model may propose one, and never gets the key or this object. No use may begin with a text of the site.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { random, sha256 } from "./jose.mjs";
import { parseIJson } from "./i-json.mjs";
import { exact, isPublicJwk, encode, SIGNED, useInput } from "./signed.mjs";
import { isConstraint, MAX_USE, USE_LIFE, within } from "./mandate-rules.mjs";

const SECOND = 1000, FINAL = ["answered", "answered_with_error", "not_run", "unknown"], b64 = v => Buffer.from(v).toString("base64url");
/** Answers after which it is not certain that this use was never taken: the provider may have looked at nothing. */
const UNSURE = ["slow_down", "temporarily_unavailable"], AGAIN = ["busy", "paused", "limit", "held", ...UNSURE];
const fail = (code, message) => Object.assign(new Error(message), { code });

/** A key in this process, from its private JWK. A device with a secure element gives its own: { jwk, sign(bytes) }, 64 bytes r || s. */
export function softwareKey(jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" })) {
  const key = createPrivateKey({ key: jwk, format: "jwk" }), { kty, crv, x, y } = jwk;
  return { jwk: { kty, crv, x, y }, secret: jwk, sign: async bytes => sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }) };
}
/** State in one file that only this user reads. A write is whole or not there. */
export const fileState = path => ({
  async load() { try { return JSON.parse(await readFile(path, "utf8")); } catch (e) { if (e.code === "ENOENT") return null; throw e; } },
  async save(value) {
    await mkdir(dirname(path), { recursive: true }); const next = `${path}.new`, f = await open(next, "w", 0o600);
    try { await f.writeFile(JSON.stringify(value)); await f.sync(); } finally { await f.close(); } await rename(next, path);
  },
  async remove() { await unlink(path).catch(e => { if (e.code !== "ENOENT") throw e; }); },
});
async function request(url, init) {
  const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(40 * SECOND), ...init }), text = await r.text(); if (text.length > 256 * 1024) throw new Error("the answer is too long");
  return { status: r.status, headers: r.headers, text };
}

/**
 * state: { load(), save(value) }, for example fileState(path). It has the count, the last use and, with a software key, the
 * key: keep it where nobody else reads. send(url, { method, headers, body }) answers { status, headers, text }. signer: for a key
 * that cannot be taken out of the device, a function that makes a new one, and `open(jwk)` for the one that it has.
 */
export function createHolder({ state, send = request, now = Date.now, sleep = ms => new Promise(done => setTimeout(done, ms)), makeKey = async () => softwareKey(), openKey = async v => softwareKey(v.secret), life = 300 }) {
  if (!Number.isInteger(life) || life < 30 || life > USE_LIFE) throw new Error(`life: 30 to ${USE_LIFE} seconds`);
  const seconds = () => Math.floor(now() / SECOND); let line = Promise.resolve();
  /** One thing at a time, so that no count is used twice. */
  const alone = work => { const next = line.then(work, work); line = next.catch(() => {}); return next; };
  const held = async () => { const v = await state.load(); if (!v?.holderId) throw fail("not_registered", "register first"); return v; };
  const jws = async (key, header, claims) => { const input = `${b64(JSON.stringify({ ...header, alg: "ES256" }))}.${b64(JSON.stringify(claims))}`; return `${input}.${b64(await key.sign(Buffer.from(input)))}`; };
  const read = r => { try { return parseIJson(r.text, 32); } catch { return null; } };
  const post = (url, type, body) => send(url, { method: "POST", headers: { "content-type": type, accept: "application/json" }, body });

  /** With the code that the owner reads out. Answers { check }: show those digits, and nothing else, to the owner. A new key every time. */
  const register = ({ issuer, code }) => alone(async () => {
    if ((await state.load())?.last?.state === "pending") throw fail("unsettled", "a use of the mandate before has no final answer yet");
    const at = new URL(issuer); if (at.origin !== issuer || at.protocol !== "https:") throw fail("bad_issuer", "issuer: an https origin");
    const r = await send(`${issuer}/.well-known/openid-configuration`, { method: "GET", headers: { accept: "application/json" } }), m = r.status === 200 ? read(r) : null, endpoint = m?.agent_mandate_endpoint;
    let u; try { u = new URL(endpoint); } catch { /* below */ }
    if (m?.issuer !== issuer || !m.agent_mandates_supported?.includes("mandate-1") || u?.origin !== issuer || u.href !== endpoint || u.search || u.hash || u.username || u.password || endpoint.endsWith("/")) throw fail("not_supported", "this provider takes no mandates");
    const key = await makeKey(); if (!isPublicJwk(key.jwk)) throw new Error("makeKey: a P-256 key, { jwk, sign }");
    const answer = await post(`${endpoint}/holders`, "application/jwt", await jws(key, { typ: "agent-holder-key+jwt", jwk: key.jwk }, { aud: issuer, iat: seconds(), jti: random(18), code: String(code).replace(/[\s-]/g, "").toUpperCase() })), v = read(answer);
    if (answer.status !== 201 || typeof v?.holder_id !== "string" || !/^\d{6}$/.test(v.check)) throw fail(v?.error ?? "no_answer", "the code was not taken: ask for a new one");
    await state.save({ issuer, endpoint, jwk: key.jwk, ...(key.secret ? { secret: key.secret } : {}), holderId: v.holder_id, seq: 0 });
    return { holderId: v.holder_id, check: v.check };
  });

  async function ask(v) {
    const t = seconds(), r = await post(`${v.endpoint}/status`, "application/jwt", await jws(await openKey(v), { typ: "agent-holder-status+jwt" }, { iss: v.holderId, aud: v.issuer, iat: t, exp: t + 60, jti: random(18) })), s = read(r);
    if (r.status !== 200 || !["pending", "active", "paused", "ended"].includes(s?.state)) throw fail(s?.error ?? "no_answer", "the provider did not say how the mandate stands");
    return s;
  }
  /** How the mandate stands (7.2). The names and values in it are words of the site: never for a model. */
  const status = () => alone(async () => ask(await held()));

  /** Sends the same bytes until there is a final answer, or until `until`. */
  async function deliver(v, until) {
    for (let n = 0; ; n++) {
      let r; try { r = await post(`${v.endpoint}/uses`, "application/json", JSON.stringify({ use: v.last.use, signature: v.last.signature })); } catch { /* no answer: the same bytes again */ }
      const a = r && read(r), after = Number(r?.headers?.get?.("retry-after")) || 0;
      if (r?.status === 200 && a?.use_id === v.last.id && FINAL.includes(a.state)) return finish(v, { state: a.state });
      // Refused, and by then the provider had looked: a use that it took would have got its state. So nothing ran, and nothing will.
      if (typeof a?.error === "string" && r.status >= 400 && !AGAIN.includes(a.error)) return finish(v, { state: "refused", error: a.error });
      const wait = Math.max(after * SECOND, Math.min(60, 2 ** n) * SECOND), sure = typeof a?.error === "string" && !UNSURE.includes(a.error);
      if (now() + wait > until || (sure && now() + wait >= v.last.exp * SECOND)) return sure ? finish(v, { state: "refused", error: a.error, ...(after ? { retryAfter: after } : {}) }) : { state: "pending", useId: v.last.id };
      await sleep(wait);
    }
  }
  async function finish(v, how) { const last = { ...v.last, ...how }; await state.save({ ...v, last }); return { useId: last.id, ...how }; }

  /**
   * One use. purpose: your own word for what it is for, such as "charge 2027-01-04"; a purpose whose use has no final answer,
   * or may have been done, gets no second one (7.3). patience: how long to go on asking, in milliseconds. Answers { state, error }.
   */
  const use = ({ tool, arguments: args = {}, purpose, patience = 60 * SECOND }) => alone(async () => {
    if (typeof purpose !== "string" || !purpose) throw new Error("purpose: what this use is for, so that it is never done twice");
    let v = await held();
    if (v.last?.state === "pending") { const before = await deliver(v, now() + patience); if (before.state === "pending" || v.last.purpose === purpose) return before; v = await held(); }
    if ((v.open ?? []).includes(purpose) || (v.last?.state === "unknown" && v.last.purpose === purpose)) throw fail("unsettled", "that may have been done already: somebody has to look, and then call settled(purpose)");
    const s = await ask(v); if (s.state !== "active") throw fail(s.state, `the mandate is ${s.state}`);
    const action = s.actions.find(a => a.tool === tool), iat = Math.max(seconds(), s.iat), exp = Math.min(iat + life, s.exp), names = Object.keys(action?.arguments ?? {});
    if (!action || !exact(args, names) || !names.every(k => isConstraint(action.arguments[k]) && within(action.arguments[k], args[k], { iat, exp: s.exp }))) throw fail("not_covered", "the mandate does not let this through");
    if (exp <= iat) throw fail("ended", "the mandate ends now");
    // Written down before anything is signed, so that a restart uses no number twice (6.3).
    const seq = Math.max(v.seq, s.last_seq) + 1, open = [...new Set([...(v.open ?? []), ...(v.last?.state === "unknown" ? [v.last.purpose] : [])])]; v = { ...v, seq, open }; await state.save(v);
    const id = random(18), raw = encode({ type: SIGNED.use.type, mandate: s.mandate, aud: s.aud, use_id: id, seq, tool, arguments: args, iat, exp }); if (raw.length > MAX_USE) throw fail("not_covered", "the use is too large");
    v = { ...v, last: { id, purpose, use: b64(raw), signature: b64(await (await openKey(v)).sign(useInput(raw))), exp, state: "pending", hash: sha256(raw) } }; await state.save(v); // and the bytes before they leave
    return deliver(v, now() + patience);
  });
  /** After a restart, or a network that came back: asks about the use that has no final answer. Nothing new is signed. */
  const resume = ({ patience = 60 * SECOND } = {}) => alone(async () => { const v = await held(); return v.last?.state === "pending" ? deliver(v, now() + patience) : v.last ? { state: v.last.state, useId: v.last.id } : null; });
  /** A person looked at what became of a use that was `unknown`. Only then this purpose may be used again. */
  const settled = purpose => alone(async () => { const v = await held(); await state.save({ ...v, open: (v.open ?? []).filter(p => p !== purpose), ...(v.last?.state === "unknown" && v.last.purpose === purpose ? { last: { ...v.last, state: "settled" } } : {}) }); });
  return { register, status, use, resume, settled };
}
