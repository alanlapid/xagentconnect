// The actions your site offers: an MCP server that runs only what a connected provider signed (sections 8.1, 8.3, 8.5).
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { connectionId, suspendedNow } from "./connections.mjs";
import { argumentProblem, schemaProblem } from "./schema.mjs";
import { SKEW } from "./oauth.mjs";
import { verifyApprovalProof } from "./proof.mjs";

const MCP = "2026-07-28", META = "io.modelcontextprotocol/", HOUR = 3600_000, MAX = 256 * 1024 - 1024;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** The same text for the same value, whatever the order of the members. */
const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v) ?? "null";
const deeper = (v, than) => v !== null && typeof v === "object" && (than === 0 || Object.values(v).some(x => deeper(x, than - 1)));
const levels = v => v === null || typeof v !== "object" ? 0 : 1 + Math.max(0, ...Object.values(v).map(levels));

/** Throw this from an action that did nothing and will not. Its text goes to the agent's owner. */
export class ActionRefused extends Error {}

export function actionProblems(actions) {
  if (!Array.isArray(actions)) return ["actions: a list"];
  const list = [], names = new Set();
  if (actions.length > 50) list.push("actions: at most 50");
  for (const a of actions) {
    const name = a?.name, at = `actions: ${name}`;
    if (typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(name)) { list.push("actions: a name has 1 to 64 letters, digits, _ . or -"); continue; }
    if (names.has(name)) list.push(`${at}: twice`); names.add(name);
    if (typeof a.description !== "string" || !a.description.trim()) list.push(`${at}: description must say what it does`);
    if (typeof a.run !== "function") list.push(`${at}: run must be a function`);
    const p = a.inputSchema?.type === "object" ? schemaProblem(a.inputSchema) : "inputSchema: its type must be object";
    if (p) list.push(`${at}: ${p}`);
    else if (Buffer.byteLength(JSON.stringify(a.inputSchema)) > 16 * 1024 || levels(a.inputSchema) > 16) list.push(`${at}: inputSchema is larger or deeper than providers accept`);
  }
  return list;
}

