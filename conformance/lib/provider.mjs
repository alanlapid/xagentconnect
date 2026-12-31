// Checks of a provider: what it publishes, what it refuses, and its inbox with a token.
import { checkDecisions, checkRetired, ownAddress } from "./case-checks.mjs";
import { verifyEs256, signingKeys, decodeJwt, randomUUID, randomName, randomToken } from "./jwt.mjs";
import { normalizeHandle } from "./handle.mjs";
import { challenge, noPrivate, publicEs256 } from "./keys.mjs";
import { context, RETIRED, schema } from "./context.mjs";
import { validate } from "./validate.mjs";
import { drafts } from "./module-checks.mjs";
import { runConnection } from "./live.mjs";
import { checkV03Provider } from "./v03-provider.mjs";
import { checkData } from "./v03-data.mjs";
import { checkMember } from "./v03-change.mjs";
import { checkPeople } from "./v03-people.mjs";

/** The domain given with --provider, as an issuer. */
export function issuerOf(value) {
  const u = new URL(/^https?:/i.test(value) ? value : `https://${value}`);
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash) throw new Error("--provider takes a domain, such as provider.example");
  normalizeHandle(u.hostname); // a public domain name
  return u.pathname === "/" ? u.origin : u.href;
}

export const checkProvider = async (input, options) => (await runProvider(input, options)).results;
export async function runProvider(input, options = {}) {
  const c = context(options), found = {};
  // Whatever a stranger's server answers, the run ends with a result.
  try { await provider(c, input, options, found); } catch (e) { c.lacks("published"); c.broke("4", "every answer has a shape that can be read", e); }
  if (options.retired) await retiredHandle(c, options.retired, found.meta);
  else c.skip("0013", RETIRED, "not checked: pass --retired-handle with an address whose account you deleted");
  if (options.connect) {
    const version = options.connect.profileVersion ?? "0.1", listed = [].concat(found.meta?.agent_profile_versions_supported ?? []).includes(version);
    if (found.meta && !listed) { c.lacks("connection"); c.skip("2.1", "a connection with the version of --profile-version", `the provider does not list ${version}`); }
    else if (found.bound && found.meta && found.keys) await runConnection({ c, found, checkMessaging, ...options.connect });
    else { c.lacks("connection"); c.skip("6", "a real connection", "what the provider publishes must be right first"); }
  }
  return { results: c.results, missing: c.missing, found };
}

