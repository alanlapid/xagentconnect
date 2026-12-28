/**
 * What public sources say about one domain. Each answer keeps its source, its address, the time and the terms of reuse.
 * No score and no verdict, and no list is copied. A run stores nothing; the web service keeps an answer for ten minutes.
 *
 * status: found | none (the source answered and has nothing) | unknown (it could not be asked or understood).
 * Only a clear "not there" is "none": a failure never reads as absence.
 */
import { safeFetch } from "../../conformance/lib/safe-fetch.mjs";
import { cleanDomain, within } from "./domain.mjs";

const MCP = "https://registry.modelcontextprotocol.io/v0.1/servers";
const DIRECTORY = "https://xagentconnect.com/directory/index.json";
const AGENT = "xagentconnect-lookup/0.1 (+https://xagentconnect.com)";
const SELF = "published by the domain itself; not checked by anybody else";

/** Text a stranger wrote, made safe for one line: no control, invisible or direction characters, and short. */
export const line = (value, max = 120) => typeof value === "string" ? [...value.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")].slice(0, max).join("") : undefined;
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => Array.isArray(v) ? v : [];

async function read(get, url, limit = 64 * 1024) {
  let res;
  try { res = await get(url, { limit, timeout: 8_000, headers: { "user-agent": AGENT, accept: "application/json" } }); }
  catch (e) { return { status: "unknown", why: line(e.code ?? "failed") }; }
  if (res.status === 404 || res.status === 410) return { status: "none" };
  if (res.status !== 200) return { status: "unknown", why: `HTTP ${Number(res.status)}` };
  if (!object(res.json)) return { status: "unknown", why: "the answer is not a JSON object" };
  return { status: "found", json: res.json };
}

/** A file under the domain's own /.well-known/. facts(json) answers the facts, or null if it is not that file. */
async function own(get, domain, id, name, path, facts) {
  const url = `https://${domain}${path}`, source = { id, name, kind: "self", url, terms: SELF };
  const got = await read(get, url);
  if (got.status !== "found") return { ...source, status: got.status, why: got.why };
  const f = facts(got.json, url);
  return f ? { ...source, status: "found", facts: f } : { ...source, status: "unknown", why: "the file does not have the expected members" };
}

async function mcp(get, domain) {
  const namespace = domain.split(".").reverse().join(".") + "/";
  const url = `${MCP}?search=${encodeURIComponent(namespace)}&version=latest&limit=100`;
  const proves = /^[^.]+\.github\.io$/.test(domain) ? "of the GitHub account" : "of the domain";
  const source = { id: "mcp-registry", name: "MCP Registry", kind: "registry", url, terms: `registry data is CC0 1.0; the registry proves control ${proves} for this namespace, not safety` };
  const got = await read(get, url, 1024 * 1024);
  // An empty search answers 200, so a 404 here means the address changed, not that nothing is listed.
  if (got.status !== "found" || !Array.isArray(got.json.servers)) return { ...source, status: "unknown", why: got.why ?? "unexpected answer" };
  const unread = got.json.servers.some((s) => typeof s?.server?.name !== "string");
  const servers = got.json.servers.filter((s) => typeof s?.server?.name === "string" && s.server.name.startsWith(namespace)).map((s) => ({
    name: line(s.server.name), version: line(s.server.version, 40),
    status: line(s._meta?.["io.modelcontextprotocol.registry/official"]?.status, 20),
  }));
  if (servers.length) return { ...source, status: "found", facts: { servers: servers.slice(0, 10), more: servers.length > 10 || Boolean(got.json.metadata?.nextCursor) } };
  if (unread) return { ...source, status: "unknown", why: "the answer has entries that cannot be read" };
  return got.json.metadata?.nextCursor ? { ...source, status: "unknown", why: "too many results to read" } : { ...source, status: "none" };
}

async function directory(get, domain) {
  const source = { id: "xac-directory", name: "xAgentConnect provider directory", kind: "directory", url: DIRECTORY, terms: "this project's own optional list; absence means nothing" };
  const got = await read(get, DIRECTORY, 1024 * 1024);
  // The index itself missing says nothing about the domain.
  if (got.status !== "found" || !Array.isArray(got.json.providers)) return { ...source, status: "unknown", why: got.why ?? (got.status === "none" ? "the index was not found" : "unexpected answer") };
  // One listing covers a provider and its subdomains: say which domain is the listed one.
  const entry = got.json.providers.find((p) => typeof p?.domain === "string" && within(domain, p.domain));
  if (entry) return { ...source, status: "found", facts: { listed_as: line(entry.domain, 253), name: line(entry.name, 40),
    status: line(entry.status, 20), last_checked: line(entry.last_checked, 30), failing_since: line(entry.failing_since, 30) } };
  return got.json.providers.every((p) => typeof p?.domain === "string") ? { ...source, status: "none" } : { ...source, status: "unknown", why: "the index has entries that cannot be read" };
}

/** Throws "not a public domain" before anything is requested. */
export async function lookup(input, { get = safeFetch, now = new Date() } = {}) {
  const domain = cleanDomain(input);
  if (!domain) throw new Error("not a public domain");
  const sources = await Promise.all([
    directory(get, domain),
    own(get, domain, "xac-provider", "xAgentConnect provider file", "/.well-known/xagentconnect-provider.json",
      (j) => j.domain === domain && line(j.name, 40) ? { name: line(j.name, 40), asksNotToBeListed: j.listed === false } : null),
    own(get, domain, "xac-site", "xAgentConnect site file (usual path only)", "/.well-known/agent-client/client.json",
      (j, url) => j.client_id === url && line(j.client_name) ? { name: line(j.client_name), takesActions: typeof j.agent_actions_mcp_url === "string" } : null),
    own(get, domain, "pap", "Personal Agent Protocol (poppy.json)", "/.well-known/poppy.json",
      (j) => line(j.protocol_version, 20) && object(j.organization) ? { protocol_version: line(j.protocol_version, 20) } : null),
    own(get, domain, "a2a", "A2A agent card", "/.well-known/agent-card.json",
      (j) => line(j.name) && Array.isArray(j.skills) ? { name: line(j.name), skills: j.skills.length, signed: list(j.signatures).length > 0 ? "has signatures, not verified here" : "no" } : null),
    own(get, domain, "web-bot-auth", "Web Bot Auth key directory", "/.well-known/http-message-signatures-directory",
      (j) => { const keys = list(j.keys).filter((k) => typeof k?.kty === "string").length; return keys ? { keys } : null; }),
    mcp(get, domain),
  ]);
  return { domain, checked_at: now.toISOString(), sources };
}
