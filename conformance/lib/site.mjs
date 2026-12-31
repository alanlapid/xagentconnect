// Checks of a website: its client metadata, and its MCP server with and without a test connection.
import { generateKeyPairSync } from "node:crypto";
import { signJwt, signingKeys, sha256, randomUUID, randomName, randomToken } from "./jwt.mjs";
import { challenge, noPrivate, publicEs256 } from "./keys.mjs";
import { commonToolProblems } from "./common-schema.mjs";
import { context, schema } from "./context.mjs";
import { validate } from "./validate.mjs";
import { checkDecisions, checkRetired, ownAddress, sameKey } from "./case-checks.mjs";
import { approvalProof, keyProblem, PROOF } from "./approval-proof.mjs";
import { checkDoor, checkEventFaults, checkHolds, checkProofFaults, checkProofRequired, checkStranger, drafts, ENDED, FAULTS, RING, STANDING } from "./module-checks.mjs";
import { checkModule, checkTeam, EVENTS_03, MODULES, mostOf, optedIn, published } from "./v03-checks.mjs";
import { checkMember, CLAIM } from "./v03-change.mjs";

const sleep = ms => new Promise(done => setTimeout(done, ms));
/** The site answered 429 to a request again and again: its limit, not a fault. waited: every wait was kept in full, the
 *  ones it asked for with Retry-After, or this run's own (1, 2 and 4 seconds) where it named none. */
class Limited extends Error { constructor(answer, waited) { super("429"); Object.assign(this, { answer, waited }); } }

/** Levels of nested objects and arrays. */
const depth = (v, limit = 17) => v === null || typeof v !== "object" ? 0 : limit === 0 ? 1 : 1 + Math.max(0, ...Object.values(v).map(x => depth(x, limit - 1)));

// Where a schema holds other schemas (JSON Schema 2020-12, and the older names that validators still read). Everything
// else is data: what const, default, enum or examples hold is never a schema, whatever its members are called.
const ONE = ["additionalProperties", "items", "contains", "not", "if", "then", "else", "propertyNames", "unevaluatedItems", "unevaluatedProperties", "contentSchema", "additionalItems"];
const LISTS = ["allOf", "anyOf", "oneOf", "prefixItems", "items"], NAMED = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas", "dependencies"];
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const subschemas = node => [...ONE.map(k => node[k]), ...LISTS.flatMap(k => Array.isArray(node[k]) ? node[k] : []), ...NAMED.flatMap(k => isObject(node[k]) ? Object.values(node[k]) : [])].filter(isObject);
const ROOT = "https://schema.invalid/root", STEPS = 50_000;

/** The references of one tool schema (8.1). cycle: a $ref or $dynamicRef leads back to a schema that is being expanded.
 *  external: one names a document that the schema does not hold.
 *  A reference is resolved as JSON Schema does: against the $id of the schema resource it is in, so that an embedded
 *  resource has its own anchors and its own JSON Pointers; with its fragment percent-decoded; and, for a $dynamicRef that
 *  lands on a $dynamicAnchor, to the outermost resource on the way that has that name. A reference that cannot be read
 *  (a broken percent escape, a name that nothing carries) leads nowhere, so it is no cycle. */
