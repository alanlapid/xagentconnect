// An independent time for the record of an action: a time-stamp token (RFC 3161) over what was signed. The authority gets
// a hash and nothing else. A token shows that these bytes existed no later than the time in it. It does not show that they
// did not exist earlier, and it says only as much as the one who checks it trusts the authority.
import { createHash, randomBytes, verify, X509Certificate } from "node:crypto";

const OID = { sha256: "2.16.840.1.101.3.4.2.1", sha384: "2.16.840.1.101.3.4.2.2", sha512: "2.16.840.1.101.3.4.2.3", signed: "1.2.840.113549.1.7.2",
  tst: "1.2.840.113549.1.9.16.1.4", contentType: "1.2.840.113549.1.9.3", digest: "1.2.840.113549.1.9.4", cert1: "1.2.840.113549.1.9.16.2.12", cert2: "1.2.840.113549.1.9.16.2.47", stamping: "1.3.6.1.5.5.7.3.8" };
const HASHES = { [OID.sha256]: "sha256", [OID.sha384]: "sha384", [OID.sha512]: "sha512" };
const MAX_TOKEN = 32 * 1024;

/** The bytes that are stamped: the owner's whole signature and the key that checks it, if there are any, and the site's receipt. */
export const stamped = ({ proof, key } = {}, jws) => Buffer.from(JSON.stringify(["xac-timestamp-v2",
  proof ? [proof.statement ?? null, proof.authenticatorData ?? null, proof.clientDataJSON ?? null, proof.signature ?? null] : null,
  key ? [key.jwk?.x ?? null, key.jwk?.y ?? null, key.rp_id ?? null, key.origin ?? null] : null, jws]));

// --- DER, as much of it as a token needs -------------------------------------------------------------
function read(buf, at = 0) {
  const tag = buf[at]; let length = buf[at + 1], start = at + 2;
  if (length === undefined || (tag & 0x1f) === 0x1f) throw new Error("not DER");
  if (length & 0x80) {
    const n = length & 0x7f; if (!n || n > 3) throw new Error("not DER");
    length = 0; for (let i = 0; i < n; i++) length = length * 256 + buf[start + i]; start += n;
  }
  if (!(start + length <= buf.length)) throw new Error("not DER");
  return { tag, body: buf.subarray(start, start + length), all: buf.subarray(at, start + length), end: start + length };
}
function parts(node, tag = 0x30) {
  if (node?.tag !== tag) throw new Error("not the expected structure");
  const list = []; for (let at = 0; at < node.body.length;) { const next = read(node.body, at); list.push(next); at = next.end; }
  return list;
}
const only = buf => { const node = read(buf); if (node.end !== buf.length) throw new Error("bytes after the end"); return node; };
function oid(node) {
  if (node?.tag !== 0x06) throw new Error("not an identifier");
  const out = []; let v = 0; for (const b of node.body) { v = v * 128 + (b & 0x7f); if (!(b & 0x80)) { if (!out.length) { const first = Math.min(2, Math.floor(v / 40)); out.push(first, v - first * 40); } else out.push(v); v = 0; } }
  return out.join(".");
}
const der = (tag, ...body) => { const b = Buffer.concat(body), n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), b]); };

/** A TimeStampReq for these bytes, asking for the authority's certificate. */
export function request(data) {
  const nonce = randomBytes(8); nonce[0] = (nonce[0] & 0x7f) | 0x40; // a positive INTEGER in its shortest form
  const algorithm = der(0x30, Buffer.from("0609608648016503040201", "hex"), der(0x05));
  return der(0x30, der(0x02, Buffer.from([1])), der(0x30, algorithm, der(0x04, createHash("sha256").update(data).digest())), der(0x02, nonce), der(0x01, Buffer.from([0xff])));
}

/** The token inside a TimeStampResp. Throws if the authority did not grant one. */
export function tokenOf(response) {
  const [status, token] = parts(only(response)), code = parts(status)[0];
  if (code?.tag !== 0x02 || code.body.length !== 1 || code.body[0] > 1 || !token) throw new Error("the time-stamp authority did not grant a token");
  return token.all;
}

/**
 * Asks for a token over these bytes. from: the URL of an authority (many answer only over http: the token is signed and tied to the request, so what http shows is a hash), or a function that takes the request and answers
 * with the response. The token is returned only if it is about these bytes and its own signature holds.
 */
