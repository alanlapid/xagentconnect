/**
 * The demo provider behind the site's own Connect Agent button: pick a name, create a passkey, done.
 * It plays the provider of section 6.6 of the specification on the site's own origin, and says so.
 *
 * No database and no account: the only state is one cookie, encrypted and authenticated with a key
 * that build.mjs makes for each deployment, so every instance of a deployment can read it and nobody has
 * to configure a secret. It holds the chosen name and times, for five minutes while a passkey is
 * being created and for one hour once connected. No key, passkey id or address is kept anywhere.
 *
 * What the passkey proves here: the browser ran the ceremony on this origin, for the challenge issued
 * to this browser with this name, and reports that the device verified its user. There is no
 * attestation, so a modified browser can claim that falsely, and would only connect its own demo.
 */
import { createHash, randomBytes } from "node:crypto";
import { callerOf, createLimiter } from "./limit.mjs";
import { mac, openSealed, rnd, sealed } from "./session.mjs";

export const TRY_PATH = "/api/try/";
export const FLOW_MS = 5 * 60_000;
export const LIVE_MS = 60 * 60_000;
/** .example is reserved: a demo address can never be somebody's real one */
export const DEMO_DOMAIN = "demo.example";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])$/;
const COOKIE = "xac_try";

/** Section 3.2, for the name alone: trim, one leading @, lower case. */
export function normalizeName(value) {
  if (typeof value !== "string" || value.length > 64) return null;
  const name = value.trim().replace(/^@/, "").toLowerCase();
  return NAME.test(name) && !name.includes("--") ? name : null;
}

export function createTry({ key, now, log = () => {} }) {
  const secret = key || randomBytes(32).toString("hex"); // local server: lost on restart
  const hit = createLimiter(now);
  const spent = createLimiter(now); // challenges used on this instance

  const isLocal = (host) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const cookieName = (host) => (isLocal(host) ? COOKIE : `__Host-${COOKIE}`);
  const handleOf = (name) => `${name}.${DEMO_DOMAIN}`;

  function read(req, host) {
    const prefix = `${cookieName(host)}=`;
    const found = (req.headers.get("cookie") ?? "").split(";").map((p) => p.trim()).find((p) => p.startsWith(prefix));
    return found ? openSealed(secret, "try", found.slice(prefix.length), now()) : null;
  }
  /** state null clears the cookie, undefined leaves it alone */
  function reply(host, value, status = 200, state) {
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff",
      "x-frame-options": "DENY", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    });
    if (state !== undefined) {
      const age = state ? Math.max(0, Math.floor((state.exp - now()) / 1000)) : 0;
      headers.append("set-cookie", `${cookieName(host)}=${state ? sealed(secret, "try", state) : ""}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${isLocal(host) ? "" : "; Secure"}`);
    }
    return new Response(JSON.stringify(value), { status, headers });
  }
  const view = (s) => (s?.kind === "live" ? { connected: true, handle: handleOf(s.name), until: s.exp } : { connected: false });

  /** Only this page's own scripts: same origin as the address asked for, JSON. Needs no configured address. */
  async function body(req, host) {
    const origin = req.headers.get("origin") ?? "";
    if (origin !== `https://${host}` && !(isLocal(host) && origin === `http://${host}`)) return null;
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return null;
    if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return null;
    const text = await req.text();
    if (text.length > 16_384) return null;
    try {
      const v = JSON.parse(text);
      return v && typeof v === "object" && !Array.isArray(v) ? { ...v, origin } : null;
    } catch {
      return null;
    }
  }

  function start(host, b) {
    const name = normalizeName(b.name);
    if (!name) return reply(host, { error: "bad_name" }, 400);
    const phone = b.with === "phone";
    const rpId = new URL(b.origin).hostname;
    const flow = { kind: "flow", exp: now() + FLOW_MS, challenge: rnd(32), name, origin: b.origin };
    return reply(host, {
      handle: handleOf(name),
      publicKey: {
        challenge: flow.challenge,
        rp: { id: rpId, name: "xAgentConnect demo provider" },
        // the same name gives the same user id: trying again replaces the old demo passkey instead of adding one
        user: { id: createHash("sha256").update(`xagentconnect-demo:${name}`).digest("base64url"), name: `@${handleOf(name)}`, displayName: `@${handleOf(name)}` },
        pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: "public-key", alg })),
        // "hybrid" asks the browser for its own QR code; the attachment says the same to older browsers
        hints: [phone ? "hybrid" : "client-device"],
        authenticatorSelection: { authenticatorAttachment: phone ? "cross-platform" : "platform", residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
        timeout: FLOW_MS,
      },
    }, 200, flow);
  }

  function finish(req, host, b) {
    const flow = read(req, host);
    if (flow?.kind !== "flow") return reply(host, { error: "expired" }, 401, null);
    if (!spent(flow.challenge, 1, FLOW_MS)) return reply(host, { error: "expired" }, 401, null);
    let ok = false;
    try {
      const client = JSON.parse(Buffer.from(b.clientDataJSON, "base64url").toString("utf8"));
      const auth = Buffer.from(b.authenticatorData, "base64url");
      ok = client.type === "webauthn.create" && client.challenge === flow.challenge && client.origin === flow.origin && b.origin === flow.origin &&
        client.crossOrigin !== true &&
        auth.length >= 55 && auth.subarray(0, 32).equals(createHash("sha256").update(new URL(flow.origin).hostname).digest()) &&
        (auth[32] & 0x45) === 0x45 && // user present, user verified, credential attached
        auth.readUInt16BE(53) > 0 && auth.length > 55 + auth.readUInt16BE(53);
    } catch {
      /* not a passkey response */
    }
    if (!ok) {
      log("passkey_refused");
      return reply(host, { error: "refused" }, 400, null);
    }
    const live = { kind: "live", exp: now() + LIVE_MS, name: flow.name };
    return reply(host, view(live), 200, live);
  }

  return async function handler(req) {
    const url = new URL(req.url);
    const host = req.headers.get("host") ?? url.host;
    const path = url.pathname.slice(TRY_PATH.length);
    if (path === "session" && req.method === "GET") return reply(host, view(read(req, host))); // looking sets nothing
    if (req.method !== "POST" || !["start", "finish", "disconnect"].includes(path)) return reply(host, { error: "not_found" }, 404);
    const b = await body(req, host);
    if (!b) return reply(host, { error: "bad_request" }, 400);
    if (path === "disconnect") return reply(host, view(null), 200, null);
    const ip = mac(secret, "ip", callerOf(req)).toString("base64url");
    if (!hit(`${path}:${ip}`, 30, 10 * 60_000)) return reply(host, { error: "rate_limited" }, 429);
    return path === "start" ? start(host, b) : finish(req, host, b);
  };
}
