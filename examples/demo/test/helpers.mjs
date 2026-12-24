// A stand-in browser and a software passkey, so the whole flow can be tested without a real browser.
import http from "node:http";
import { generateKeyPairSync, createHash, sign } from "node:crypto";

const b64 = v => Buffer.from(v).toString("base64url");
const sha = v => createHash("sha256").update(v).digest();
export const unescape = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]);
export const field = (html, name) => { const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(html); if (!m) throw new Error(`no field ${name}`); return unescape(m[1]); };
export const options = html => JSON.parse(unescape(/data-options="([^"]*)"/.exec(html)[1]));

export function authenticator() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = Buffer.from("test-credential-1");
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authData = (rpId, flags, extra = Buffer.alloc(0)) => Buffer.concat([sha(rpId), Buffer.from([flags, 0, 0, 0, 0]), extra]);
  return {
    create(o, origin) {
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      return JSON.stringify({ clientDataJSON: b64(clientData("webauthn.create", o.challenge, origin)),
        authenticatorData: b64(authData(o.rp.id, 0x45, Buffer.concat([Buffer.alloc(16), len, id]))),
        publicKey: b64(publicKey.export({ format: "der", type: "spki" })) });
    },
    get(o, origin, { flags = 0x05 } = {}) {
      const c = clientData("webauthn.get", o.challenge, origin), a = authData(o.rpId, flags);
      return JSON.stringify({ id: b64(id), clientDataJSON: b64(c), authenticatorData: b64(a),
        signature: b64(sign("sha256", Buffer.concat([a, sha(c)]), privateKey)) });
    },
  };
}

/** One cookie jar per demo origin. Requests go to 127.0.0.1 with the browser's Host and Origin headers. */
export function browser() {
  const jar = new Map();
  async function request(url, { form, headers = {}, follow = true } = {}) {
    const u = new URL(url);
    const body = form && new URLSearchParams(form).toString();
    const res = await new Promise((done, failed) => {
      const req = http.request({ host: "127.0.0.1", port: u.port, path: u.pathname + u.search, method: form ? "POST" : "GET",
        headers: { host: u.host, ...(jar.has(u.hostname) ? { cookie: jar.get(u.hostname) } : {}),
          ...(form ? { origin: u.origin, "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}), ...headers } },
        r => { let text = ""; r.setEncoding("utf8"); r.on("data", c => text += c); r.on("end", () => done({ status: r.statusCode, headers: r.headers, text })); });
      req.on("error", failed);
      req.end(body);
    });
    if (res.headers["set-cookie"]) jar.set(u.hostname, res.headers["set-cookie"][0].split(";")[0]);
    res.url = url;
    if (follow && res.status === 303) return request(new URL(res.headers.location, url).href);
    return res;
  }
  return request;
}