export async function obtain(from, data, { timeout = 5000, now = Date.now() } = {}) {
  const query = request(data);
  let response;
  if (typeof from === "function") {
    let timer; const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the time-stamp authority did not answer in time")), timeout); });
    try { response = await Promise.race([from(query), late]); } finally { clearTimeout(timer); }
    if (response?.length > MAX_TOKEN) throw new Error("the time-stamp answer is too large");
  } else {
    const r = await fetch(from, { method: "POST", headers: { "content-type": "application/timestamp-query" }, body: query, redirect: "error", signal: AbortSignal.timeout(timeout) });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`the time-stamp authority answered ${r.status}`); }
    const chunks = []; let size = 0;
    for await (const chunk of r.body) { if ((size += chunk.length) > MAX_TOKEN) throw new Error("the time-stamp answer is too large"); chunks.push(chunk); }
    response = Buffer.concat(chunks);
  }
  const token = tokenOf(Buffer.from(response));
  const found = check(token, data), sent = parts(only(query))[2].body.toString("hex");
  if (!found.holds || found.nonce !== sent) throw new Error("the time-stamp token does not hold for what was asked");
  // Kept once and never asked for again, so one from a clock that is far off is not kept.
  if (Math.abs(found.time - now) > 10 * 60_000) throw new Error("the time-stamp authority's clock is far from this one");
  return token.toString("base64url");
}

const fingerprint = c => c.fingerprint256;
const EXT = { keyUsage: "2.5.29.15", basic: "2.5.29.19", names: "2.5.29.30", policies: "2.5.29.32", purpose: "2.5.29.37", alternative: "2.5.29.17" };
const UNDERSTOOD = new Set([EXT.keyUsage, EXT.basic, EXT.policies, EXT.purpose, EXT.alternative]);
/** The extensions of a certificate, by identifier: { critical, value }. Node does not give all of this. */
function extensions(cert) {
  const tbs = parts(parts(only(cert.raw))[0]), box = tbs.find(n => n.tag === 0xa3), out = new Map();
  for (const e of box ? parts(parts(box, 0xa3)[0]) : []) {
    const [id, ...rest] = parts(e);
    out.set(oid(id), { critical: rest.length === 2 && rest[0].body[0] !== 0, value: rest.at(-1).body });
  }
  return out;
}
const purposes = e => e && parts(only(e.value)).map(oid);
/** May this certificate sign tokens? Its purpose is time-stamping and nothing else, marked critical (RFC 3161, 2.3). */
function mayStamp(cert) {
  const all = extensions(cert), use = all.get(EXT.purpose), keys = all.get(EXT.keyUsage);
  // digitalSignature or nonRepudiation: the two highest bits of the first byte.
  if (keys) { const bits = only(keys.value).body; if (!((bits[1] ?? 0) & 0xc0)) return false; }
  return !cert.ca && !!use?.critical && purposes(use).join() === OID.stamping && [...all].every(([id, e]) => !e.critical || UNDERSTOOD.has(id));
}
/** May this certificate have issued the one below, with `between` certificate authorities under it? */
function mayIssue(cert, between, anchor) {
  const all = extensions(cert);
  // Limits on names are not worked out here, so a chain that has them is not trusted.
  if (all.has(EXT.names)) return false;
  const basic = all.get(EXT.basic), length = basic && parts(only(basic.value)).find(n => n.tag === 0x02);
  if (length && between > length.body.reduce((n, b) => n * 256 + b, 0)) return false;
  if (anchor) return true; // a root that the reader chose
  const use = purposes(all.get(EXT.purpose));
  if (use && !use.includes(OID.stamping) && !use.includes("2.5.29.37.0")) return false;
  return [...all].every(([id, e]) => !e.critical || UNDERSTOOD.has(id));
}
const current = (c, at) => Date.parse(c.validFrom) <= at && at <= Date.parse(c.validTo);
/**
 * From the signer up to one of the roots, every certificate good at that time and within what its issuer allows.
 * Revocation is not looked at.
 */
function chain(signer, others, roots, at) {
  const trusted = new Set(roots.map(fingerprint));
  let looked = 0;
  const up = (cert, below) => {
    if (!current(cert, at) || ++looked > 64) return false;
    if (trusted.has(fingerprint(cert))) return true;
    if (below.length > 6) return false;
    const path = [...below, cert];
    return [...roots, ...others].some(c => c.ca && !path.some(p => fingerprint(p) === fingerprint(c)) && cert.checkIssued(c) && cert.verify(c.publicKey) &&
      mayIssue(c, path.length - 1, trusted.has(fingerprint(c))) && up(c, path));
  };
  return up(signer, []);
}

