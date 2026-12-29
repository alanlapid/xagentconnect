// Sites: client metadata documents (section 5), client authentication (6.1), and limits by site.
import { decodeJwt, sha256, signingKeys, verifiedBy } from "./jose.mjs";
import { MESSAGE_1 } from "./i-json.mjs";
import { MANDATE_1 } from "./mandate-rules.mjs";
import { DELEGATION_1, mostOf } from "./delegation-rules.mjs";

const FRESH = 10 * 60_000, OLDEST = 24 * 3600_000; // no copy older than 24 hours is ever used
const METHODS = ["private_key_jwt", "none"];
export const refuse = (status, message, error) => Object.assign(new Error(message), { status, error, expected: true });

/** Section 5: no query, fragment, username or password, not even empty ones (URL drops an empty "?" or "#" from search and hash). */
export function allowedClientId(clientId) {
  let u; try { u = new URL(clientId); } catch { return null; }
  return u.protocol === "https:" && u.href === clientId && !/[?#]/.test(clientId) && !u.username && !u.password && u.pathname.startsWith("/.well-known/agent-client/") &&
    !/\/(\.|%2e){1,2}(\/|$)|%2f|%5c/i.test(clientId) && clientId.length <= 500 ? u : null;
}

/** What is wrong with a client metadata document, or null. */
export function metadataProblem(clientId, r) {
  const u = new URL(clientId), m = r.json;
  const text = v => typeof v === "string", mine = v => { if (!text(v)) return false; try { const x = new URL(v); return x.origin === u.origin && !x.hash; } catch { return false; } };
  if (r.status !== 200) return `it answered ${r.status}, not 200`;
  if (!/^application\/json\b/i.test(r.headers.get("content-type") ?? "")) return "it is not served as application/json";
  if (!m || typeof m !== "object" || Array.isArray(m)) return "it is not a JSON object";
  if (m.client_id !== clientId) return "its client_id is not its own address";
  if (m.client_name !== undefined && !text(m.client_name)) return "client_name is not a text";
  if (m.id_token_signed_response_alg !== "ES256") return "id_token_signed_response_alg is not ES256";
  const methods = m.token_endpoint_auth_methods_supported;
  if (!Array.isArray(methods) || !methods.every(text) || !methods.some(x => METHODS.includes(x)) || methods.some(x => /secret/.test(x)) || m.client_secret !== undefined) return "it needs private_key_jwt or none, and no shared secret";
  if (!Array.isArray(m.redirect_uris) || !m.redirect_uris.length || !m.redirect_uris.every(mine)) return "a redirect_uri is on another origin";
  if (m.jwks_uri !== undefined && !mine(m.jwks_uri)) return "jwks_uri is on another origin";
  if (m.jwks !== undefined && m.jwks_uri !== undefined) return "it has both jwks and jwks_uri";
  if (methods.includes("private_key_jwt") && !signingKeys(m.jwks?.keys).length && m.jwks_uri === undefined) return "private_key_jwt without a P-256 key";
  if (m.agent_actions_mcp_url !== undefined && !mine(m.agent_actions_mcp_url)) return "agent_actions_mcp_url is on another origin";
  if (/[?#]/.test(m.agent_actions_mcp_url ?? "")) return "agent_actions_mcp_url has a query or a fragment"; // htu does not cover them (5, 8.3)
  return null;
}

/** What a site may be told at its one address, agent_events_url (proposals 0002, 0003 and 0009). */
export const EVENT = { ended: "urn:agent-handle:event:connection-revoked", standing: "urn:agent-handle:event:standing-permission-terminated", task: "urn:agent-handle:event:task-updated",
  mandateCreated: "urn:agent-handle:event:mandate-created", mandateEnded: "urn:agent-handle:event:mandate-ended", delegationCreated: "urn:agent-handle:event:delegation-created", delegationEnded: "urn:agent-handle:event:delegation-ended" };
/**
 * Where a site takes one kind of event, or undefined. It lists the kinds in agent_events_accepted. Without a list it means
 * what proposal 0002 gave the address first. agent_revocation_url is the address that 0003 had before, for that kind only.
 */
function eventAddress(client, m, kind) {
  const url = ownAddress(client, m.agent_events_url), list = m.agent_events_accepted;
  // Anything but a list of texts, each once, takes nothing (0009, section 3).
  const takes = list === undefined ? [EVENT.standing] : Array.isArray(list) && list.every(x => typeof x === "string") && new Set(list).size === list.length ? list : [];
  if (url && takes.includes(kind)) return url;
  return kind === EVENT.ended ? ownAddress(client, m.agent_revocation_url) : undefined;
}

/**
 * An address of the site's own origin as it is written, or undefined. It must be written the way it is read: another
 * parser, in a fetch of yours, could take "https://shop.example\\@evil.test" for somebody else's host.
 */
export const ownAddress = (client, v) => { try { const u = new URL(v); return typeof v === "string" && v === u.href && !/[?#]/.test(v) && u.origin === client.origin && !u.username && !u.password ? u.href : undefined; } catch { /* not an address */ } };

/** The https address of a privacy notice (RFC 7591), on any host, written the way it is read, or undefined. */
const policyOf = v => { try { const u = new URL(v); return typeof v === "string" && v.length <= 500 && v === u.href && u.protocol === "https:" && !u.username && !u.password ? v : undefined; } catch { /* not an address */ } };

/**
 * Has this site all that a module of 0.3 asks of it (0016, 4; 0014, 4)? Then the address where it is told. The end of a
 * connection has to go to the same address: the older one of 0003 does not count here.
 */
function eventsOf(client, m, kinds, member, type) {
  const list = v => Array.isArray(v) ? v : [], has = m.agent_approval_proof === "required" && list(m.agent_execution_receipts).includes("execution-1") && list(m[member]).includes(type) && ownAddress(client, m.agent_events_url) && [EVENT.ended, ...kinds].every(k => list(m.agent_events_accepted).includes(k));
  return has ? eventAddress(client, m, EVENT.ended) : undefined;
}

export function createSites({ store, fetch, now, limit, onError, issuer, registrableDomain, blocked }) {
  const recordId = clientId => sha256(clientId);
  const domainOf = clientId => { const h = new URL(clientId).hostname; return registrableDomain(h) ?? h; };
  const shape = (clientId, held) => {
    const u = new URL(clientId), keyed = held.metadata.token_endpoint_auth_methods_supported.includes("private_key_jwt");
    return { clientId, host: u.host, origin: u.origin, domain: domainOf(clientId), held, metadata: held.metadata, keyed,
      mcpUrl: keyed && held.metadata.agent_actions_mcp_url !== undefined ? new URL(held.metadata.agent_actions_mcp_url).href : undefined, // actions need private_key_jwt
      // Proposals 0001, 0003 and 0004. A value that is not usable counts as absent, so that it cannot break a v0.1 connection.
      approvalProof: keyed && ["requested", "required"].includes(held.metadata.agent_approval_proof), receipts: keyed && [].concat(held.metadata.agent_execution_receipts ?? []).includes("execution-1"),
      messageProofs: keyed && [].concat(held.metadata.agent_message_proofs ?? []).includes(MESSAGE_1), // proposal 0011
      rulesUrl: ownAddress(u, held.metadata.agent_rules_url), // proposal 0010
      playbookUrl: keyed ? ownAddress(u, held.metadata.agent_playbook_url) : undefined, // proposal 0007
      policyUrl: keyed ? policyOf(held.metadata.policy_uri) : undefined, // proposal 0008
      revocationUrl: keyed ? eventAddress(u, held.metadata, EVENT.ended) : undefined, // its answer is signed
      bellUrl: eventAddress(u, held.metadata, EVENT.task), // proposal 0009
      // Version 0.3: where the site is told of a mandate or of a delegation, or undefined if it lacks anything that they need.
      mandateUrl: keyed && held.metadata.agent_actions_mcp_url !== undefined && ownAddress(u, held.metadata.agent_rules_url) ? eventsOf(u, held.metadata, [EVENT.mandateCreated, EVENT.mandateEnded], "agent_mandates", MANDATE_1) : undefined,
      delegationUrl: keyed && held.metadata.agent_actions_mcp_url !== undefined ? eventsOf(u, held.metadata, [EVENT.delegationCreated, EVENT.delegationEnded], "agent_delegates", DELEGATION_1) : undefined,
      delegatesMost: mostOf(held.metadata.agent_delegates_max) }; // proposal 0019
  };

  async function save(clientId, value) {
    const id = recordId(clientId), options = { expiresAt: value.fetchedAt + OLDEST };
    for (let n = 0; n < 5; n++) { const old = await store.get("site", id); if (old ? await store.replace("site", id, old.version, value, options) : await store.create("site", id, value, options)) return; }
  }

  const REASONS = { timeout: "it took too long", too_large: "it is too large", busy: "too many requests to this site: wait a minute" };
  /** The site behind a client_id. mayFetch false: only a copy already held. by: the owner who asks. */
  async function site(clientId, { mayFetch = true, by } = {}) {
    if (!allowedClientId(clientId)) throw refuse(400, "This site’s client_id is not an address the protocol allows.", "invalid_client");
    const domain = domainOf(clientId), host = new URL(clientId).host;
    if (await blocked({ clientId, host, domain })) throw refuse(403, "This site is blocked here.", "invalid_client");
    const held = (await store.get("site", recordId(clientId)))?.value;
    if (held && now() - held.fetchedAt < FRESH) return shape(clientId, held);
    if (!mayFetch && !held) throw refuse(401, "unknown client", "invalid_client");
    let r;
    try {
      // A copy that only has to be renewed never waits for strangers. New addresses count for the person who asks, so that
      // nobody uses up a site's share for others; the wide limit is for the site's sake.
      const room = held ? await limit(`cimd:${recordId(clientId)}`, 6) : (by === undefined || await limit(`cimd:${domain}:${by}`, 10)) && await limit(`cimd:${domain}`, 300);
      if (!room) throw Object.assign(new Error("too many requests"), { code: "busy" });
      r = await fetch(clientId, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } });
    } catch (e) {
      // Out of reach for a moment: the last good copy serves, for a day at most.
      if (held && e.code !== "too_large" && now() - held.fetchedAt < OLDEST) return shape(clientId, held);
      if (e.code !== "busy") onError(e, "site"); // what the network said is for the log: on a page it would describe your network to strangers
      throw refuse(502, `The site’s description could not be read: ${REASONS[e.code] ?? "the site is out of reach"}.`, "invalid_client");
    }
    const problem = metadataProblem(clientId, r);
    if (problem) throw refuse(400, `The site’s description is not usable: ${problem}.`, "invalid_client");
    // The keys that were read stay with their own date, if they have the same address: another process may have just renewed them.
    const last = (await store.get("site", recordId(clientId)))?.value, kept = r.json.jwks_uri !== undefined && last?.metadata.jwks_uri === r.json.jwks_uri;
    const value = { metadata: r.json, fetchedAt: now(), keys: kept ? last.keys : null, keysAt: kept ? last.keysAt : 0 };
    await save(clientId, value);
    return shape(clientId, value);
  }

  /** The site's keys. An unknown kid causes one more look, at most every 30 seconds. */
  async function keys(s, kid) {
    if (s.metadata.jwks_uri === undefined) return signingKeys(s.metadata.jwks?.keys);
    const have = signingKeys(s.held.keys), age = now() - s.held.keysAt, known = have.some(k => k.kid === kid);
    if (age < 30_000 || (known && age < FRESH)) return have;
    const usable = age < OLDEST ? have : [];
    // No new copy for now. The old one serves if it holds this key; if not, the fault is not the site's (2.3, 5).
    const stale = () => { if (usable.some(k => k.kid === kid)) return usable; throw refuse(502, "The site’s keys could not be read for the moment.", "invalid_client"); };
    if (!await limit(`jwks:${recordId(s.clientId)}`, 2, 30_000)) { // also while the site does not answer
      // Other processes used the places up, and what they read is for all. Without any key at all it is worth a short wait.
      for (let n = 0; n < (have.length ? 1 : 10); n++) {
        if (n) await new Promise(done => setTimeout(done, 200));
        const v = (await store.get("site", recordId(s.clientId)))?.value;
        if (v?.keys && v.keysAt > s.held.keysAt && v.metadata.jwks_uri === s.metadata.jwks_uri) { s.held = v; return signingKeys(v.keys); }
      }
      return stale();
    }
    try {
      const r = await fetch(new URL(s.metadata.jwks_uri).href, { timeout: 5000, limit: 64 * 1024, headers: { accept: "application/json" } });
      if (r.status !== 200 || !Array.isArray(r.json?.keys)) return stale();
      s.held = { ...s.held, keys: signingKeys(r.json.keys).slice(0, 20), keysAt: now() };
      await save(s.clientId, s.held);
      return s.held.keys;
    } catch (e) { if (e.expected) throw e; return stale(); }
  }

  /**
   * Who calls the token or revocation endpoint (6.1). `known` says whether the code or token in the request is real:
   * without that, a stranger could make this server fetch any address. by: at the endpoint of RFC 9126 nothing is known yet,
   * so the look counts for the network that asks.
   */
  async function authenticate(form, known, by) {
    const assertion = form.get("client_assertion"), no = why => refuse(assertion ? 401 : 400, why, "invalid_client"); let t;
    const clientId = form.get("client_id"); // required, also beside an assertion (6.1)
    if (typeof clientId !== "string" || !allowedClientId(clientId)) throw no("client_id is missing or not allowed");
    if (assertion !== null) { try { t = decodeJwt(assertion); } catch { throw no("the assertion cannot be read"); } }
    const s = await site(clientId, { mayFetch: known, by });
    if (!s.keyed) { if (assertion !== null) throw no("this client uses the method none"); return { ...s, method: "none" }; }
    if (!t || form.get("client_assertion_type") !== "urn:ietf:params:oauth:client-assertion-type:jwt-bearer") throw no("a client assertion is required");
    const { claims: c, header: h } = t, seconds = now() / 1000;
    if (c.iss !== clientId || c.sub !== clientId || c.aud !== issuer || typeof c.jti !== "string" || !c.jti || c.jti.length > 200 || !Number.isInteger(c.iat) || !Number.isInteger(c.exp) ||
      c.exp - c.iat > 60 || c.exp < c.iat || c.iat > seconds + 30 || c.exp < seconds - 30 || typeof h.kid !== "string") throw no("the assertion’s claims are not acceptable");
    if (!verifiedBy(assertion, await keys(s, h.kid))) throw no("the assertion’s signature is not valid");
    if (!await store.create("jti", sha256(`${clientId}\n${c.jti}`), {}, { expiresAt: (c.exp + 31) * 1000 })) throw no("the assertion was used already");
    return { ...s, method: "private_key_jwt" };
  }

  const isHeld = async clientId => !!await store.get("site", recordId(clientId));
  return { site, keys, authenticate, domainOf, isHeld };
}