async function unknownHandles(c, host, hostForm) {
  const finger = () => { const name = randomName(); return `https://${host}/.well-known/webfinger?resource=${encodeURIComponent(hostForm ? `https://${name}.${host}` : `acct:${name}@${host}`)}`; };
  try {
    const [a, b] = await Promise.all([c.request(finger()), c.request(finger())]);
    c.ok("4.4", "unknown handles get an identical 404 (SHOULD)", a.status === 404 && b.status === 404 && a.text === b.text, `status ${a.status} and ${b.status}`, "WARN");
  } catch (e) { c.broke("4.4", "unknown handles get an identical 404 (SHOULD)", e, "WARN"); }
}

/**
 * Proposal 0013, section 6: an address is given out once, so one whose account was deleted is answered as one that never
 * was. Only you know which those are. Under 0.1 there is no such rule: then it is a warning.
 * The address that never was is a name below the same host: a bare handle can be a whole domain, and its neighbours are others'.
 */
async function retiredHandle(c, input, meta) {
  const { handle, host, resource } = normalizeHandle(input), level = [].concat(meta?.agent_profile_versions_supported ?? []).includes("0.2") ? "FAIL" : "WARN", name = RETIRED;
  const other = resource.startsWith("acct:") ? `acct:${randomName()}@${host}` : `https://${randomName()}.${host}`, finger = r => c.request(`https://${host}/.well-known/webfinger?resource=${encodeURIComponent(r)}`);
  try {
    const [gone, never] = await Promise.all([finger(resource), finger(other)]);
    c.ok("0013", name, gone.status === 404 && gone.text === never.text, gone.status === 200 ? `${handle} has an agent again` : `status ${gone.status}, and ${never.status} for an address that never was`, level);
  } catch (e) { c.broke("0013", name, e, level); }
}

async function provider(c, input, options, found) {
  const expected = options.provider && issuerOf(options.provider);
  if (!input) { // only the domain is known: what it publishes about itself
    c.lacks("handle"); c.lacks("connection");
    await unknownHandles(c, new URL(expected).hostname, false);
    await checkIssuer(c, expected, found);
    return c.skip("4.1", "the agent of a handle", "pass --handle with a handle that you host");
  }
  const { handle, host, resource } = normalizeHandle(input);
  const finger = r => `https://${host}/.well-known/webfinger?resource=${encodeURIComponent(r)}`;

  let url = finger(resource), wf;
  try {
    for (let hop = 0; hop < 4; hop++) {
      wf = await c.request(url);
      if (wf.status < 300 || wf.status >= 400) break;
      const next = new URL(wf.headers.get("location"), url);
      if (!c.ok("4.1", "WebFinger redirect stays on the host, over HTTPS", next.host === host && next.protocol === "https:", next.href)) return;
      url = next.href;
    }
  } catch (e) { c.broke("4.1", "WebFinger is served", e); return; }
  if (!c.ok("4.1", "WebFinger is served", wf.status === 200 && wf.json, `status ${wf.status}`)) return;
  // 4.1: a link counts by its rel, whatever its href. The schema counts only links with an https href, so the
  // second count is here; schemas/ of v0.1 stays as published.
  const errors = validate(schema("webfinger"), wf.json);
  const count = rel => (Array.isArray(wf.json.links) ? wf.json.links.filter(l => l?.rel === rel).length : 0);
  const own = count("urn:agent-handle:rel:issuer");
  for (const [rel, n] of [["agent-card", count("urn:agent-handle:rel:agent-card")], ["issuer", own || count("http://openid.net/specs/connect/1.0/issuer")]])
    if (n > 1) errors.push(`$.links: ${n} ${rel} links, exactly one is allowed`);
  c.ok("4.1", "WebFinger names exactly one issuer and one agent card", errors.length === 0, errors.slice(0, 4).join("; "));
  c.ok("4.1", "subject equals the requested resource", wf.json.subject === resource, `got ${wf.json.subject}`);
  c.ok("4.1", "Access-Control-Allow-Origin is sent", wf.headers.get("access-control-allow-origin") !== null, "header missing");
  await unknownHandles(c, host, !resource.startsWith("acct:"));

  const link = rel => wf.json.links?.find?.(l => l.rel === rel)?.href;
  // 4.1: a domain that already uses the OpenID relation for something else names the provider with the profile's own.
  const issuer = link("urn:agent-handle:rel:issuer") ?? link("http://openid.net/specs/connect/1.0/issuer");
  const cardUrl = link("urn:agent-handle:rel:agent-card");

  Object.assign(found, { handle, issuer });
  if (expected) c.ok("4.1", "the handle belongs to the provider named with --provider", issuer === expected, `its issuer is ${issuer}`);
  if (issuer) await checkIssuer(c, issuer, found);

  const card = cardUrl && await c.document("4.3", "agent card", cardUrl);
  if (!card) return;
  c.shape("4.3", "agent card has the required A2A 1.0 members and a JSONRPC 1.0 interface", "agent-card", card.json);
  const iface = card.json.supportedInterfaces?.find?.(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0");
  if (!iface?.url) return;
  const inbox = new URL(iface.url);
  const prm = await c.document("4.3", "protected resource metadata",
    `${inbox.origin}/.well-known/oauth-protected-resource${inbox.pathname === "/" ? "" : inbox.pathname}`);
  if (prm) {
    c.ok("4.3", "resource equals the inbox URL", prm.json.resource === iface.url, `got ${prm.json.resource}`);
    // A list (RFC 9728) that holds the issuer as one of its members: a text holds it only as a part of itself.
    c.ok("4.3", "authorization_servers contains the issuer", Array.isArray(prm.json.authorization_servers) && prm.json.authorization_servers.includes(issuer), Array.isArray(prm.json.authorization_servers) ? "issuer missing" : "it is not a list");
  }

  const once = (method, params, token) => c.request(iface.url, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: iface.tenant ? { tenant: iface.tenant, ...params } : params }),
    headers: { "content-type": "application/json", "a2a-version": "1.0", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const rpc = (method, params, token, signal) => c.patiently(() => once(method, params, token), signal);
  for (const [label, token] of [["no token", undefined], ["an invalid token", randomToken()]]) {
    for (const [method, params] of [["SendMessage", message(randomUUID())], ["GetTask", { id: randomUUID() }]]) {
      try {
        const r = await rpc(method, params, token);
        const refused = r.status === 401 || r.status === 403;
        c.ok("7.1", `inbox refuses ${method} with ${label}`, refused, `status ${r.status}; expected 401`);
        if (r.status === 401) c.ok("7.4", `that 401 carries WWW-Authenticate (${method}, ${label})`, challenge(r), "header missing");
      } catch (e) { c.broke("7.1", `inbox refuses ${method} with ${label}`, e); }
    }
  }

  const servers = prm?.json.authorization_servers;
  const bound = prm?.json.resource === iface.url && typeof issuer === "string" && Array.isArray(servers) && servers.includes(issuer);
  Object.assign(found, { inbox: iface.url, bound, rpc, once });
  if (options.connect) return; // the connection of this run gets its own token

  // --connection carries both; XAC_ACCESS_TOKEN with --inbox is the same thing by hand.
  const token = options.token ?? options.connection?.accessToken, named = options.inbox ?? options.connection?.inbox;
  c.lacks("connection");
  if (!token) return c.skip("7", "messaging with a granted token", "pass --connect for a real connection, or --connection with the inbox and access token of a test connection");
  // The inbox URL comes from whoever answers for the handle. Only the URL the user named gets the token.
  if (!named) return c.skip("7", "messaging with a granted token", `token not sent: pass --inbox with the inbox URL the token was granted for (this handle names ${iface.url})`);
  if (iface.url !== named || !bound) return void c.ok("4.3", "token withheld: the inbox is not the one named with --inbox, or its resource metadata does not match", false, iface.url);
  await checkMessaging(c, found, token);
}

/** The metadata of an issuer, its keys and its endpoints (4.2, 6.1, 8.3). */
async function checkIssuer(c, issuer, found) {
  const meta = await c.document("4.2", "provider metadata", `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (meta) {
    const m = meta.json;
    found.meta = m;
    c.ok("4.2", "issuer is identical to the discovered issuer", m.issuer === issuer, `got ${m.issuer}`);
    c.shape("4.2", "provider metadata has the required members", "provider-metadata", m);
    const versions = Array.isArray(m.agent_profile_versions_supported) ? m.agent_profile_versions_supported : [];
    // 2.1 fixes how a version is written. A repeated one is odd, and it changes nothing: no rule forbids it.
    c.ok("2.1", "no version is listed twice", new Set(versions).size === versions.length, JSON.stringify(m.agent_profile_versions_supported), "WARN");
    c.ok("2.1", "every version listed is written major.minor", versions.length > 0 && versions.every(v => typeof v === "string" && /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)), JSON.stringify(m.agent_profile_versions_supported));
    // Modules of v0.2, only if the provider names them: proposals 0011 and 0010, section 5.3.
    if (m.agent_message_proofs_supported !== undefined) c.ok("0011", "agent_message_proofs_supported is a list with message-1", Array.isArray(m.agent_message_proofs_supported) && m.agent_message_proofs_supported.every(v => typeof v === "string") && m.agent_message_proofs_supported.includes("message-1"), JSON.stringify(m.agent_message_proofs_supported));
    drafts(c, m, "provider-members", ["agent_approval_proofs_supported", "agent_standing_replies_supported", "agent_revocation_notices_supported", "agent_execution_receipts_supported", "agent_playbook_versions_supported", "agent_playbook_single_option_supported", "agent_bell_supported"]);
    // These three work only on a connection of 0.2 (0013, section 2). Named without it, they work with nobody.
    const needs = [m.agent_standing_replies_supported === true && "0002", m.agent_playbook_versions_supported !== undefined && "0007", m.agent_bell_supported === true && "0009"].filter(Boolean);
    if (needs.length) c.ok("0013", "a provider that names a module that needs 0.2 lists 0.2", versions.includes("0.2"), `named: ${needs.join(", ")}`, "WARN");
    await checkV03Provider(c, m, issuer); await checkData(c, m); checkMember(c, m, "agent_provider_change_supported");
    if (m.agent_contact !== undefined) c.ok("0010", "agent_contact is a list of 1 to 3 mailto or https addresses", Array.isArray(m.agent_contact) && m.agent_contact.length >= 1 && m.agent_contact.length <= 3 && m.agent_contact.every(v => typeof v === "string" && /^(mailto:[^\s@?]+@[^\s@?]+|https:\/\/\S+)$/.test(v)), JSON.stringify(m.agent_contact));
    const jwks = m.jwks_uri && await c.document("8.3", "jwks_uri", m.jwks_uri), u = URL.canParse(issuer) ? new URL(issuer) : undefined;
    if (u) found.people = await checkPeople(c, m, { issuer, host: found.handle?.slice(found.handle.lastIndexOf("@") + 1), handle: found.handle, keys: jwks?.json.keys });
    if (u) await checkRetired(c, m.agent_retired_keys_url, { u, of: ["issuer", issuer], live: jwks?.json.keys });
    if (u && m.agent_decisions_url !== undefined && c.ok("0010", "agent_decisions_url is an address of the issuer's origin, without query, fragment or credentials", ownAddress(m.agent_decisions_url, u), String(m.agent_decisions_url))) await checkDecisions(c, "agent_decisions_url", m.agent_decisions_url);
    if (jwks) {
      found.keys = jwks.json.keys;
      c.shape("8.3", "JWKS is well formed", "jwks", jwks.json);
      c.ok("8.3", "JWKS has an ES256 (P-256) signing key with a kid", publicEs256(jwks.json.keys), "none found");
      const kids = (Array.isArray(jwks.json.keys) ? jwks.json.keys : []).map(k => k?.kid).filter(k => k !== undefined);
      c.ok("8.3", "every key in the JWKS has a kid of its own", new Set(kids).size === kids.length, "a kid is used twice");
      c.ok("8.3", "JWKS exposes no private key members", noPrivate(jwks.json.keys), "private member present");
    }
    // A provider that only publishes documents has not built section 6. These requests carry nothing valid.
    const empty = { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } };
    for (const [name, member, init, good] of [
      ["authorization endpoint answers", "authorization_endpoint", {}, r => r.status < 500 && ![404, 405].includes(r.status)],
      ["token endpoint refuses a request with no valid client or code", "token_endpoint", { ...empty, body: `grant_type=authorization_code&code=${randomToken()}` }, r => [400, 401].includes(r.status) && typeof r.json?.error === "string"],
      ["revocation endpoint answers", "revocation_endpoint", { ...empty, body: `token=${randomToken()}` }, r => [200, 400, 401].includes(r.status)]]) {
      try { const r = await c.request(m[member], init); c.ok("6.1", name, good(r), `status ${r.status}`); }
      catch (e) { c.broke("6.1", name, e); }
    }
    if (m.agent_key_endorsements === undefined) c.skip("8.3", "key endorsements", "none published (required only after a rotation)");
    else {
      const listed = [].concat(m.agent_key_endorsements), read = listed.map(jws => { try { return decodeJwt(jws); } catch { return undefined; } });
      // 8.3: a chain is verified link by link, each intermediate key taken from the payload of another link. A key that has
      // left jwks_uri still verifies endorsements, so the keys that the other listed endorsements carry count as well.
      const carried = i => read.flatMap((t, n) => n !== i && t?.claims?.iss === m.issuer ? signingKeys([t.claims.jwk]) : []);
      for (const [i, jws] of listed.entries()) try {
        const t = decodeJwt(jws);
        c.shape("8.3", `key endorsement ${i + 1} is well formed`, "key-endorsement", { header: t.header, payload: t.claims });
        c.ok("8.3", `key endorsement ${i + 1} names this issuer`, t.claims.iss === m.issuer, `got ${t.claims.iss}`);
        const signers = [...signingKeys(jwks?.json.keys), ...carried(i)].filter(k => k.kid === t.header.kid);
        if (signers.length) c.ok("8.3", `key endorsement ${i + 1} signature`, signers.some(k => verifyEs256(jws, k)), "does not verify with the key that its kid names, in the JWKS or in another endorsement");
        else c.skip("8.3", `key endorsement ${i + 1} signature`, "its signing key is not in the JWKS, and no other endorsement carries it");
      } catch (e) { c.ok("8.3", `key endorsement ${i + 1} is well formed`, false, e.message); }
    }
  }
}

const message = (id, parts = [{ text: "xAgentConnect conformance check." }]) => ({ message: { messageId: id, role: "ROLE_USER", parts }, configuration: { returnImmediately: true } });

/** Sections 7.1, 7.2 and 7.4 with a token. Sends one message, and answers its Task and the message. */
export async function checkMessaging(c, { rpc }, token, text) {
  try {
    const first = message(randomUUID(), text && [{ text }]), sent = await rpc("SendMessage", first, token);
    c.shape("7.1", "SendMessage returns a Task with a reply window", "send-message-response", sent.json ?? {});
    c.ok("7.1", "SendMessage does not wait for a reply", sent.took < 10_000, "took 10 s or more");
    const task = sent.json?.result?.task;
    if (!task) return;
    const until = Date.parse(task.metadata?.agent_reply_until);
    c.ok("7.2", "agent_reply_until is at most 30 days ahead", until - Date.now() <= 30 * 864e5 + 60_000, task.metadata?.agent_reply_until);
    const again = await rpc("SendMessage", first, token);
    c.ok("7.1", "a repeated messageId returns the same Task", again.json?.result?.task?.id === task.id, "a different Task");
    const got = await rpc("GetTask", { id: task.id }, token);
    c.shape("7.2", "GetTask returns the Task", "get-task-response", got.json ?? {});
    const none = await rpc("GetTask", { id: randomUUID() }, token);
    c.ok("7.4", "GetTask for an unknown task is TaskNotFoundError", none.json?.error?.code === -32001, `status ${none.status}, code ${none.json?.error?.code}`);
    return { task, message: first };
  } catch (e) { c.broke("7.1", "messaging with a granted token", e); }
}
