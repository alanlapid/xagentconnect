// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. Web Bot Auth, the part this demo needs: Ed25519 only.
// Follows draft-ietf-webbotauth-httpsig-protocol-01 (29 October 2026), an Internet-Draft that can still change,
// on top of HTTP Message Signatures (RFC 9421). It says which software sent a request. Nothing else.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";

export const DIRECTORY_PATH = "/.well-known/http-message-signatures-directory";
export const DIRECTORY_TYPE = "application/http-message-signatures-directory+json";
/** The public keys of RFC 9421 and the draft's vectors. Their private halves are published (draft 6.8). */
const TEST_KEYS = new Set(["poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U"]);

export const thumbprint = jwk => createHash("sha256").update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x })).digest("base64url");
export const contentDigest = body => `sha-256=:${createHash("sha256").update(body).digest("base64")}:`;

export function generateKey() {
  const pair = generateKeyPairSync("ed25519");
  const jwk = pair.publicKey.export({ format: "jwk" });
  return { privateKey: pair.privateKey, publicJwk: { ...jwk, kid: thumbprint(jwk), use: "sig" } };
}

// --- Structured fields (RFC 9651), only the shapes used here: strings, integers, byte sequences, inner lists ---
function parseDictionary(text) {
  let i = 0;
  const bad = () => { throw new Error("malformed structured field"); };
  const eat = re => { re.lastIndex = i; const m = re.exec(text); if (!m) return null; i = re.lastIndex; return m; };
  const key = () => eat(/[a-z*][a-z0-9_.*-]*/y)?.[0] ?? bad();
  const bare = () => {
    let m;
    if ((m = eat(/"((?:[ !#-[\]-~]|\\["\\])*)"/y))) return m[1].replace(/\\(.)/g, "$1");
    if ((m = eat(/-?[0-9]{1,15}/y))) return Number(m[0]);
    if ((m = eat(/:([A-Za-z0-9+/=]*):/y))) return Buffer.from(m[1], "base64");
    return bad();
  };
  const params = () => { const p = []; while (eat(/; */y)) { const k = key(); p.push([k, eat(/=/y) ? bare() : true]); } return p; };
  const out = new Map();
  eat(/ */y);
  while (i < text.length) {
    const name = key(); if (!eat(/=/y)) bad();
    if (eat(/\(/y)) {
      const items = [];
      while (!eat(/ *\)/y)) { eat(/ */y); items.push({ value: bare(), params: params() }); }
      out.set(name, { items, params: params() });
    } else out.set(name, { value: bare(), params: params() });
    if (!eat(/[ \t]*,[ \t]*/y) && i < text.length) bad();
  }
  return out;
}
const str = v => `"${String(v).replace(/["\\]/g, "\\$&")}"`;
const serialize = v => typeof v === "number" ? String(v) : v === true ? "?1" : str(v);
const serializeParams = p => p.map(([k, v]) => `;${k}=${serialize(v)}`).join("");
const identifier = item => str(item.value) + serializeParams(item.params);

/** The signature base of RFC 9421, 2.5. headers: lower-case names. */
function signatureBase({ method, url, headers }, items, params) {
  const u = new URL(url), seen = new Set();
  const lines = items.map(item => {
    const id = identifier(item), name = item.value;
    if (seen.has(id)) throw new Error("component listed twice");
    seen.add(id);
    let value;
    if (name === "@method") value = method;
    else if (name === "@authority") value = u.host;
    else if (name === "@target-uri") value = u.href;
    else if (name === "@path") value = u.pathname;
    else if (name.startsWith("@")) throw new Error(`component not supported: ${name}`);
    else {
      value = headers[name];
      if (typeof value !== "string") throw new Error(`covered header is missing: ${name}`);
      const member = item.params.find(([k]) => k === "key")?.[1];
      if (member !== undefined) {
        const m = parseDictionary(value).get(member);
        if (!m || m.items) throw new Error("covered dictionary member is missing");
        value = serialize(m.value) + serializeParams(m.params);
      }
      value = value.trim();
    }
    if (item.params.some(([k]) => k !== "key")) throw new Error("component parameter not supported");
    return `${id}: ${value}`;
  });
  const list = `(${items.map(identifier).join(" ")})${serializeParams(params)}`;
  return [...lines, `"@signature-params": ${list}`].join("\n");
}

/** Signs one request and returns its headers with Signature-Agent, Signature-Input and Signature added.
 *  agentUrl: the https URL that serves the keys. It is the software's identifier (draft 4.1). */
export function signRequest({ method, url, headers = {}, body }, { agentUrl, privateKey, publicJwk }, { now = Date.now(), lifetime = 60, label = "sig1" } = {}) {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  h["signature-agent"] = `${label}=${str(agentUrl)}`;
  const names = ["@method", "@authority", "@target-uri"];
  if (body !== undefined) { h["content-digest"] = contentDigest(body); names.push("content-digest"); }
  if (h.authorization) names.push("authorization");
  const items = [...names.map(value => ({ value, params: [] })), { value: "signature-agent", params: [["key", label]] }];
  const created = Math.floor(now / 1000);
  const params = [["created", created], ["expires", created + lifetime], ["keyid", thumbprint(publicJwk)], ["nonce", randomBytes(32).toString("base64url")], ["tag", "web-bot-auth"]];
  const base = signatureBase({ method, url, headers: h }, items, params);
  h["signature-input"] = `${label}=(${items.map(identifier).join(" ")})${serializeParams(params)}`;
  h.signature = `${label}=:${sign(null, Buffer.from(base), privateKey).toString("base64")}:`;
  return h;
}