function references(root) {
  const base = new Map(), resources = new Map([[ROOT, root]]), anchors = new Map(), dynamic = new Map(), refs = [];
  const resolve = (ref, from) => {
    const cut = ref.indexOf("#"), path = cut < 0 ? ref : ref.slice(0, cut); let uri = from, fragment;
    if (path !== "") try { const u = new URL(path, from); u.hash = ""; uri = u.href; } catch { return { external: true }; }
    try { fragment = decodeURIComponent(cut < 0 ? "" : ref.slice(cut + 1)); } catch { return {}; }
    return resources.has(uri) ? { uri, fragment } : { external: path !== "" };
  };
  const index = (node, from) => {
    if (base.has(node)) return;
    if (typeof node.$id === "string") try { const u = new URL(node.$id, from); u.hash = ""; from = u.href; if (!resources.has(from)) resources.set(from, node); } catch { /* an $id that is no URI names nothing */ }
    base.set(node, from);
    for (const name of [node.$anchor, node.$dynamicAnchor]) if (typeof name === "string" && !anchors.has(`${from}#${name}`)) anchors.set(`${from}#${name}`, node);
    if (typeof node.$dynamicAnchor === "string") dynamic.set(node.$dynamicAnchor, [...(dynamic.get(node.$dynamicAnchor) ?? []), node]);
    for (const k of ["$ref", "$dynamicRef"]) if (typeof node[k] === "string") refs.push([node[k], from]);
    for (const child of subschemas(node)) index(child, from);
  };
  const pointer = (from, text) => text.split("/").slice(1).reduce((v, k) => { k = k.replace(/~1/g, "/").replace(/~0/g, "~"); return v !== null && typeof v === "object" && Object.hasOwn(v, k) ? v[k] : undefined; }, from);
  /** The schema a reference names by itself, and the resource it is in. */
  const target = (ref, from) => {
    const { uri, fragment } = resolve(ref, from); if (uri === undefined) return {};
    const node = fragment === "" ? resources.get(uri) : fragment.startsWith("/") ? pointer(resources.get(uri), fragment) : anchors.get(`${uri}#${fragment}`);
    return isObject(node) ? { node, uri, name: fragment } : {};
  };
  function cycle(precise) {
    const done = new Map(), open = new Set(); let steps = 0;
    const walk = (node, from, scope) => {
      from = base.get(node) ?? from;
      if (precise && !scope.includes(from)) scope = [...scope, from];
      const key = precise && dynamic.size ? scope.join(" ") : "";
      if (done.get(node)?.has(key)) return false;
      if (open.has(node)) return true;
      if (++steps > STEPS) throw new RangeError("too many steps");
      open.add(node);
      const next = [], plain = typeof node.$ref === "string" ? target(node.$ref, from) : {}, moving = typeof node.$dynamicRef === "string" ? target(node.$dynamicRef, from) : {};
      if (plain.node) next.push(plain);
      if (moving.node && moving.node.$dynamicAnchor === moving.name) {
        const named = dynamic.get(moving.name) ?? [];
        // In the order of the way here, the first resource that carries the name. Without that order, every schema that carries it.
        if (precise) next.push({ node: scope.map(uri => anchors.get(`${uri}#${moving.name}`)).find(n => named.includes(n)) ?? moving.node, uri: moving.uri });
        else next.push(...named.map(n => ({ node: n, uri: moving.uri })));
      } else if (moving.node) next.push(moving);
      const found = next.some(t => walk(t.node, t.uri, scope)) || subschemas(node).some(child => walk(child, from, scope));
      open.delete(node); done.set(node, (done.get(node) ?? new Set()).add(key));
      return found;
    };
    return walk(root, ROOT, []);
  }
  if (!isObject(root)) return { cycle: false, external: false };
  index(root, ROOT);
  let found; try { found = cycle(true); } catch { found = cycle(false); } // a schema with very many ways through it: the plain rule, which ends
  return { cycle: found, external: refs.some(([ref, from]) => resolve(ref, from).external === true) };
}
/** Reads the references of each tool whose schema is within the depth limit; a deeper one is reported for its depth. */
const referencesOf = tools => tools.filter(t => depth(t?.inputSchema) <= 16).map(t => { try { return references(t.inputSchema); } catch { return { cycle: false, external: false }; } });

const EVENTS = { "urn:agent-handle:event:connection-revoked": "0003", "urn:agent-handle:event:standing-permission-terminated": "0002", "urn:agent-handle:event:task-updated": "0009", ...EVENTS_03 };
/** The one address for what a provider tells a site: proposals 0002, 0003 and 0009, modules of v0.2, and 0014 and 0016, drafts for v0.3. The document is read, and one event that nobody known signed is sent to the address. */
async function events(c, m, u, keyed) {
  const at = m.agent_events_url, takes = m.agent_events_accepted, old = m.agent_revocation_url;
  if (old !== undefined && c.ok("0003", "agent_revocation_url is an https address of the client_id origin in its normal form, without query, fragment or credentials", ownAddress(old, u), old)) {
    c.ok("0003", "a site that takes revocation notices uses private_key_jwt", keyed, "private_key_jwt not listed");
    await checkStranger(c, "agent_revocation_url", old, ENDED, m.client_id);
  }
  if (at === undefined && takes === undefined) return;
  const here = c.ok("0009", "agent_events_url is an https address of the client_id origin in its normal form, without query, fragment or credentials", ownAddress(at, u), at);
  if (takes !== undefined) {
    if (!c.ok("0009", "agent_events_accepted is a list of event identifiers, each once", Array.isArray(takes) && takes.every(x => typeof x === "string" && x) && new Set(takes).size === takes.length, JSON.stringify(takes))) return;
    c.ok("0009", "agent_events_accepted names only events of the proposals", takes.every(x => Object.hasOwn(EVENTS, x)), takes.filter(x => !Object.hasOwn(EVENTS, x)).join(" "), "WARN");
    if (takes.includes(ENDED)) c.ok("0003", "a site that takes connection-revoked uses private_key_jwt", keyed, "private_key_jwt not listed");
  }
  // Without a list the address takes the event of 0002 (0009, section 3). The ring goes first: its answer is the one that says nothing.
  const known = (takes ?? [STANDING]).filter(x => Object.hasOwn(EVENTS, x)), kind = [RING, ...known].find(x => known.includes(x));
  if (here && kind) await checkStranger(c, "agent_events_url", at, kind, m.client_id);
  // Those of 0.3 answer with an error of their own section, so each of them is asked too.
  for (const x of known) if (here && x !== kind && Object.hasOwn(EVENTS_03, x)) await checkStranger(c, "agent_events_url", at, x, m.client_id);
  return here ? { at, kinds: known.filter(x => !Object.hasOwn(EVENTS_03, x)) } : undefined;
}

