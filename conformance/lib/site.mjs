// Checks of a website: its client metadata, and its MCP server with and without a test connection.
import { generateKeyPairSync } from "node:crypto";
import { signJwt, signingKeys, sha256, randomUUID, randomName, randomToken } from "./jwt.mjs";
import { challenge, noPrivate, publicEs256 } from "./keys.mjs";
import { context } from "./context.mjs";

/** Levels of nested objects and arrays. */
const depth = (v, limit = 17) => v === null || typeof v !== "object" ? 0 : limit === 0 ? 1 : 1 + Math.max(0, ...Object.values(v).map(x => depth(x, limit - 1)));

/** Does a local $ref or $dynamicRef lead back to a schema that is being expanded (8.1)? It follows JSON Pointers and the
 *  names of $anchor and $dynamicAnchor. A $dynamicRef counts for every schema that carries its name. */
function recursiveRef(root) {
  const done = new Set(), open = new Set(), anchors = new Map(), indexed = new Set();
  const index = node => {
    if (node === null || typeof node !== "object" || indexed.has(node)) return;
    indexed.add(node);
    for (const name of [node.$anchor, node.$dynamicAnchor]) if (typeof name === "string") anchors.set(name, [...(anchors.get(name) ?? []), node]);
    Object.values(node).forEach(index);
  };
  const pointer = ref => ref.slice(1).split("/").filter(Boolean).reduce((v, k) => v?.[decodeURIComponent(k).replace(/~1/g, "/").replace(/~0/g, "~")], root);
  const targets = ref => typeof ref !== "string" || !ref.startsWith("#") ? [] : /^#(\/|$)/.test(ref) ? [pointer(ref)] : anchors.get(ref.slice(1)) ?? [];
  const walk = node => {
    if (node === null || typeof node !== "object" || done.has(node)) return false;
    if (open.has(node)) return true;
    open.add(node);
    const found = [...targets(node.$ref), ...targets(node.$dynamicRef)].some(walk) || Object.values(node).some(walk);
    open.delete(node); done.add(node);
    return found;
  };
  try { index(root); return walk(root); } catch { return true; }
}

