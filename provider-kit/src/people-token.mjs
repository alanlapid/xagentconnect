// People (proposal 0015, sections 6, 8, 9 and 12): the token and body of a request, what the receiver checks and in which
// order, what the sender does with the answer, the signed file of contacts, and the identifiers that a model may see.
import { createHash } from "node:crypto";
import { isHandle, normalizeHandle } from "./handle.mjs";
import { parseIJson } from "./i-json.mjs";
import { decodeJwt, random, signJwt, verifiedBy } from "./jose.mjs";
import { isIssuer, PEOPLE } from "./people-find.mjs";

export const TOKEN_TYPE = "agent-people+jwt", FILE_TYPE = "agent-people-contacts+jwt", FILE_FORMAT = "agent-people-contacts-1", MAX_BODY = 64 * 1024;
export const REASONS = ["we_know_each_other", "introduced", "work", "other"], CATEGORIES = ["spam", "fraud", "harassment", "threat", "impersonation", "illegal", "other"];
const ID = /^[A-Za-z0-9_-]{22,64}$/, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), isId = v => typeof v === "string" && ID.test(v);
const isAddress = v => typeof v === "string" && v.length <= 318 && isHandle(v), isPlain = v => v === undefined || (typeof v === "string" && /^text\/plain[ \t]*(;|$)/i.test(v)), sha = bytes => createHash("sha256").update(bytes).digest("base64url"), list = v => Array.isArray(v) ? v : [];

// --- to send ------------------------------------------------------------------------------------------------------
/** The bytes of a request. They stay the same in every attempt. text: only for a message. */
export const writeBody = ({ messageId, contact, kind, from, to, text, ...more }) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId, contextId: contact, role: "ROLE_USER",
  parts: [kind === "message" ? { text } : { data: {} }], extensions: [PEOPLE], metadata: { [PEOPLE]: { kind, from, to, ...more } } } } });
/** A token for one attempt. */
export const writeToken = (signer, { issuer, to, inbox, body, now }) => signJwt(signer, TOKEN_TYPE, { iss: issuer, aud: to, iat: now, exp: now + 60, jti: random(18), htm: "POST", htu: inbox, body_sha256: sha(body) });
export const HEADERS = { "content-type": "application/json", accept: "application/json", "a2a-version": "1.0", "a2a-extensions": PEOPLE };

/** What the sender does with an answer (section 12): { does: "stop" | "repeat" | "repeat_once", received, code, reason }. */
export function readAnswer({ messageId, status, contentType, body, attempts401 = 0 }) {
  if (status === 401) return { does: attempts401 ? "stop" : "repeat_once" };
  if ([403, 413, 415].includes(status)) return { does: "stop" };
  if (status !== 200 || !/^application\/json *(;|$)/i.test(contentType ?? "")) return { does: "repeat" };
  let a; try { a = JSON.parse(body); } catch { return { does: "repeat" }; }
  if (a?.jsonrpc !== "2.0") return { does: "repeat" };
  if (isObject(a.error) && a.result === undefined && Object.hasOwn(MESSAGES, String(a.error.code))) return { does: "stop", code: a.error.code, reason: list(a.error.data).find(d => d?.domain === PEOPLE)?.reason };
  return a.error === undefined && list(a.result?.message?.parts)[0]?.data?.received === messageId ? { does: "stop", received: true } : { does: "repeat" };
}

// --- to receive ---------------------------------------------------------------------------------------------------
const PUSH = /^(Create|Set|Get|Delete|List)TaskPushNotificationConfigs?$/, OTHERS = ["SendStreamingMessage", "ListTasks", "CancelTask", "SubscribeToTask", "GetExtendedAgentCard"];

