/** A small stand-in for twoyoo: OIDC code + PKCE, JWKS, agent:inbox and the act JWT. */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer } from "node:http";
import { hashJson } from "@twoyoo/connect";

export const CLIENT_ID = "tyc_abcdefghij234567";
export const CLIENT_SECRET = "tys_test_only_secret_0123456789abcdef";
export const ISSUER = "https://twoyoo.com";
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");

export function fakeIssuer() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256" };
  const jwt = (claims, typ) => {
    const input = `${b64({ alg: "ES256", kid: "k1", typ })}.${b64(claims)}`;
    return `${input}.${sign("sha256", Buffer.from(input), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  };
  const codes = new Map();
  const state = { messages: [], tokenCalls: 0, notifyError: null };
  const basic = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`;

  /** what the consent screen does: `p` are the button's data-* values */
  function authorize(p, user = { sub: "sub_marta", handle: "@marta" }) {
    const code = randomBytes(16).toString("base64url");
    codes.set(code, { ...p, user });
    return code;
  }

  async function handle(path, headers, body) {
    const json = (status, v) => ({ status, body: JSON.stringify(v) });
    if (path === "/oauth2/jwks") return json(200, { keys: [jwk] });
    if (headers.authorization !== basic) return json(401, { error: "invalid_client" });
    if (path === "/oauth2/token") {
      state.tokenCalls++;
      const f = new URLSearchParams(body);
      const c = codes.get(f.get("code"));
      codes.delete(f.get("code"));
      if (!c || f.get("redirect_uri") !== c.redirectUri || createHash("sha256").update(f.get("code_verifier")).digest("base64url") !== c.codeChallenge) {
        return json(400, { error: "invalid_grant" });
      }
      const iat = Math.floor(Date.now() / 1000);
      const id_token = jwt({ iss: ISSUER, aud: CLIENT_ID, sub: c.user.sub, handle: c.user.handle, nonce: c.nonce, iat, exp: iat + 600 }, "JWT");
      return json(200, { access_token: "tya_test", token_type: "Bearer", expires_in: 3600, scope: c.scopes, id_token });
    }
    if (path === "/api/connect/v1/messages") {
      if (state.notifyError) return json(403, { error: state.notifyError });
      state.messages.push(JSON.parse(body));
      return json(202, { ok: true, messageId: `msg_${state.messages.length}` });
    }
    return json(404, { error: "not_found" });
  }

  /** the token twoyoo signs for one approved call */
  function actToken(sub, method, { tool, args } = {}, over = {}) {
    const iat = Math.floor(Date.now() / 1000);
    const twoyoo_call = method === "tools/call" ? { method, tool, args_sha256: hashJson(args ?? {}) } : { method };
    return jwt({ iss: ISSUER, aud: CLIENT_ID, sub, twoyoo_connection: "con_1", scope: "agent:act", iat, exp: iat + 60, jti: randomBytes(16).toString("base64url"), twoyoo_call, ...over }, "twoyoo-act+jwt");
  }

  /** for createApp({ fetch }) */
  const fetch = async (url, init = {}) => {
    const r = await handle(new URL(url).pathname, Object.fromEntries(new Headers(init.headers)), String(init.body ?? ""));
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  };
  const listen = () =>
    new Promise((resolve) => {
      const server = createServer(async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk;
        const r = await handle(req.url, req.headers, body);
        res.writeHead(r.status, { "content-type": "application/json" }).end(r.body);
      }).listen(0, "127.0.0.1", () => resolve(server));
    });

  return { authorize, actToken, fetch, listen, state };
}