/**
 * A verifier with a key cache. fetchDirectory(url) returns { status, headers, json } and MUST NOT follow redirects;
 * here it is the demo's loopback transport. On the open network it also needs the address rules of draft 6.7.
 *
 * verify() answers with one of the three outcomes of draft C.1:
 *   verified   { software, keyid, covered, label }
 *   invalid    { reason }   the signature does not hold
 *   unverified { reason }   unsigned, or the keys could not be obtained. Nothing is attributed to any URL.
 * strict (this demo's policy, stricter than the draft): the signature must cover method, target URI, body digest and
 * authorization, live at most 5 minutes and carry a nonce that has not been seen.
 */
export function createVerifier({ fetchDirectory, now = () => Date.now(), allowTestKeys = false }) {
  const cache = new Map(), nonces = new Map();

  async function keys(url, keyid) {
    const held = cache.get(url), age = held ? now() - held.at : Infinity;
    if (held && now() < held.until && (held.keys.has(keyid) || age < 5000)) return held.keys; // an unknown key refetches, rate limited
    let r;
    try { r = await fetchDirectory(url); } catch { r = undefined; }
    const list = r?.status === 200 && r.json?.keys;
    const wellKnown = new URL(url).pathname === DIRECTORY_PATH;
    // A failed fetch is not evidence and evicts nothing (draft 6.10).
    if (!Array.isArray(list) || list.length > 20 || (wellKnown && r.headers.get("content-type")?.split(";")[0].trim() !== DIRECTORY_TYPE)) return held?.keys;
    const s = now() / 1000, found = new Map();
    for (const k of list) {
      if (k?.kty !== "OKP" || k.crv !== "Ed25519" || typeof k.x !== "string" || "d" in k || (k.use ?? "sig") !== "sig" || k.nbf > s || k.exp <= s) continue;
      const t = thumbprint(k);
      if ((wellKnown && k.kid !== undefined && k.kid !== t) || (!allowTestKeys && TEST_KEYS.has(t))) continue;
      found.set(t, createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: "jwk" }));
    }
    const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 300);
    cache.set(url, { at: now(), until: now() + Math.min(maxAge, 86400) * 1000, keys: found });
    return found;
  }

  async function one(request, label, input, signature, agents, strict) {
    const invalid = reason => ({ outcome: "invalid", label, reason }), unverified = reason => ({ outcome: "unverified", label, reason });
    const p = Object.fromEntries(input.params), s = Math.floor(now() / 1000);
    if (!Number.isInteger(p.created) || !Number.isInteger(p.expires) || typeof p.keyid !== "string") return invalid("created, expires and keyid are required");
    if (p.alg !== undefined && p.alg !== "ed25519") return invalid("only ed25519 is accepted here");
    if (p.created > s + 30 || p.expires < s || p.expires <= p.created) return invalid("outside its validity time");
    const covered = input.items.map(i => i.value);
    if (!covered.includes("@authority") && !covered.includes("@target-uri")) return invalid("must cover @authority or @target-uri");
    if (!input.items.some(i => i.value === "signature-agent" && i.params.some(([k, v]) => k === "key" && v === label))) return invalid("must cover its own signature-agent member");
    const member = agents.get(label);
    if (!member || member.items || member.params.length) return unverified("no usable Signature-Agent member");
    let url;
    try { url = new URL(member.value); } catch { return unverified("Signature-Agent is not a URI"); }
    if (url.protocol !== "https:" || url.username || url.password) return unverified("Signature-Agent must be an https URL");
    if (strict) {
      const need = ["@method", "@target-uri", ...(request.body?.length ? ["content-digest"] : []), ...(request.headers.authorization ? ["authorization"] : [])];
      const missing = need.filter(n => !covered.includes(n));
      if (missing.length) return invalid(`this site requires the signature to cover ${missing.join(", ")}`);
      if (p.expires - p.created > 300 || typeof p.nonce !== "string") return invalid("this site requires a nonce and at most 5 minutes of life");
    }
    if (covered.includes("content-digest") && request.headers["content-digest"] !== contentDigest(request.body ?? "")) return invalid("the body does not match Content-Digest");
    const found = await keys(url.href, p.keyid);
    if (!found) return unverified("the key directory could not be read");
    url.search = ""; // the identifier drops any query (draft 5.5)
    const key = found.get(p.keyid); // looked up under this URL only (draft 5.4)
    if (!key) return unverified("that URL does not publish the key");
    let base;
    try { base = signatureBase(request, input.items, input.params); } catch (e) { return invalid(e.message); }
    if (!Buffer.isBuffer(signature) || !verify(null, Buffer.from(base), key, signature)) return invalid("the signature does not verify");
    if (strict) {
      for (const [n, until] of nonces) if (until < s) nonces.delete(n);
      const id = `${p.keyid} ${p.nonce}`;
      if (nonces.has(id)) return invalid("this signature was already used");
      nonces.set(id, p.expires);
    }
    return { outcome: "verified", label, software: url.href, keyid: p.keyid, covered };
  }

  /** request: { method, url (the public URL, from configuration), headers, body }. One result per signature. */
  async function verifyRequest(request, { strict = false } = {}) {
    let inputs, signatures, agents;
    try {
      const h = request.headers;
      inputs = parseDictionary(h["signature-input"] ?? ""); signatures = parseDictionary(h.signature ?? ""); agents = parseDictionary(h["signature-agent"] ?? "");
    } catch { return [{ outcome: "invalid", reason: "malformed signature headers" }]; }
    const results = [];
    for (const [label, input] of [...inputs].slice(0, 4)) {
      if (!input.items || Object.fromEntries(input.params).tag !== "web-bot-auth") continue;
      results.push(await one(request, label, input, signatures.get(label)?.value, agents, strict));
    }
    return results.length ? results : [{ outcome: "unverified", reason: "no Web Bot Auth signature" }];
  }
  return { verify: verifyRequest };
}