export const checkSite = async (clientId, options) => (await runSite(clientId, options)).results;
export async function runSite(clientId, options = {}) {
  const c = context(options);
  // Whatever a stranger's server answers, the run ends with a result.
  try { await site(c, clientId, options); } catch (e) { c.lacks("published"); c.broke("5", "every answer has a shape that can be read", e); }
  return { results: c.results, missing: c.missing };
}
async function site(c, clientId, options) {
  const u = new URL(clientId);
  c.ok("5", "client_id is an https URL under /.well-known/agent-client/", u.protocol === "https:" && u.pathname.startsWith("/.well-known/agent-client/") && u.href === clientId, clientId);
  c.ok("5", "client_id has no dot segments or encoded slashes", !/\/(\.|%2e){1,2}(\/|$)|%2f|%5c/i.test(clientId), clientId);
  c.ok("5", "client_id has no query, fragment, username or password", !/[?#]/.test(clientId) && !u.username && !u.password, "providers refuse it");
  const doc = await c.document("5", "client metadata (200, no redirect)", clientId);
  if (!doc) return;
  const m = doc.json;
  c.ok("5", "served as application/json", /^application\/json\b/i.test(doc.headers.get("content-type") ?? ""), doc.headers.get("content-type"));
  c.ok("5", "no larger than 5 KB (providers may refuse larger)", doc.size <= 5 * 1024, `${doc.size} bytes`, "WARN");
  c.shape("5", "client metadata has the required members and no shared secret", "client-metadata", m);
  c.ok("5", "client_id in the document equals its URL", m.client_id === clientId, `got ${m.client_id}`);
  const origin = v => { try { return new URL(v).origin; } catch { return ""; } };
  c.ok("5", "every redirect_uri has the client_id origin", Array.isArray(m.redirect_uris) && m.redirect_uris.every(r => origin(r) === u.origin), JSON.stringify(m.redirect_uris));
  const keyed = m.token_endpoint_auth_methods_supported?.includes?.("private_key_jwt");
  if (m.jwks_uri !== undefined) c.ok("5", "jwks_uri has the client_id origin", origin(m.jwks_uri) === u.origin, m.jwks_uri);
  c.ok("5", "metadata does not have both jwks and jwks_uri", !(m.jwks && m.jwks_uri), "both present");
  if (keyed) {
    const jwks = m.jwks ?? (m.jwks_uri && (await c.document("5", "site jwks_uri", m.jwks_uri))?.json);
    c.ok("6.1", "site publishes a public ES256 key", publicEs256(jwks?.keys) && noPrivate(jwks?.keys), "no public P-256 key, or a private member");
  }

  const mcp = m.agent_actions_mcp_url;
  if (mcp === undefined) { c.skip("8", "actions", "no agent_actions_mcp_url (inbox only)"); return; }
  c.ok("5", "agent_actions_mcp_url has the client_id origin", origin(mcp) === u.origin, mcp);
  c.ok("5", "agent_actions_mcp_url has no query or fragment", !/[?#]/.test(mcp), mcp);
  c.ok("5", "a site with actions uses private_key_jwt", keyed, "private_key_jwt not listed");
  if (origin(mcp) !== u.origin) return;

  const conn = options.connection;
  const now = () => Math.floor(Date.now() / 1000);
  if (conn) c.ok("8.3", "the test connection has an ES256 key with a kid", signingKeys([{ ...conn.privateJwk, d: undefined }]).length === 1, "--connection needs privateJwk, a P-256 key with a kid");
  const body = (method, params = {}) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "xac-check", version: "0.1" }, "io.modelcontextprotocol/clientCapabilities": {} } } });
  // A header given as undefined is left out of the request.
  const post = (raw, method, token, name, headers = {}) => c.request(mcp, { method: "POST", body: raw, headers: Object.fromEntries(Object.entries({
    "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": method,
    ...(name ? { "mcp-name": name } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }).filter(([, v]) => v !== undefined)) }, 1);
  const token = (raw, { claims = {}, header = {}, key } = {}) => signJwt(
    { typ: "agent-call+jwt", alg: "ES256", kid: conn.privateJwk.kid, ...header },
    { iss: conn.iss, aud: clientId, sub: conn.sub, iat: now(), exp: now() + 60, jti: randomUUID(), htm: "POST", htu: mcp, body_sha256: sha256(raw), ...claims },
    key ?? conn.privateJwk);
  const rejected = async (name, raw, method, tok, level, tool) => {
    try { const r = await post(raw, method, tok, tool); c.ok("8.3", name, r.status === 401, `status ${r.status}; expected 401`, level); return r; }
    catch (e) { c.broke("8.3", name, e, level); }
  };

  const list = body("tools/list");
  const bare = await rejected("rejects a request with no token", list, "tools/list");
  if (bare?.status === 401) c.ok("8.5", "that 401 carries WWW-Authenticate", challenge(bare), "header missing");
  await rejected("rejects a token that is not a JWT", list, "tools/list", randomToken());
  const unsigned = `${Buffer.from('{"typ":"agent-call+jwt","alg":"none"}').toString("base64url")}.${Buffer.from("{}").toString("base64url")}.`;
  await rejected('rejects an unsigned token (alg "none")', list, "tools/list", unsigned);
  if (!conn) { c.lacks("connection"); c.skip("8.3", "call token verification", "pass --connection with a test key that your test deployment trusts"); return; }

  let tools;
  try {
    const r = await post(list, "tools/list", token(list));
    if (!c.ok("8.3", "accepts a valid call token for tools/list", r.status === 200 && Array.isArray(r.json?.result?.tools), `status ${r.status}; later rejections would prove nothing`)) return;
    tools = r.json.result.tools;
    c.ok("8.1", "answers as application/json or text/event-stream", /^(application\/json|text\/event-stream)\b/i.test(r.headers.get("content-type") ?? ""), r.headers.get("content-type") ?? "no Content-Type");
    c.shape("8.1", "tools/list is an MCP 2026-07-28 result with at most 50 tools", "tools-list-response", r.json);
    for (let page = r, n = 1; page.json?.result?.nextCursor !== undefined; n++) {
      if (!c.ok("8.1", `page ${n} of tools/list leads to another page`, n < 50 && tools.length <= 50, "more than 50 pages or 50 tools")) break;
      const raw = body("tools/list", { cursor: page.json.result.nextCursor });
      page = await post(raw, "tools/list", token(raw));
      if (!c.shape("8.1", `page ${n + 1} of tools/list is well formed`, "tools-list-response", page.json ?? {})) break;
      tools = tools.concat(page.json.result.tools);
    }
    c.ok("8.1", "at most 50 tools, each name once", tools.length <= 50 && new Set(tools.map(t => t.name)).size === tools.length, `${tools.length} tools`);
  } catch (e) { c.broke("8.3", "accepts a valid call token for tools/list", e); return; }
  c.ok("8.1", "tool schemas are at most 16 KB (providers ignore larger)", tools.every(t => Buffer.byteLength(JSON.stringify(t.inputSchema ?? {})) <= 16 * 1024), "a schema is larger");
  c.ok("8.1", "no tool uses x-mcp-header", !JSON.stringify(tools).includes('"x-mcp-header"'), "x-mcp-header present");
  c.ok("8.1", "no tool schema has an external $ref", !/"\$ref":"(?!#)/.test(JSON.stringify(tools)), "external $ref present");
  c.ok("8.1", "tool schemas nest at most 16 levels", tools.every(t => depth(t.inputSchema) <= 16), "a schema is deeper (providers drop it)");
  c.ok("8.1", "no tool schema has a recursive $ref", !tools.some(t => recursiveRef(t.inputSchema)), "a $ref leads back to itself (providers drop the tool)");

  try {
    const ask = body("server/discover"), r = await post(ask, "server/discover", token(ask));
    c.ok("8.1", "server/discover lists MCP 2026-07-28 and the tools capability", r.status === 200 && !!r.json?.result?.supportedVersions?.includes?.("2026-07-28") && !!r.json.result.capabilities?.tools, `status ${r.status}`);
    const unknown = `${randomName(6)}/${randomName(4)}`, odd = body(unknown), none = await post(odd, unknown, token(odd));
    c.ok("8.5", "an unknown method is 404 with code -32601", none.status === 404 && none.json?.error?.code === -32601, `status ${none.status}, code ${none.json?.error?.code}`);
    for (const [name, headers] of [["Mcp-Method", { "mcp-method": "tools/call" }], ["MCP-Protocol-Version", { "mcp-protocol-version": "2025-11-25" }]]) {
      const bad = await post(list, "tools/list", token(list), undefined, headers);
      c.ok("8.1", `an ${name} header that contradicts the body is 400 with code -32020`, bad.status === 400 && bad.json?.error?.code === -32020, `status ${bad.status}, code ${bad.json?.error?.code}`);
      const none = await post(list, "tools/list", token(list), undefined, { [name.toLowerCase()]: undefined });
      c.ok("8.1", `a request without the ${name} header is 400 with code -32020`, none.status === 400 && none.json?.error?.code === -32020, `status ${none.status}, code ${none.json?.error?.code}`);
    }
  } catch (e) { c.broke("8.1", "MCP 2026-07-28 basics", e); }

  const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  const cases = [
    ["rejects a signature from an untrusted key", { key: stranger }],
    ["rejects an unknown kid", { key: stranger, header: { kid: randomToken(9) } }],
    ["rejects a wrong typ", { header: { typ: "JWT" } }],
    ["rejects a wrong iss", { claims: { iss: `https://${randomName()}.invalid` } }],
    ["rejects a wrong sub", { claims: { sub: randomToken(12) } }],
    ["rejects a wrong aud", { claims: { aud: `https://${randomName()}.invalid/.well-known/agent-client/client.json` } }],
    // The limit is 30 s of clock difference. A site that accepted the valid token above has a clock within about 30 s of
    // this machine's, so it has no reason to accept a token that ended 2 minutes ago, or that starts in 2 minutes.
    ["rejects an expired token", { claims: { iat: now() - 180, exp: now() - 120 } }],
    ["rejects a token issued in the future", { claims: { iat: now() + 120, exp: now() + 180 } }],
    ["rejects a wrong htm", { claims: { htm: "GET" } }],
    ["rejects a wrong htu", { claims: { htu: `${mcp}/other` } }],
    ["rejects a body that does not match body_sha256", { claims: { body_sha256: sha256(randomToken()) } }],
    // Every claim of the table in 8.3 is required: one that is verified only when it is there is not verified.
    ...["iss", "sub", "aud", "iat", "exp", "jti", "htm", "htu", "body_sha256"].map(k => [`rejects a token without ${k}`, { claims: { [k]: undefined } }]),
  ];
  for (const [name, change] of cases) await rejected(name, list, "tools/list", token(list, change));
  await rejected("rejects a lifetime over 60 s", list, "tools/list", token(list, { claims: { exp: now() + 61 } }));
  await rejected("rejects approval_id on a method other than tools/call", list, "tools/list", token(list, { claims: { approval_id: randomUUID() } }));
  const once = token(list);
  try { await post(list, "tools/list", once); } catch {}
  await rejected("rejects a reused jti", list, "tools/list", once);

  if (!options.call) { c.lacks("actions"); c.skip("8.3", "tools/call and approval_id", "pass --call and --args to run a real action on your test deployment"); return; }
  const call = args => body("tools/call", { name: options.call, arguments: args });
  const raw = call(options.args ?? {});
  await rejected("rejects tools/call without approval_id", raw, "tools/call", token(raw), "FAIL", options.call);
  // 8.1: the site compares Mcp-Name with the signed body before it acts. Each of these has an approval_id of its own, so a
  // site that runs one by mistake does not confuse the call below.
  for (const [what, name] of [["tools/call with another tool in Mcp-Name is 400 with code -32020", randomName()], ["tools/call without the Mcp-Name header is 400 with code -32020", undefined]]) {
    try { const r = await post(raw, "tools/call", token(raw, { claims: { approval_id: randomUUID() } }), name); c.ok("8.1", what, r.status === 400 && r.json?.error?.code === -32020, `status ${r.status}, code ${r.json?.error?.code}`); }
    catch (e) { c.broke("8.1", what, e); }
  }
  try {
    const approval = randomUUID();
    const send = b => post(b, "tools/call", token(b, { claims: { approval_id: approval } }), options.call);
    const first = await send(raw);
    if (!c.ok("8.3", "accepts an approved tools/call", first.status === 200 && first.json?.result, `status ${first.status}`)) return;
    const reason = r => r.json?.error?.data?.reason;
    let retry = await send(raw);
    for (let n = 0; n < 5 && retry.status === 409 && reason(retry) === "approval_in_progress"; n++) { await new Promise(done => setTimeout(done, 1000)); retry = await send(raw); }
    const stored = retry.status === 200 && JSON.stringify(retry.json?.result) === JSON.stringify(first.json.result);
    const inProgress = retry.status === 409 && reason(retry) === "approval_in_progress";
    c.ok("8.3", "a retry returns the stored result or an in-progress error", stored, `status ${retry.status}, not the stored result`, inProgress ? "WARN" : "FAIL");
    const changed = { ...(options.args ?? {}) };
    const k = Object.keys(changed)[0];
    if (!k) c.skip("8.3", "same approval_id with other arguments", "--args has no member to change");
    else {
      changed[k] = typeof changed[k] === "number" ? changed[k] + 1 : typeof changed[k] === "boolean" ? !changed[k] : `${changed[k]}-${randomName(4)}`;
      const r = await send(call(changed));
      // 401, 429 and server errors say nothing about the replay record.
      const refused = r.status === 200 ? !!(r.json?.error || r.json?.result?.isError) : r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 429;
      c.ok("8.3", "rejects the same approval_id with other arguments", refused, `status ${r.status}; expected a rejection other than 401 or 429`);
      c.ok("8.5", "that rejection is 409 with reason approval_conflict", r.status === 409 && reason(r) === "approval_conflict", `status ${r.status}, reason ${reason(r)}`);
    }
  } catch (e) { c.broke("8.3", "tools/call", e); }
  return;
}