/** Proposal 0007, a module of v0.2: only for a site that publishes a playbook. It covers the document, not the moves. */
async function playbook(c, m, u, keyed) {
  const at = m.agent_playbook_url;
  if (at === undefined) return;
  const here = ownAddress(at, u);
  c.ok("0007", "agent_playbook_url has the client_id origin and is in its normal form, without query, fragment or credentials", here, at);
  c.ok("0007", "a site with a playbook uses private_key_jwt", keyed, "private_key_jwt not listed");
  if (!here) return;
  const doc = await c.document("0007", "playbook (200, no redirect)", at);
  if (!doc) return;
  c.ok("0007", "playbook is served as application/json", /^application\/json\b/i.test(doc.headers.get("content-type") ?? ""), doc.headers.get("content-type"));
  if (!c.ok("0007", "playbook is no larger than 16 KB", doc.size <= 16 * 1024, `${doc.size} bytes`)) return; // before the shape: its patterns are slow on a very long text
  c.shape("0007", "playbook has the shape of the draft schema", "../drafts/v0.2/schemas/playbook", doc.json);
  c.ok("0007", "playbook client_id equals the client_id", doc.json?.client_id === m.client_id, `got ${doc.json?.client_id}`);
  const keys = (Array.isArray(doc.json?.moves) ? doc.json.moves : []).filter(e => ["inform", "ask", "propose"].includes(e?.move) && typeof e.category === "string").map(e => `${e.move}:${e.category}`);
  c.ok("0007", "playbook has each move once for a category", new Set(keys).size === keys.length, keys.join(" "));
}