/** What `params` says, or null if it does not have the shape of section 6.2. Only what the text names comes out. */
export function readRequest(params) {
  const m = params?.message, x = m?.metadata?.[PEOPLE], parts = m?.parts; if (!isObject(params) || !isObject(m) || !isObject(x) || params.tenant !== undefined || m.taskId !== undefined) return null;
  if (!isId(m.messageId) || !isId(m.contextId) || m.role !== "ROLE_USER" || !list(m.extensions).includes(PEOPLE) || !Array.isArray(parts) || parts.length !== 1 || !isObject(parts[0]) || !isAddress(x.from) || !isAddress(x.to)) return null;
  const [part] = parts, only = k => ["text", "data", "raw", "url"].every(y => (part[y] !== undefined) === (y === k)), out = { kind: x.kind, from: x.from, to: x.to };
  if (x.kind === "message") {
    if (!only("text") || !isPlain(part.mediaType) || typeof part.text !== "string" || !part.text || [...part.text].length > 4000 || typeof x.ai_generated !== "boolean" || (x.in_reply_to !== undefined && !isId(x.in_reply_to))) return null;
    Object.assign(out, { text: part.text, ai_generated: x.ai_generated, ...(x.in_reply_to === undefined ? {} : { in_reply_to: x.in_reply_to }) });
  } else if (!only("data") || !isObject(part.data) || Object.keys(part.data).length) return null;
  if (x.kind === "knock") { if (!REASONS.includes(x.reason)) return null; out.reason = x.reason; }
  else if (x.kind === "moved") { if (!isAddress(x.old_address) || !isAddress(x.new_address) || !isIssuer(x.new_issuer)) return null; Object.assign(out, { old_address: x.old_address, new_address: x.new_address, new_issuer: x.new_issuer }); }
  else if (x.kind === "report") { if (!CATEGORIES.includes(x.category) || (x.about !== undefined && !(Array.isArray(x.about) && x.about.length <= 20 && x.about.every(isId)))) return null; Object.assign(out, { category: x.category, ...(x.about ? { about: x.about } : {}) }); }
  else if (!["message", "accept", "end"].includes(x.kind)) return null;
  return { messageId: m.messageId, contextId: m.contextId, out };
}

/**
 * Section 6.3, in its order. bytes: the body, or null if it is over 64 KB. header(name). It knows nothing about people.
 * own: { issuer, inbox }. ask:
 *   limited(iss)            true if it, or its domain, is past its limits. Before any fetch
 *   keys(iss, kid)          its signing keys now, null if they are out of reach
 *   firstUse(iss, jti, exp) false if this jti was used
 *   counted(iss)            a request with a good signature: false if that is one too many
 *   refused(iss)            the whole provider is refused
 *   issuerOf(host, iss, again) the issuer that a host names, undefined for none, null if out of reach
 *   seen(iss, messageId)    { body_sha256, answer } of a request before, or nothing
 * Answers { status }, with `error` { code, reason, id }, or `repeat` (the answer of before), or `request` that is new.
 */
export async function checkRequest({ header, bytes, now }, own, ask) {
  if (bytes === null || bytes.length > MAX_BODY) return { status: 413 };
  if (!/^application\/json *(;|$)/i.test(header("content-type") ?? "")) return { status: 415 };
  // 1. The token: first what needs no network.
  const token = /^Bearer +([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(header("authorization") ?? "")?.[1], no = { status: 401 }; if (!token || token.length > 8192) return no;
  let t; try { t = decodeJwt(token); } catch { return no; } const { header: h, claims: c } = t, body_sha256 = sha(bytes);
  if (h.typ !== TOKEN_TYPE || h.alg !== "ES256" || h.crit !== undefined || typeof h.kid !== "string" || !isIssuer(c.iss) || c.aud !== own.issuer || c.htm !== "POST" || c.htu !== own.inbox || c.body_sha256 !== body_sha256) return no;
  if (!Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp) || c.exp <= c.iat || c.exp - c.iat > 60 || c.iat > now + 30 || c.exp < now - 30 || typeof c.jti !== "string" || !c.jti || c.jti.length > 200) return no;
  const { iss } = c; if (await ask.limited(iss)) return { status: 429 };
  const keys = await ask.keys(iss, h.kid); if (keys === null) return { status: 503 };
  if (!verifiedBy(token, keys) || !await ask.firstUse(iss, c.jti, c.exp)) return no;
  // 2. The provider.
  if (await ask.refused(iss)) return { status: 403 }; if (!await ask.counted(iss)) return { status: 429 };
  // 3. The request.
  let text, r, broken = false; try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); r = JSON.parse(text); } catch { broken = true; } // read loosely, the text shown would not be the one that was signed
  const id = ["string", "number"].includes(typeof r?.id) ? r.id : null, fail = (code, reason) => ({ status: 200, iss, error: { code, id, ...(reason ? { reason } : {}) } });
  if (header("a2a-version")?.trim() !== "1.0") return fail(-32009);
  if (!(header("a2a-extensions") ?? "").split(",").some(x => x.trim() === PEOPLE)) return fail(-32008);
  if (broken) return fail(-32700); if (!isObject(r) || r.jsonrpc !== "2.0" || id === null || typeof r.method !== "string") return fail(-32600);
  if (r.method !== "SendMessage") return fail(r.method === "GetTask" ? -32001 : PUSH.test(r.method) ? -32003 : OTHERS.includes(r.method) ? -32004 : -32601);
  let strict; try { strict = parseIJson(text); } catch { return fail(-32602, "MALFORMED"); }
  const read = readRequest(strict.params); if (!read) return fail(-32602, "MALFORMED");
  // 4. The sender. The person may have just moved, so a copy that says no is read once more.
  const { host } = normalizeHandle(read.out.from); let names = await ask.issuerOf(host, iss, false); if (names !== null && names !== iss) names = await ask.issuerOf(host, iss, true);
  if (names === null) return { status: 503 }; if (names !== iss) return fail(-32602, "SENDER_NOT_YOURS");
  // 5. A repeat.
  const before = await ask.seen(iss, read.messageId); if (before) return before.body_sha256 === body_sha256 ? { status: 200, iss, id, repeat: before, request: read } : fail(-32602, "MESSAGE_ID_REUSED");
  return { status: 200, iss, id, request: read, body_sha256, token, key: keys.find(k => k.kid === h.kid), keys };
}
export const MESSAGES = { "-32700": "Parse error", "-32600": "Invalid request", "-32601": "Method not found", "-32602": "Invalid params", "-32001": "Task not found", "-32003": "Push notifications are not supported", "-32004": "This operation is not supported", "-32008": "Extension support required", "-32009": "Version not supported" };
export const errorBody = ({ code, reason, id }) => ({ jsonrpc: "2.0", id, error: { code, message: MESSAGES[code], ...(reason ? { data: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, domain: PEOPLE }] } : {}) } });
export const receivedBody = (id, { messageId, contextId }, answer) => ({ jsonrpc: "2.0", id, result: { message: { messageId: answer, contextId, role: "ROLE_AGENT", parts: [{ data: { received: messageId } }], extensions: [PEOPLE] } } });