/**
 * Is this token about these bytes, and signed by a certificate made for time-stamping? Answers { holds: false } or
 * { holds: true, time (milliseconds: the latest that the token allows, with its stated accuracy), nonce, authority (the subject of the signing certificate), trusted }. trusted: the
 * certificate leads to one of `roots` (PEM strings or certificates). Without that, the time is only what the token says.
 */
export function check(token, data, { roots = [] } = {}) {
  const anchors = roots.map(r => r instanceof X509Certificate ? r : new X509Certificate(r)); // the caller's own: an error here is not the token's
  try {
    const bytes = Buffer.from(token, typeof token === "string" ? "base64url" : undefined);
    if (bytes.length > MAX_TOKEN) return { holds: false };
    const [type, content] = parts(only(bytes));
    if (oid(type) !== OID.signed) return { holds: false };
    const signedData = parts(parts(content, 0xa0)[0]), [, , encapsulated, ...rest] = signedData;
    const [eType, eContent] = parts(encapsulated), tst = parts(eContent, 0xa0)[0];
    if (oid(eType) !== OID.tst || tst.tag !== 0x04) return { holds: false };
    const info = parts(only(tst.body)), [algorithm, imprint] = parts(info[2]), hash = HASHES[oid(parts(algorithm)[0])];
    if (!hash || imprint.tag !== 0x04 || !createHash(hash).update(data).digest().equals(imprint.body)) return { holds: false };
    const g = info[4], m = g?.tag === 0x18 && /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\.\d+)?Z$/.exec(g.body.toString("latin1"));
    if (!m) return { holds: false };
    // genTime may be off by as much as the authority says (accuracy: seconds, [0] millis, [1] micros).
    const accuracy = info.slice(5).find(n => n.tag === 0x30), number = n => n ? n.body.reduce((v, b) => v * 256 + b, 0) : 0;
    const off = accuracy ? parts(accuracy) : [], margin = number(off.find(n => n.tag === 0x02)) * 1000 + number(off.find(n => n.tag === 0x80)) + number(off.find(n => n.tag === 0x81)) / 1000;
    const time = Math.ceil(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) + Number(m[7] ?? 0) * 1000 + margin);
    const nonce = info.slice(5).find(n => n.tag === 0x02)?.body.toString("hex") ?? null;

    const certificates = parts(rest.find(n => n.tag === 0xa0), 0xa0).filter(n => n.tag === 0x30).slice(0, 12).map(n => new X509Certificate(n.all));
    const signers = parts(rest.at(-1), 0x31);
    if (signers.length !== 1) return { holds: false };
    const [, , digestAlgorithm, attributes, , signature] = parts(signers[0]), digest = HASHES[oid(parts(digestAlgorithm)[0])];
    if (!digest || attributes.tag !== 0xa0 || signature.tag !== 0x04) return { holds: false };
    const attribute = new Map(parts(attributes, 0xa0).map(a => { const [id, values] = parts(a); return [oid(id), parts(values, 0x31)[0]]; }));
    if (oid(attribute.get(OID.contentType)) !== OID.tst) return { holds: false };
    const said = attribute.get(OID.digest);
    if (said?.tag !== 0x04 || !createHash(digest).update(tst.body).digest().equals(said.body)) return { holds: false };
    // The attributes are signed as a SET, not under the tag they travel with.
    const signed = Buffer.from(attributes.all); signed[0] = 0x31;
    // Which certificate the authority meant is signed too (RFC 2634, RFC 5035): another one with the same key will not do.
    const second = attribute.get(OID.cert2), named = second ?? attribute.get(OID.cert1);
    if (!named) return { holds: false };
    const first = parts(parts(parts(named)[0])[0]);
    const algorithmGiven = second && first[0].tag === 0x30;
    const by = second ? (algorithmGiven ? HASHES[oid(parts(first[0])[0])] : "sha256") : "sha1", expected = first[algorithmGiven ? 1 : 0];
    if (!by || expected?.tag !== 0x04) return { holds: false };
    const signer = certificates.find(c => createHash(by).update(c.raw).digest().equals(expected.body));
    if (!signer || !verify(digest, signed, signer.publicKey, signature.body) || !mayStamp(signer)) return { holds: false };

    return { holds: true, time, nonce, authority: signer.subject.replace(/\n/g, ", "), trusted: anchors.length > 0 && chain(signer, certificates, anchors, time) };
  } catch { return { holds: false }; }
}