const NAMES = /:\/\/|@[\p{L}\d]|(?<![\p{L}\d.-])[\p{L}\d-]{2,}(\.[\p{L}\d-]{2,})*\.\p{L}{2,}(?![\p{L}\d])/u;
/** Proposal 0010, a module of v0.2: only for a site that publishes its rules. Answers the file, for what the list of tools says about it. */
async function rules(c, m, u, live) {
  const at = m.agent_rules_url;
  if (at === undefined) return;
  if (!c.ok("0010", "agent_rules_url has the client_id origin and is in its normal form, without query, fragment or credentials", ownAddress(at, u), at)) return;
  const doc = await c.document("0010", "rules file (200, no redirect)", at);
  if (!doc) return;
  c.ok("0010", "rules file is served as application/json", /^application\/json\b/i.test(doc.headers.get("content-type") ?? ""), doc.headers.get("content-type"));
  if (!c.ok("0010", "rules file is no larger than 32 KB", doc.size <= 32 * 1024, `${doc.size} bytes`)) return;
  if (!c.shape("0010", "rules file has the shape of the draft schema", "../drafts/v0.2/schemas/field-rules", doc.json)) return;
  const r = doc.json, twice = list => list.length !== new Set(list).size;
  c.ok("0010", "rules file nests at most 16 levels", depth(r) <= 16, "it is deeper");
  c.ok("0010", "rules file client_id equals the client_id", r.client_id === m.client_id, `got ${r.client_id}`);
  c.ok("0010", "each rule has an id of its own", !twice(r.rules.map(x => x.id)), r.rules.map(x => x.id).join(" "));
  c.ok("0010", "no rule is about an action for leaving", !r.rules.some(x => x.tools.some(t => r.exit_tools.includes(t))), r.exit_tools.join(" "));
  c.ok("0010", "a site whose rules can hold has an appeal_url", r.appeal_url !== undefined || !r.rules.some(x => x.then === "hold"), "no appeal_url");
  c.ok("0010", "exit_url and appeal_url have the client_id origin, without query or fragment", ownAddress(r.exit_url, u) && (r.appeal_url === undefined || ownAddress(r.appeal_url, u)), `${r.exit_url} ${r.appeal_url}`);
  const lists = v => v !== null && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [...(/provider|issuer|operator|(allow|deny|block)(ed)?_?list/i.test(k) ? [k] : []), ...lists(x)]) : [];
  c.ok("0010", "no member of the rules file tells providers apart", !lists(r).length, lists(r).join(" "));
  const named = r.rules.filter(x => NAMES.test(x.text)).map(x => x.id);
  c.ok("0010", "no rule seems to name a host or an address in its text", !named.length, `${named.join(" ")}: a rule is for everybody alike. It is only a look: "Node.js courses" has the form of a host too`, "WARN");
  // The rules that are already there wait for nobody: only a signature or a list can say that a rule was there before a fact.
  c.ok("0010", "an earlier version is listed for each change of the rules", r.rules_version === 1 || (r.earlier ?? []).length > 0, "rules_version is above 1, and earlier is empty: right only if the last change is over 90 days old", "WARN");
  for (const e of (r.earlier ?? []).slice(0, 5)) {
    if (!c.ok("0010", `version ${e.rules_version} of the rules has an address of this origin`, ownAddress(e.url, u) && e.rules_version < r.rules_version, e.url)) continue;
    try { const old = await c.request(e.url); c.ok("0010", `version ${e.rules_version} of the rules is still served, with the bytes of its hash`, old.status === 200 && sha256(old.text) === e.s256, `status ${old.status}`); }
    catch (x) { c.broke("0010", `version ${e.rules_version} of the rules is still served, with the bytes of its hash`, x); }
  }
  if (r.arbiter) c.ok("0010", "the arbiter has no key of the site or of one of its signers", !sameKey(r.arbiter.jwks.keys, [...live, ...(r.signers ?? []).flatMap(s => s.jwks.keys)]), "one is in both lists");
  if (r.arbiter) {
    c.ok("0010", "the arbiter's files_url has the origin of its id, without query, fragment or credentials", r.arbiter.files_url === undefined || ownAddress(r.arbiter.files_url, new URL(r.arbiter.id)), r.arbiter.files_url);
    // Only a look: an arbiter of the house can have any domain. One on that of the site is of the house for sure.
    const [a, b] = [r.arbiter.id, m.client_id].map(x => `.${new URL(x).hostname}`), kin = a.endsWith(b) || b.endsWith(a);
    c.ok("0010", "an arbiter on the domain of the site says what its interest is", !kin || r.arbiter.interest !== undefined, "no interest: an arbiter that belongs to the site has to say so (section 7)", "WARN");
  }
  // Asked without a cookie or a token, as somebody who has left would. What the page does with an appeal is not tried.
  for (const [name, url] of [["exit_url", r.exit_url], ["appeal_url", r.appeal_url]]) if (ownAddress(url, u)) {
    try { const p = await c.request(url); c.ok("0010", `${name} answers without a connection`, name === "appeal_url" ? p.status === 200 : p.status < 400 || p.status === 401, `status ${p.status}`, name === "appeal_url" ? "FAIL" : "WARN"); }
    catch (x) { c.broke("0010", `${name} answers without a connection`, x, name === "appeal_url" ? "FAIL" : "WARN"); }
  }
  if (r.appeal_url !== undefined && ownAddress(r.appeal_url, u)) await checkDecisions(c, "appeal_url", r.appeal_url);
  return r;
}
/** Proposal 0011, a module of v0.2: only for a site that says that it signs its moves. */
function messageProofs(c, m, keyed) {
  const v = m.agent_message_proofs; if (v === undefined) return;
  c.ok("0011", "agent_message_proofs is a list with message-1", Array.isArray(v) && v.every(x => typeof x === "string") && v.includes("message-1"), JSON.stringify(v));
  c.ok("0011", "a site that signs its messages uses private_key_jwt", keyed, "private_key_jwt not listed");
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
  let jwks; if (keyed) {
    jwks = m.jwks ?? (m.jwks_uri && (await c.document("5", "site jwks_uri", m.jwks_uri))?.json);
    c.ok("6.1", "site publishes a public ES256 key", publicEs256(jwks?.keys) && noPrivate(jwks?.keys), "no public P-256 key, or a private member");
  }

  const told = await events(c, m, u, keyed);
  drafts(c, m, "client-members", ["agent_approval_proof", "agent_standing_replies", "agent_execution_receipts"]);
  const modules = published(c, m, keyed);
  await playbook(c, m, u, keyed);
  // 0008, 4: a site that asks for data has a privacy notice. Nothing in the document says that a site asks, so this is a warning.
  if (m.policy_uri !== undefined) c.ok("0008", "policy_uri is an https address, as a provider needs it before it gives data", !validate(schema("../drafts/v0.3/schemas/data-client-members"), m).length, JSON.stringify(m.policy_uri), "WARN");
  checkMember(c, m, CLAIM); messageProofs(c, m, keyed); const live = Array.isArray(jwks?.keys) ? jwks.keys : [], field = await rules(c, m, u, live); await checkRetired(c, m.agent_retired_keys_url, { u, of: ["client_id", m.client_id], live });
  await checkDoor(c, u, field);

  const mcp = m.agent_actions_mcp_url;
  if (options.inboxOnly && mcp !== undefined) c.ok("8", "a site that is said to be inbox only publishes no agent_actions_mcp_url", false, "it publishes one, so --inbox-only has no effect: the actions are checked as usual", "WARN");
  if (mcp === undefined) {
    // Whoever named a test connection or a tool expects actions to be tested. None was: that is not a pass.
    if (options.connection || options.call) c.lacks("actions");
    c.skip("8", "actions", options.connection || options.call ? "no agent_actions_mcp_url in the document this run received, so --connection and --call were not used: no request went to an MCP server" : "no agent_actions_mcp_url (inbox only)"); return; }
  c.ok("5", "agent_actions_mcp_url has the client_id origin", origin(mcp) === u.origin, mcp);
  c.ok("5", "agent_actions_mcp_url has no query or fragment", !/[?#]/.test(mcp), mcp);
  c.ok("5", "a site with actions uses private_key_jwt", keyed, "private_key_jwt not listed");
  if (origin(mcp) !== u.origin) return;

  const conn = options.connection;
  const now = () => Math.floor(Date.now() / 1000);
  if (conn) c.ok("8.3", "the test connection has an ES256 key with a kid", signingKeys([{ ...conn.privateJwk, d: undefined }]).length === 1, "--connection needs privateJwk, a P-256 key with a kid");
  const body = (method, params = {}) => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "xac-check", version: "0.1" }, "io.modelcontextprotocol/clientCapabilities": {} } } });
  // A header given as undefined is left out of the request. A token given as a function is made anew for every attempt.
  // 429 says that the request was not run (8.5), and a site may limit this run's many requests: it is waited out and the
  // request repeated, three times. A site that still answers 429 ends the checks of its MCP server, and nothing fails for it.
  const patience = options.patience429 ?? 10_000;
  const post = async (raw, method, token, name, headers = {}) => {
    for (let n = 0, waited = true; ; n++) {
      const bearer = typeof token === "function" ? token() : token;
      const r = await c.request(mcp, { method: "POST", body: raw, headers: Object.fromEntries(Object.entries({
        "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": method,
        ...(name ? { "mcp-name": name } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers }).filter(([, v]) => v !== undefined)) }, 1);
      if (r.status !== 429) return r;
      const after = Number(r.headers.get("retry-after")), wait = after > 0 ? after * 1000 : r.headers.get("retry-after") === null ? 1000 * 2 ** n : Infinity; // a date is not read: it counts as longer than this run waits
      if (wait > patience) waited = false;
      if (n === 3) throw new Limited(r, waited);
      if (options.maxTime) options.maxTime += Math.min(wait, patience); // a wait that the site asked for is not the run taking too long
      await sleep(Math.min(wait, patience));
    }
  };
  const token = (raw, { claims = {}, header = {}, key } = {}) => signJwt(
    { typ: "agent-call+jwt", alg: "ES256", kid: conn.privateJwk.kid, ...header },
    { iss: conn.iss, aud: clientId, sub: conn.sub, iat: now(), exp: now() + 60, jti: randomUUID(), htm: "POST", htu: mcp, body_sha256: sha256(raw), ...claims },
    key ?? conn.privateJwk);
  // 7.4: every 401 of an MCP server carries the challenge, and names invalid_token if a token was sent.
  const quiet = []; let refusals = 0;
  const rejected = async (name, raw, method, tok, level, tool) => {
    try {
      const r = await post(raw, method, tok, tool); c.ok("8.3", name, r.status === 401, `status ${r.status}; expected 401`, level);
      if (r.status === 401 && tok) { refusals++; const h = r.headers.get("www-authenticate") ?? ""; if (!/\bBearer\b/i.test(h) || !/\berror\s*=\s*"?invalid_token\b/i.test(h)) quiet.push(name.replace(/^rejects /, "")); }
      return r;
    } catch (e) { if (e instanceof Limited) throw e; c.broke("8.3", name, e, level); }
  };
  try { await server(); }
  catch (e) {
    if (!(e instanceof Limited)) throw e;
    c.lacks("rate-limited"); c.skip("8.5", "the rest of the checks of the MCP server", "the site answered 429 four times to one request, also after waiting up to 10 s each time. That is allowed with or without Retry-After, and nothing failed for it: run the check again later, or raise the limit of the test deployment");
  } finally {
    if (refusals) c.ok("8.5", 'every 401 for a token that was sent carries WWW-Authenticate: Bearer with error="invalid_token"', !quiet.length, `missing after: ${quiet.slice(0, 5).join("; ")}${quiet.length > 5 ? `; and ${quiet.length - 5} more` : ""}`);
  }

  async function server() {
  const list = body("tools/list");
  const bare = await rejected("rejects a request with no token", list, "tools/list");
  if (bare?.status === 401) c.ok("8.5", "that 401 carries WWW-Authenticate", challenge(bare), "header missing");
  await rejected("rejects a token that is not a JWT", list, "tools/list", randomToken());
  const unsigned = `${Buffer.from('{"typ":"agent-call+jwt","alg":"none"}').toString("base64url")}.${Buffer.from("{}").toString("base64url")}.`;
  await rejected('rejects an unsigned token (alg "none")', list, "tools/list", unsigned);
  if (!conn) { c.lacks("connection"); c.skip("8.3", "call token verification", "pass --connection with a test key that your test deployment trusts"); return; }

  let tools; const holder = { field, live, clientId, iss: conn.iss, sub: conn.sub };
  try {
    const r = await post(list, "tools/list", () => token(list));
    if (!c.ok("8.3", "accepts a valid call token for tools/list", r.status === 200 && Array.isArray(r.json?.result?.tools), `status ${r.status}; later rejections would prove nothing`)) return;
    tools = r.json.result.tools;
    c.ok("8.1", "answers as application/json or text/event-stream", /^(application\/json|text\/event-stream)\b/i.test(r.headers.get("content-type") ?? ""), r.headers.get("content-type") ?? "no Content-Type");
    c.shape("8.1", "tools/list is an MCP 2026-07-28 result with at most 50 tools", "tools-list-response", r.json);
    checkHolds(c, r.json.result, holder);
    for (let page = r, n = 1; page.json?.result?.nextCursor !== undefined; n++) {
      if (!c.ok("8.1", `page ${n} of tools/list leads to another page`, n < 50 && tools.length <= 50, "more than 50 pages or 50 tools")) break;
      const raw = body("tools/list", { cursor: page.json.result.nextCursor });
      page = await post(raw, "tools/list", () => token(raw));
      if (!c.shape("8.1", `page ${n + 1} of tools/list is well formed`, "tools-list-response", page.json ?? {})) break;
      tools = tools.concat(page.json.result.tools);
    }
    c.ok("8.1", "at most 50 tools, each name once", tools.length <= 50 && new Set(tools.map(t => t.name)).size === tools.length, `${tools.length} tools`);
  } catch (e) { if (e instanceof Limited) throw e; c.broke("8.3", "accepts a valid call token for tools/list", e); return; }
  if (field) { const named = [...new Set([...field.exit_tools, ...field.rules.flatMap(r => r.tools)])], gone = named.filter(n => !tools.some(t => t.name === n)); c.ok("0010", "the rules file names only actions of tools/list", !gone.length, gone.join(" "), "WARN"); }
  c.ok("8.1", "tool schemas are at most 16 KB (providers ignore larger)", tools.every(t => Buffer.byteLength(JSON.stringify(t.inputSchema ?? {})) <= 16 * 1024), "a schema is larger");
  c.ok("8.1", "no tool uses x-mcp-header", !JSON.stringify(tools).includes('"x-mcp-header"'), "x-mcp-header present");
  optedIn(c, tools, field);
  const read = referencesOf(tools);
  c.ok("8.1", "no tool schema has an external $ref", !read.some(x => x.external), "a $ref or $dynamicRef names a document that the schema does not hold (providers do not fetch it)");
  c.ok("8.1", "tool schemas nest at most 16 levels", tools.every(t => depth(t.inputSchema) <= 16), "a schema is deeper (providers drop it)");
  const apart = commonToolProblems(tools);
  c.ok("0013", "every tool is in the common set that each provider of 0.2 takes", !apart.length, `${apart.slice(0, 5).map(x => `${typeof x.name === "string" ? `${x.name.slice(0, 64)}: ` : ""}${x.problem.slice(0, 200)}`).join("; ")}. Some providers will leave it out without a word (proposal 0013, section 9, a draft)`, "WARN");
  c.ok("8.1", "no tool schema has a recursive $ref", !read.some(x => x.cycle), "a $ref or $dynamicRef leads back to itself (providers drop the tool)");

  try {
    const ask = body("server/discover"), r = await post(ask, "server/discover", () => token(ask));
    c.ok("8.1", "server/discover lists MCP 2026-07-28 and the tools capability", r.status === 200 && !!r.json?.result?.supportedVersions?.includes?.("2026-07-28") && !!r.json.result.capabilities?.tools, `status ${r.status}`);
    const unknown = `${randomName(6)}/${randomName(4)}`, odd = body(unknown), none = await post(odd, unknown, () => token(odd));
    c.ok("8.5", "an unknown method is 404 with code -32601", none.status === 404 && none.json?.error?.code === -32601, `status ${none.status}, code ${none.json?.error?.code}`);
    for (const [name, headers] of [["Mcp-Method", { "mcp-method": "tools/call" }], ["MCP-Protocol-Version", { "mcp-protocol-version": "2025-11-25" }]]) {
      const bad = await post(list, "tools/list", () => token(list), undefined, headers);
      c.ok("8.1", `an ${name} header that contradicts the body is 400 with code -32020`, bad.status === 400 && bad.json?.error?.code === -32020, `status ${bad.status}, code ${bad.json?.error?.code}`);
      const none = await post(list, "tools/list", () => token(list), undefined, { [name.toLowerCase()]: undefined });
      c.ok("8.1", `a request without the ${name} header is 400 with code -32020`, none.status === 400 && none.json?.error?.code === -32020, `status ${none.status}, code ${none.json?.error?.code}`);
    }
  } catch (e) { if (e instanceof Limited) throw e; c.broke("8.1", "MCP 2026-07-28 basics", e); }

  const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  const cases = [
    ["rejects a signature from an untrusted key", { key: stranger }],
    ["rejects an unknown kid", { key: stranger, header: { kid: randomToken(9) } }],
    ["rejects a wrong typ", { header: { typ: "JWT" } }],
    // "typ and alg are as expected": a header that leaves one out, or that names another algorithm over a good ES256
    // signature, is not as expected. A site that compares them only when they are there, or not at all, accepts these.
    ["rejects a token without typ", { header: { typ: undefined } }],
    ["rejects a token whose alg is not ES256", { header: { alg: "HS256" } }],
    ["rejects a token without alg", { header: { alg: undefined } }],
    // The same key signs these for other uses: an event (0002, 0003, 0009), and what an agent asks of its provider (0005).
    ["rejects an event token as a call token", { header: { typ: "secevent+jwt" } }],
    ["rejects a request of an agent as a call token", { header: { typ: "agent-proposal-request+jwt" } }],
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
  // The 2 minutes above leave room for a site whose clock is not this machine's. This pair needs no such room: the two
  // tokens are 70 s apart and live 1 s, so a clock within 30 s of the one cannot be within 30 s of the other. The token
  // that is not yet valid goes first, so that time passing between the two requests cannot make a right site accept both.
  try {
    const n = now(), early = await post(list, "tools/list", token(list, { claims: { iat: n + 35, exp: n + 36 } })), late = await post(list, "tools/list", token(list, { claims: { iat: n - 36, exp: n - 35 } }));
    c.ok("8.3", "rejects a token that starts in 35 s or one that ended 35 s ago: no clock is within 30 s of both", !(early.status === 200 && late.status === 200), "both were accepted, so more than 30 s of clock difference is allowed");
  } catch (e) { if (e instanceof Limited) throw e; c.broke("8.3", "rejects a token that starts in 35 s or one that ended 35 s ago: no clock is within 30 s of both", e); }
  const once = token(list);
  try { await post(list, "tools/list", once); } catch (e) { if (e instanceof Limited) throw e; }
  await rejected("rejects a reused jti", list, "tools/list", once);

  for (const kind of told?.kinds ?? []) await checkEventFaults(c, told.at, kind, { clientId, iss: conn.iss, sub: conn.sub, key: conn.privateJwk });

  if (!options.call) { for (const x of modules) { c.lacks(x); c.skip(MODULES[x].section, `${MODULES[x].type} with the test connection`, "pass --call and --args: this run signs one for that action, and runs it once more"); } c.lacks("actions"); c.skip("8.3", "tools/call and approval_id", "pass --call and --args to run a real action on your test deployment"); return; }
  await calls(tools, holder);
  const shared = told && { conn, clientId, tool: tools.find(t => t.name === options.call), args: options.args ?? {}, at: told.at, live, stop: e => e instanceof Limited,
    call: ({ name, arguments: args, meta }, claims, typ) => { const j = JSON.parse(body("tools/call", { name, arguments: args })); Object.assign(j.params._meta, meta); const b = JSON.stringify(j); return post(b, "tools/call", () => token(b, { claims, header: { typ } }), name); } };
  if (told) for (const x of modules) await checkModule(c, x, shared);
  // Only after one delegation did all that it should: otherwise what several do would prove nothing.
  if (told && modules.includes("delegates") && c.results.some(r => r.id.startsWith("0014/an-end-that-arrives-before") && r.status === "PASS")) await checkTeam(c, { ...shared, tools, most: mostOf(m) });
  }

  /** An approved call, its proofs and its repeats. */
  async function calls(tools, holder) {
  const call = args => body("tools/call", { name: options.call, arguments: args });
  const raw = call(options.args ?? {});
  // Proposal 0001: a site that asks for the owner's proof gets one, if the test connection holds the key that it recorded.
  const wants = ["requested", "required"].includes(m.agent_approval_proof) ? m.agent_approval_proof : undefined, tool = tools.find(t => t.name === options.call);
  const cannot = wants && (keyProblem(conn.approvalKey) ?? (tool ? undefined : "tools/list has no action of the name in --call"));
  const about = args => ({ iss: conn.iss, aud: clientId, sub: conn.sub, tool, args });
  const withProof = (text, proof) => { const j = JSON.parse(text); j.params._meta[PROOF] = proof; return JSON.stringify(j); };
  /** The bytes of one approved call: with the owner's proof for these arguments, if the site takes one. */
  const approved = (args, approvalId) => { const b = call(args); return wants && !cannot ? withProof(b, approvalProof(conn.approvalKey, { ...about(args), approvalId })) : b; };
  await rejected("rejects tools/call without approval_id", raw, "tools/call", token(raw), "FAIL", options.call);
  // 8.1: the site compares Mcp-Name with the signed body before it acts. Each of these has an approval_id of its own, so a
  // site that runs one by mistake does not confuse the call below.
  for (const [what, name] of [["tools/call with another tool in Mcp-Name is 400 with code -32020", randomName()], ["tools/call without the Mcp-Name header is 400 with code -32020", undefined]]) {
    try { const id = randomUUID(), b = approved(options.args ?? {}, id), r = await post(b, "tools/call", () => token(b, { claims: { approval_id: id } }), name); c.ok("8.1", what, r.status === 400 && r.json?.error?.code === -32020, `status ${r.status}, code ${r.json?.error?.code}`); }
    catch (e) { if (e instanceof Limited) throw e; c.broke("8.1", what, e); }
  }
  let soft = false; // a refusal came as isError, which is also what an action that ran may answer
  if (wants === "required") {
    try { soft = await checkProofRequired(c, raw, b => post(b, "tools/call", () => token(b, { claims: { approval_id: randomUUID() } }), options.call)); } catch (e) { if (e instanceof Limited) throw e; c.broke("0001", "a site that requires the owner's proof refuses a call without one, and one with a false proof", e); }
    // Without the key a refusal is right, and is no fault: nothing more can be seen.
    if (cannot) { c.lacks("actions"); c.skip("8.3", "an approved tools/call and its repeat", `this site takes a call only with the owner's own proof (0001), which this run cannot make: ${cannot}`); return; }
  }
  if (wants && !cannot) {
    try { soft = await checkProofFaults(c, conn.approvalKey, about(options.args ?? {}), (proof, id) => { const b = withProof(raw, proof); return post(b, "tools/call", () => token(b, { claims: { approval_id: id } }), options.call); }, wants === "required" ? "FAIL" : "WARN") || soft; }
    catch (e) { if (e instanceof Limited) throw e; c.broke("0001", FAULTS, e); }
  }
  try {
    const approval = randomUUID();
    // A repeat sends the same bytes, with the same proof under a new call token (0001, 6.3).
    const right = approved(options.args ?? {}, approval);
    const send = b => post(b, "tools/call", () => token(b, { claims: { approval_id: approval } }), options.call);
    // A repeat of a finished call gets the stored result, and a call with other arguments gets a refusal. A 429 says
    // that the request was not run, and 8.5 sets no end to a limit and asks for no Retry-After: a site that keeps
    // answering 429 has shown neither, and broken no rule. If the run did not wait as long as the site asked, nothing is
    // known. If it did, one more tools/call is sent, with an approval_id of its own and a Mcp-Name that names no tool, so
    // that a conforming site runs nothing for it. Also 429: the site limits its calls, and the run is incomplete. Any
    // other answer: the site answers calls, and 429 is what it says to this approval_id alone, in place of the stored
    // result or of the refusal (8.3). That fails.
    const limitsCalls = async () => { const r = await c.request(mcp, { method: "POST", body: raw, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": randomName(),
      authorization: `Bearer ${token(raw, { claims: { approval_id: randomUUID() } })}` } }, 1); return r.status === 429 ? true : (other = r.status, false); };
    let other;
    const repeat = async b => { try { return await send(b); } catch (e) { if (e instanceof Limited && e.waited && !await limitsCalls()) return e.answer; throw e; } };
    const first = await send(right);
    // It asks for proofs, and has to refuse a call without one if the provider gave it a key. This run cannot tell.
    if (wants === "requested" && cannot && first.status === 403) { c.lacks("actions"); c.skip("8.3", "an approved tools/call and its repeat", `status 403 to a call without the owner's proof. That is right if the provider gave this site a key for the connection (0001), and this run cannot make a proof: ${cannot}`); return; }
    if (!c.ok("8.3", "accepts an approved tools/call", first.status === 200 && first.json?.result, `status ${first.status}${wants && !cannot ? ". It carried an owner's proof signed with the approvalKey of --connection: that has to be the key that the site recorded when this connection was made" : ""}`)) return;
    if (soft && first.json.result.isError) { c.lacks("actions"); c.skip("0001", "what the site refuses without a right proof", "the right call was answered with isError too, so this run cannot tell a refusal from an action that ran. Pass --args of an action that works"); }
    checkHolds(c, first.json.result, { ...holder, called: options.call });
    const reason = r => r.json?.error?.data?.reason;
    let retry = await repeat(right);
    for (let n = 0; n < 5 && retry.status === 409 && reason(retry) === "approval_in_progress"; n++) { await sleep(1000); retry = await repeat(right); }
    const stored = retry.status === 200 && JSON.stringify(retry.json?.result) === JSON.stringify(first.json.result);
    const inProgress = retry.status === 409 && reason(retry) === "approval_in_progress";
    c.ok("8.3", "a retry returns the stored result or an in-progress error", stored, retry.status === 429 ? `status 429 to 4 repeats, after every wait, while another tools/call got status ${other}: no limit of requests, and not the stored result` : inProgress ? "the first call ended with a result, and 6 repeats over 5 s were all answered approval_in_progress: the stored result was never seen, so this part counts as not done" : `status ${retry.status}, not the stored result`, inProgress ? "WARN" : "FAIL");
    // "In progress" is right only while the first request runs, and this run cannot wait out a site that says it for good.
    if (!stored && inProgress) c.lacks("actions.repeat");
    const changed = { ...(options.args ?? {}) };
    const k = Object.keys(changed)[0];
    if (!k) c.skip("8.3", "same approval_id with other arguments", "--args has no member to change");
    else {
      changed[k] = typeof changed[k] === "number" ? changed[k] + 1 : typeof changed[k] === "boolean" ? !changed[k] : `${changed[k]}-${randomName(4)}`;
      const r = await repeat(approved(changed, approval));
      // 401, 429 and server errors say nothing about the replay record.
      const refused = r.status === 200 ? !!(r.json?.error || r.json?.result?.isError) : r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 429;
      c.ok("8.3", "rejects the same approval_id with other arguments", refused, r.status === 429 ? `status 429 to 4 attempts, after every wait, while another tools/call got status ${other}; expected a rejection other than 401 or 429` : `status ${r.status}; expected a rejection other than 401 or 429`);
      c.ok("8.5", "that rejection is 409 with reason approval_conflict", r.status === 409 && reason(r) === "approval_conflict", `status ${r.status}, reason ${reason(r)}`);
    }
  } catch (e) { if (e instanceof Limited) throw e; c.broke("8.3", "tools/call", e); }
  }
}