// --- the file of contacts (section 9) -----------------------------------------------------------------------------
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, isHost = v => typeof v === "string" && !v.includes("@") && isAddress(v);
/**
 * May the provider of this person take the file? issuerOf(host) and keysOf(issuer) as now. Answers its payload, or null.
 * A file whose signer or host is out of reach throws, so that the person can try again.
 */
export async function readFile(jws, { person, issuer, now, issuerOf, keysOf }) {
  let t; try { t = decodeJwt(jws); } catch { return null; } const { header: h, claims: f } = t;
  if (h.typ !== FILE_TYPE || h.alg !== "ES256" || h.crit !== undefined || f.format !== FILE_FORMAT || f.new_address !== person || f.new_issuer !== issuer || !isAddress(f.old_address) || !isIssuer(f.old_issuer) || f.old_issuer === issuer || !DATE.test(f.made_at)) return null;
  const made = Date.parse(f.made_at) / 1000; if (!(made <= now + 30 && now - made <= 30 * 24 * 3600)) return null;
  const { contacts, blocked = [], blocked_hosts: hosts = [] } = f; if (!Array.isArray(contacts) || contacts.length > 2000 || !Array.isArray(blocked) || blocked.length > 5000 || !Array.isArray(hosts) || hosts.length > 1000 || !blocked.every(isAddress) || !hosts.every(isHost)) return null;
  if (!contacts.every(c => isObject(c) && isId(c.contact) && isAddress(c.address) && isIssuer(c.issuer) && DATE.test(c.since))) return null;
  const names = await issuerOf(normalizeHandle(f.old_address).host); if (names !== f.old_issuer && !(f.old_address === f.new_address && names === issuer)) return null;
  return verifiedBy(jws, await keysOf(f.old_issuer) ?? []) ? f : null;
}

/** What a model or a tool may get to refer to a message: the identifiers of this provider and members of closed lists (section 8). ids: { contacts, messages }, by the peer's own. */
export function localIds({ messageId, contextId, metadata }, ids) {
  const at = (o, k) => o !== undefined && Object.hasOwn(o, k) ? o[k] : undefined, x = metadata[PEOPLE], known = at(ids.messages, contextId), of = id => at(known, id) ?? null;
  return { contact: at(ids.contacts, contextId) ?? null, message: of(messageId), kind: x.kind, ...(x.in_reply_to === undefined ? {} : { in_reply_to: of(x.in_reply_to) }), ...(x.about === undefined ? {} : { about: x.about.map(of).filter(v => v !== null) }) };
}
