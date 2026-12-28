// Looks for the door of a site (proposal 0012, a draft for v0.2): whoever has only the name of a site asks here whether it
// takes a person's agent, and where to send the person. It sends nothing about the person, follows no redirect, starts no
// connection, and gives back nothing that the site wrote but the versions: the address is built here from the host.
import { readFileSync } from "node:fs";
import { safeFetch } from "./safe-fetch.mjs";
import { parseStrict } from "./strict.mjs";
import { validate } from "./validate.mjs";

export const DOOR = "/.well-known/agent-client/door.json", CONNECT = "/.well-known/agent-client/connect", PAP = "/.well-known/poppy.json", EXTENSION = "xagentconnect.com/door";
const schema = JSON.parse(readFileSync(new URL("../../drafts/v0.2/schemas/door.schema.json", import.meta.url), "utf8"));
const DOOR_LIMIT = 5 * 1024, PAP_LIMIT = 64 * 1024, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const none = why => ({ state: "none", why }), wrong = why => ({ state: "error", why });

/** What is wrong with a door of this host, or undefined (section 3, and rule 1 of section 5). */
export function doorProblem(host, d) {
  if (validate(schema, d).length) return "it does not have the form of a door"; // no word of the file in the reason (rule 5)
  if (d.domain !== host) return "it names another host";
  const u = URL.canParse(d.client_id) ? new URL(d.client_id) : undefined;
  if (!u || u.href !== d.client_id || u.origin !== `https://${host}` || !u.pathname.startsWith("/.well-known/agent-client/") || u.username || u.password) return "its client_id is not one of this host, under /.well-known/agent-client/";
}
/** Rule 3: there is no file, there is an error, or the object that was served. */
function served({ status, type, text }, limit) {
  if ([404, 410].includes(status) || (status >= 300 && status < 400) || /^text\/html\b/i.test(type ?? "")) return none("there is no file");
  if (status !== 200) return wrong(`it answers ${status}`);
  if (!/^application\/json\b/i.test(type ?? "")) return wrong("it is not application/json");
  if (Buffer.byteLength(text) > limit) return wrong("it is too large");
  try { return { json: parseStrict(text) }; } catch { return wrong("it is not a JSON object with each member once"); }
}
/** An answer to a GET of the file at this host: { state: "door", versions }, { state: "none" } or { state: "error" }, with why. */
export function readDoor(host, answer) {
  const { json, ...r } = served(answer, DOOR_LIMIT); if (!json) return r;
  const bad = doorProblem(host, json); return bad ? wrong(bad) : { state: "door", versions: json.profile_versions };
}
/** The same of the PAP file: the door is an extension, and organization.domain takes the place of domain. */
export function readPap(host, answer) {
  const { json, ...r } = served(answer, PAP_LIMIT); if (!json) return r;
  const list = isObject(json.extensions) && Object.hasOwn(json.extensions, EXTENSION) ? json.extensions[EXTENSION] : undefined;
  if (list === undefined) return none("the PAP file has no door"); if (!Array.isArray(list)) return wrong("the extension is not a list");
  const d = list.find(x => isObject(x) && x.version === "1"); if (!d) return wrong("the extension has no door of version 1");
  const bad = doorProblem(host, { ...d, domain: json.organization?.domain }); return bad ? wrong(bad) : { state: "door", versions: d.profile_versions };
}

/** The host that the person said, as a URL writes it. Throws if it is more than a host, with a port if it has one. */
export function hostOf(said) {
  const text = String(said).trim(), u = URL.canParse(`https://${text}`) ? new URL(`https://${text}`) : undefined;
  if (!u || !u.hostname || /[/\\?#@\s]/.test(text)) throw new Error("say the name of the site, such as shop.example"); return u.host;
}
/** Section 3.1: the host, and then the same with www. or without it. No other. */
export const hostsFor = host => [host, host.startsWith("www.") ? host.slice(4) : `www.${host}`];

/**
 * said: the host that the person said. versions: those that the person's provider speaks. fetch: safeFetch, or something
 * that keeps the same rules (v0.1, 10.1). Answers
 *   { state: "door", host, address, versions, speaks, tried }   show the person `host`, and give them `address`. speaks: is
 *       there a version in common? Without one the page opens, and no connection starts. A door is no sign that a site is safe
 *   { state: "none" | "error", host, why, tried }               nothing to give. tried: the addresses that were asked
 */
export async function findDoor(said, { versions = ["0.1"], fetch = safeFetch, timeout = 5000 } = {}) {
  const tried = [];
  /** One place. A name that does not exist has no file, and anything else that fails is an error. */
  const ask = async (host, path, read, limit) => {
    const url = `https://${host}${path}`; tried.push(url);
    try { // A page where a file was asked for is no file (0012, 5), however large: it is not read to its end. What is read as a file is held to `limit` below.
      const page = headers => /^\s*text\/html/i.test(headers.get("content-type") ?? "");
      const r = await fetch(url, { headers: { accept: "application/json" }, timeout, limit: Math.max(limit, 256 * 1024), onText: (_, headers) => page(headers) }); return read(host, { status: r.status, type: r.headers.get("content-type"), text: r.text }); }
    catch (e) { return (e.code ?? e.cause?.code) === "ENOTFOUND" ? none("the host does not exist") : wrong(["not_public", "not_https", "too_large", "timeout"].includes(e.code) ? e.message : "it could not be reached"); }
  };
  let last; const first = hostOf(said);
  for (const host of hostsFor(first)) for (const [path, read, limit] of [[DOOR, readDoor, DOOR_LIMIT], [PAP, readPap, PAP_LIMIT]]) {
    last = await ask(host, path, read, limit);
    if (last.state === "door") return { state: "door", host, address: `https://${host}${CONNECT}`, versions: last.versions, speaks: last.versions.some(v => versions.includes(v)), tried };
    if (last.state === "error") return { ...last, host, tried };
  }
  return { state: "none", host: first, why: "this site publishes no door", tried };
}
