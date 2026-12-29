// A stand-in for the person: a browser with cookies and a software passkey. For the tests only.
import http from "node:http";
import net from "node:net";
import { createHash, generateKeyPairSync, randomBytes, randomInt, sign } from "node:crypto";

const b64 = v => Buffer.from(v).toString("base64url"), sha = v => createHash("sha256").update(v).digest();
export const unescape = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]);

/** A port that nobody listens on now, for a test that must name it before its server starts. Below the ports that systems hand out by themselves (Linux: 32768 and up), so none of those takes it first. */
export async function freePort() {
  for (let n = 0; n < 50; n++) {
    const port = randomInt(12_000, 32_000), s = net.createServer();
    const free = await new Promise(done => s.once("error", () => done(false)).listen(port, () => done(true)));
    if (free) { await new Promise(done => s.close(done)); return port; }
  }
  throw new Error("no free port");
}

/** The way back to the site on the page that a provider shows when the agent is not the visitor's (6.3). */
export const wayBack = page => { const a = /<a href="([^"]*)" rel="noreferrer">Back to the site<\/a>/.exec(page.text)?.[1]; return a && unescape(a); };

export function passkey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }), id = randomBytes(16);
  const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const { x, y } = publicKey.export({ format: "jwk" }), cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32]), Buffer.from(x, "base64url"), Buffer.from([0x22, 0x58, 32]), Buffer.from(y, "base64url")]);
  return {
    id: b64(id), publicKey,
    create(o, origin, flags = 0x45) { const c = client("webauthn.create", o.challenge, origin); return JSON.stringify({ clientDataJSON: b64(c), publicKey: b64(publicKey.export({ format: "der", type: "spki" })),
      authenticatorData: b64(Buffer.concat([sha(o.rp.id), Buffer.from([flags, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, id.length]), id, cose])) }); },
    get(o, origin, flags = 0x05) { const c = client("webauthn.get", o.challenge, origin), a = Buffer.concat([sha(o.rpId), Buffer.from([flags, 0, 0, 0, 0])]);
      return JSON.stringify({ id: b64(id), clientDataJSON: b64(c), authenticatorData: b64(a), signature: b64(sign("sha256", Buffer.concat([a, sha(c)]), privateKey)) }); },
  };
}

/** go(url) and submit(page, change) follow redirects and answer { status, url, text, headers, forms }. */
export function browser(key = passkey()) {
  const jar = new Map(); // by host and port: real browsers share cookies between ports of localhost, and the names differ here
  async function go(url, { form, origin, headers = {} } = {}) {
    const u = new URL(url), body = form && new URLSearchParams(form).toString(), cookies = jar.get(u.host) ?? new Map();
    const res = await new Promise((done, failed) => http.request({ host: "127.0.0.1", port: u.port, path: u.pathname + u.search, method: form ? "POST" : "GET",
      headers: { host: u.host, ...(cookies.size ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}), ...(form ? { origin: origin ?? u.origin, "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}), ...headers } },
      r => { let text = ""; r.setEncoding("utf8"); r.on("data", c => text += c); r.on("end", () => done({ status: r.statusCode, headers: r.headers, text, url })); }).on("error", failed).end(body));
    for (const c of res.headers["set-cookie"] ?? []) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); v ? cookies.set(k, v) : cookies.delete(k); }
    jar.set(u.host, cookies);
    if (res.status === 303 && !headers.stay) return go(new URL(res.headers.location, url).href);
    res.forms = [...res.text.matchAll(/<form method="post" action="([^"]*)">(.*?)<\/form>/gs)].map(([, action, inner]) => ({ action: new URL(unescape(action), url).href, inner,
      fields: Object.fromEntries([...inner.matchAll(/<input[^>]*name="([^"]*)"[^>]*?value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])])),
      passkey: /data-passkey="([^"]*)"/.exec(inner)?.[1], create: /data-create="([^"]*)"/.exec(inner)?.[1], forSite: /data-site-passkey="([^"]*)"/.exec(inner)?.[1] }));
    return res;
  }
  /** Presses the main button of a form of the page, with the passkey if it asks for one. */
  async function submit(page, { form = 0, change = {}, flags, by = key, ...more } = {}) {
    const f = typeof form === "number" ? page.forms[form] : page.forms.find(x => x.action.includes(form)); if (!f) throw new Error(`no such form on ${page.url}: ${page.text.slice(-300)}`);
    const origin = new URL(page.url).origin, fields = { ...f.fields };
    if (f.passkey) Object.assign(fields, { assertion: by.get(JSON.parse(unescape(f.passkey)), origin, flags), decision: "approve" });
    if (f.create) fields.created = by.create(JSON.parse(unescape(f.create)), origin);
    if (f.forSite) Object.assign(fields, { created: by.create(JSON.parse(unescape(f.forSite)), origin), decision: "approve" });
    return go(f.action, { form: { ...fields, ...change }, ...more });
  }
  return { go, submit, key };
}
