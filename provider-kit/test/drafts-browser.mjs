// The drafts for v0.2 in real Chrome with a virtual authenticator: a passkey for the site, an approval signed with it, the
// receipt and the end of the connection. Not part of npm test, because it needs Playwright:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/drafts-browser.mjs [folder for pictures]
import assert from "node:assert/strict";
import http from "node:http";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { createProvider, createKeyRing, createMemoryStore } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { decodeJwt, random } from "../src/jose.mjs";
import { signJwt } from "../../conformance/lib/jwt.mjs";
import { approvalKeyOf, createLedger } from "../../drafts/v0.2/site.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright"), shots = process.argv[2];
const ISSUER = "https://provider.test", SITE = "https://shop.test", CLIENT = `${SITE}/.well-known/agent-client/client.json`, HANDLE = "you@provider.test";
const listen = async handler => { const s = http.createServer(handler); await new Promise(done => s.listen(0, "127.0.0.1", done)); return s; };
const TOOL = { name: "send_invoice", description: "Sends an invoice to one address.", inputSchema: { type: "object", properties: { to: { type: "string" } }, required: ["to"], additionalProperties: false } };

const key = newKey(), { kty, crv, x, y, kid } = key, ledger = createLedger({ clientId: CLIENT, key, proofRequired: true }); let provider, arrived;
const site = await listen(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks), path = new URL(req.url, SITE).pathname, json = (v, status = 200, type = "application/json") => res.writeHead(status, { "content-type": type }).end(typeof v === "string" ? v : JSON.stringify(v));
  if (path.endsWith("client.json")) return json({ client_id: CLIENT, client_name: "Shop", redirect_uris: [`${SITE}/back`], token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", jwks_uri: `${SITE}/jwks.json`, agent_actions_mcp_url: `${SITE}/mcp`, agent_approval_proof: "required", agent_execution_receipts: ["execution-1"], agent_revocation_url: `${SITE}/revoked` });
  if (path === "/jwks.json") return json({ keys: [{ kty, crv, x, y, kid }] });
  if (path === "/back") { arrived = new URL(req.url, SITE).searchParams; return json("<h1>Back at the shop</h1>", 200, "text/html"); }
  if (path === "/revoked") { const r = await ledger.notice(body.toString(), async () => keys.jwks()); return json(r.body, r.status, r.type); }
  if (path !== "/mcp") return json({}, 404);
  const m = JSON.parse(body), c = decodeJwt(req.headers.authorization.slice(7)).claims, reply = result => json({ jsonrpc: "2.0", id: 1, result }); if (m.method === "tools/list") return reply({ tools: [TOOL] });
  const r = await ledger.call({ iss: c.iss, sub: c.sub, approvalId: c.approval_id, params: m.params, body, tool: TOOL, receipt: true }, async step => { step.commit(); return { result: { content: [{ type: "text", text: "Sent." }] }, recipients: [{ kind: "email", value: m.params.arguments.to }], reference: "INV-2041" }; });
  return r.status === 200 ? reply(r.result) : json({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: r.why ?? r.reason } }, r.status);
});
const server = await listen((req, res) => provider.node(req, res)), origin = `http://localhost:${server.address().port}`, keys = createKeyRing({ keys: [newKey()], endorsements: [] });
const pair = generateKeyPairSync("ec", { namedCurve: "P-256" }), id = randomBytes(16), agent = { id: "1", ownerId: "a", handle: HANDLE, discoverable: true };
provider = createProvider({ issuer: ISSUER, name: "Your provider", store: createMemoryStore(), keys, pairwiseSecret: "test only ".repeat(5), development: true, registrableDomain: h => h.split(".").slice(-2).join("."), local: { browserOrigin: origin, origins: { [SITE]: `http://localhost:${site.address().port}` } },
  experimental: { approvalProofs: true, receipts: true, revocationNotices: true }, agents: { byHandle: async h => h === HANDLE ? agent : null, byId: async () => agent, ofOwner: async () => [agent] },
  auth: { owner: async r => /session=test/.test(r.headers.get("cookie") ?? "") ? { id: "a", session: "test" } : null, signInUrl: () => "/", passkeys: async () => [{ id: id.toString("base64url"), publicKey: pair.publicKey }] } });
const stop = provider.start({ every: 200 }), chrome = await chromium.launch({ args: ["--no-first-run", "--disable-background-networking"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) });
try {
  const context = await chrome.newContext({ viewport: { width: 480, height: 900 } }), page = await context.newPage(), cdp = await context.newCDPSession(page); await context.addCookies([{ name: "session", value: "test", url: origin }]);
  await cdp.send("WebAuthn.enable"); const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: { credentialId: id.toString("base64"), isResidentCredential: false, rpId: "localhost", privateKey: pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"), signCount: 0 } });
  const press = name => Promise.all([page.waitForNavigation(), page.getByRole("button", { name, exact: true }).click()]), picture = async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
  const verifier = random(); await page.goto(`${origin}/authorize?${new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: `${SITE}/back`, scope: "openid agent:inbox agent:act", resource: `${ISSUER}/agents/${HANDLE}/a2a`, login_hint: HANDLE, agent_profile_version: "0.1", state: "s", nonce: "n", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" })}`);
  await picture("1-consent"); await press("Connect with passkey"); await picture("2-site-passkey"); await press("Make the passkey"); await page.getByText("Back at the shop").waitFor();
  const t = Math.floor(Date.now() / 1000), client_assertion = signJwt({ typ: "client-authentication+jwt", alg: "ES256", kid }, { iss: CLIENT, sub: CLIENT, aud: ISSUER, jti: randomUUID(), iat: t, exp: t + 60 }, key);
  const token = await (await fetch(`${origin}/token`, { method: "POST", body: new URLSearchParams({ client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion, grant_type: "authorization_code", code: arrived.get("code"), redirect_uri: `${SITE}/back`, code_verifier: verifier }) })).json(), { claims } = decodeJwt(token.id_token);
  ledger.connect({ iss: claims.iss, sub: claims.sub, ref: claims.agent_connection, approvalKey: approvalKeyOf(claims, { localOrigin: origin }) });
  assert.equal((await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length, 2);
  const [c] = await provider.connections.list("a"); for (let n = 0; !(await provider.actions.tools("a", c.id)).length; n++) { assert.ok(n < 100); await new Promise(done => setTimeout(done, 100)); }
  const { url } = await provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "send_invoice", args: { to: "bo@example.org" }, instruction: "Send the invoice to bo@example.org" }); await page.goto(origin + new URL(url).pathname);
  await picture("3-approval"); await press("Approve with passkey"); await page.getByText("Same action and values as you approved.").waitFor(); await page.getByText("Done.", { exact: true }).waitFor(); await picture("4-receipt");
  await page.goto(`${origin}/connections/`); await press("End connection"); for (let n = 0; !(await page.getByText("Had already run").count()); n++) { assert.ok(n < 50); await page.waitForTimeout(100); await page.reload(); } await picture("5-ended");
  console.log("In Chrome: passed");
} finally { await chrome.close(); stop(); for (const s of [server, site]) { s.closeAllConnections(); s.close(); } }