export function createActions({ store, connections, trust, now, clientId, url, actions, proofs, onError, patience = 25_000 }) {
  // Through JSON, so that what a proof is compared with is what was served.
  const tools = JSON.parse(JSON.stringify(actions.map(({ name, title, description, inputSchema }) => ({ name, ...(title ? { title } : {}), description, inputSchema }))));

  /**
   * Whose call is this? { held, claims }, or null for every reason alike. The cheap checks come first, so that a token
   * nobody signed costs one look in the store and never a request to a provider. Throws if a check cannot be made now.
   */
  async function authenticate(authorization, method, body, rpc) {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(authorization ?? "")?.[1];
    let h, c; try { ({ header: h, claims: c } = decodeJwt(token)); } catch { return null; }
    const s = Math.floor(now() / 1000), text = v => typeof v === "string" && v !== "";
    if (h.typ !== "agent-call+jwt" || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid) || !text(c.iss) || !text(c.sub) || !text(c.jti)) return null;
    if (c.aud !== clientId || c.htm !== method || c.htu !== url || c.body_sha256 !== sha256(body)) return null;
    if (!Number.isInteger(c.iat) || !Number.isInteger(c.exp) || c.iat > s + SKEW || c.exp < s - SKEW || c.exp < c.iat || c.exp - c.iat > 60) return null;
    if (rpc === "tools/call" ? !text(c.approval_id) : c.approval_id !== undefined) return null;
    const id = connectionId(c.iss, c.sub), live = r => r && r.value.scopes.includes("agent:act") && !suspendedNow(r.value, now());
    const held = await connections.get(id);
    if (!live(held) || !verifiedBy(token, await trust.keysFor(held, h.kid))) return null;
    // It may have ended while the keys were read. And its account must show it: a connection that nobody sees, nobody can end.
    const still = await connections.ofAccount(held.value.account);
    if (!live(still) || still.id !== id || still.value.grant !== held.value.grant) return null;
    // Used up only now, so that nobody but the signer can spend a jti.
    if (!await store.create("jti", sha256(JSON.stringify([c.iss, c.jti])), {}, { expiresAt: (c.exp + 2 * SKEW + 1) * 1000 })) return null;
    return { held: still, claims: c };
  }

  const say = (text, isError) => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });
  /** Writes the outcome, unless there is one. Answers the outcome that counts. */
  async function settleRecord(key, result) {
    for (let n = 0; n < 20; n++) {
      const r = await store.get("approval", key);
      if (!r) return null;
      if (r.value.result) return r.value.result;
      if (await store.replace("approval", key, r.version, { what: r.value.what, result }, { expiresAt: now() + 25 * HOUR })) return result;
    }
    throw new Error("the record of an action is changing too often");
  }

  async function perform(held, claims, name, args, approval) {
    const action = actions.find(a => a.name === name);
    if (!action) return say("There is no such action.", true);
    const problem = Buffer.byteLength(JSON.stringify(args) ?? "") > 8192 ? "arguments: too large" : argumentProblem(action.inputSchema, args);
    if (problem) return say(`The action was not run. ${problem}.`, true);
    try {
      const said = await action.run(args, { account: held.value.account, handle: held.value.handle, approvalId: claims.approval_id, approval });
      const text = typeof said === "string" ? said : "Done.";
      return say(Buffer.byteLength(JSON.stringify(text)) > MAX ? "Done. The answer was too long to send." : text);
    } catch (e) { if (e instanceof ActionRefused) return say(e.message, true); throw e; }
  }

  /** One HTTP request. Answers { status, value, headers }. body: the exact bytes that arrived. */
  async function answer({ method, headers, body }) {
    let m; try { m = JSON.parse(body.toString("utf8")); } catch { /* answered below, to those who may ask */ }
    if (!isObject(m)) m = {};
    const who = await authenticate(headers.authorization, method, body, m.method);
    if (!who) return { status: 401, headers: { "www-authenticate": headers.authorization ? 'Bearer error="invalid_token"' : "Bearer" } };

    const id = ["string", "number"].includes(typeof m.id) ? m.id : null;
    const reply = result => ({ status: 200, value: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } } });
    const refuse = (status, code, message, data) => ({ status, value: { jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } } });
    if (id === null || m.jsonrpc !== "2.0" || typeof m.method !== "string") return refuse(400, -32600, "Not a request");
    // The headers must repeat the signed body. From here on only the body counts (8.1).
    const meta = m.params?._meta, version = meta?.[`${META}protocolVersion`];
    if (typeof version !== "string" || !isObject(meta[`${META}clientCapabilities`])) return refuse(400, -32602, "Missing _meta fields");
    if (headers["mcp-protocol-version"] !== version || headers["mcp-method"] !== m.method || (m.method === "tools/call" && headers["mcp-name"] !== m.params.name)) return refuse(400, -32020, "Header mismatch");
    if (version !== MCP) return refuse(400, -32022, "Unsupported protocol version", { supported: [MCP], requested: version });
    if (m.method === "server/discover") return reply({ supportedVersions: [MCP], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") return reply({ tools, ttlMs: 0, cacheScope: "private" });
    if (m.method !== "tools/call") return refuse(404, -32601, "Method not found");

    // One execution for each (iss, sub, approval_id): whoever creates the record runs the action (8.3).
    const { held, claims } = who, name = m.params.name, args = m.params.arguments ?? {};
    if (deeper(args, 16)) return reply(say("The action was not run. arguments: too many levels.", true)); // no definition here allows it
    // Before anything runs or is answered from the record (0001, section 7). No fallback to the call token alone.
    let approval = "provider_statement";
    if (proofs && (proofs === "required" || held.value.approvalKey)) {
      try {
        verifyApprovalProof({ key: held.value.approvalKey, issuer: held.value.iss, clientId, sub: held.value.sub, approvalId: claims.approval_id, params: m.params, tool: tools.find(t => t.name === name), now: now() });
        approval = "webauthn-1";
      } catch (e) {
        onError(e, `approval proof of ${name}`);
        return refuse(403, 40301, "The owner's approval could not be checked", { reason: "approval_proof" });
      }
    }
    const key = sha256(JSON.stringify([claims.iss, claims.sub, claims.approval_id])), what = sha256(stable([name, args]));
    const busy = () => refuse(409, 40902, "The first request is still running", { reason: "approval_in_progress" });
    const first = await store.create("approval", key, { what, name, args, account: held.value.account, since: now() }, { at: now() + 10 * 60_000 }); // no expiry until it is settled
    if (!first) {
      const before = await store.get("approval", key);
      if (before && before.value.what !== what) return refuse(409, 40901, "This approval_id was used for another call", { reason: "approval_conflict" });
      return before?.value.result ? reply(before.value.result) : busy();
    }
    // Not tied to the connection: if the provider hangs up, the action goes on and its result is kept.
    const work = perform(held, claims, name, args, approval).then(result => settleRecord(key, result));
    let timer; const late = new Promise(done => { timer = setTimeout(done, patience); });
    try {
      const result = await Promise.race([work, late]);
      if (result) return reply(result);
      work.catch(e => onError(e, `action ${name}`));
      return busy();
    } catch (e) {
      // It may have taken effect or not. The record stays in progress, so nothing runs it again (8.3).
      onError(e, `action ${name}`);
      return { status: 500, value: { jsonrpc: "2.0", id, error: { code: -32603, message: "The outcome is unknown" } } };
    } finally { clearTimeout(timer); }
  }

  /** What is wrong with a call of an action of this site, or null. The provider checks the same. */
  function problemOf(name, args) {
    const action = actions.find(a => a.name === name); if (!action) return "There is no such action";
    // It is sent as JSON, so it must already be what JSON makes of it.
    let sent; try { if (!deeper(args, 16)) sent = JSON.parse(JSON.stringify(args)); } catch { /* it is not JSON */ }
    return sent === undefined || stable(sent) !== stable(args) ? "arguments: only plain JSON values" : Buffer.byteLength(JSON.stringify(sent)) > 8192 ? "arguments: too large" : argumentProblem(action.inputSchema, sent);
  }

  return {
    answer, problemOf,
    /** Actions that began over 10 minutes ago and have no result: your code threw, or the process stopped. Look, then settle(). */
    async unsettled(limit = 100) { return (await store.due("approval", now(), limit)).map(({ id, value: v }) => ({ id, name: v.name, args: v.args, account: v.account, since: v.since })); },
    /** Records what happened. A late repeat of the provider gets this text; nothing runs again. */
    async settle(id, text, { isError = false } = {}) { return !!await settleRecord(id, say(String(text), isError)); },
  };
}
