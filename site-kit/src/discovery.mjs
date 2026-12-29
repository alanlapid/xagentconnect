// From what a person typed to the provider that answers for it (sections 3, 4 and 10.1). Everything read here is hostile input.
import { normalizeHandle } from "./handle.mjs";
import { refuse } from "./errors.mjs";
import { highestCommon } from "./versions.mjs";
import { DATA } from "./data-rules.mjs";

const OPENID = "http://openid.net/specs/connect/1.0/issuer", OWN = "urn:agent-handle:rel:issuer", CARD = "urn:agent-handle:rel:agent-card";

/** An https URL without credentials or a fragment, exactly as written. */
export const isHttps = v => { try { const u = new URL(v); return typeof v === "string" && u.protocol === "https:" && !u.username && !u.password && !v.includes("#"); } catch { return false; } };
const isIssuer = v => isHttps(v) && !v.includes("?");
const has = (list, ...wanted) => Array.isArray(list) && wanted.every(w => list.includes(w));

export function createDiscovery({ fetch, versions }) {
  /** A JSON object at a URL: 200 only, no redirect. */
  async function document(url) {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (r.status !== 200 || !r.json || typeof r.json !== "object" || Array.isArray(r.json) || !/^application\/([\w.-]+\+)?json\b/i.test(r.headers.get("content-type") ?? "")) throw new Error(`no JSON document at ${new URL(url).host}`);
    return r.json;
  }

  /** The metadata of a provider. The issuer inside must be the one that was asked (4.2). */
  async function metadata(issuer) {
    const m = await document(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    if (m.issuer !== issuer || !isHttps(m.jwks_uri)) throw new Error("the provider's metadata names another issuer, or no keys");
    return m;
  }

  /** WebFinger follows redirects on the same host only, at most 3 (4.1). Each hop is checked again by fetch. */
  async function webfinger(host, resource) {
    let url = `https://${host}/.well-known/webfinger?resource=${encodeURIComponent(resource)}`;
    for (let hop = 0; ; hop++) {
      const r = await fetch(url, { headers: { accept: "application/jrd+json, application/json" } });
      if (![301, 302, 303, 307, 308].includes(r.status)) return r;
      const next = new URL(r.headers.get("location") ?? "", url);
      if (hop === 3 || next.protocol !== "https:" || next.host !== new URL(url).host) throw new Error("redirected elsewhere");
      url = next.href;
    }
  }

  async function discover(typed) {
    let h; try { h = normalizeHandle(typed); } catch { throw refuse("not_a_handle", "That is not an agent's address. It looks like @name.provider.example or name@provider.example."); }
    const none = cause => refuse("not_found", "No agent was found at that address.", { cause });
    let wf; try { wf = await webfinger(h.host, h.resource); } catch (e) { throw none(e); }
    const links = Array.isArray(wf.json?.links) ? wf.json.links.filter(l => l && typeof l === "object") : [];
    const only = rel => { const found = links.filter(l => l.rel === rel); return found.length === 1 ? found[0].href : undefined; };
    const issuer = only(links.some(l => l.rel === OWN) ? OWN : OPENID), card = only(CARD);
    if (wf.status !== 200 || wf.json?.subject !== h.resource || !isIssuer(issuer) || !isHttps(card)) throw none();

    let meta, agent;
    try { [meta, agent] = await Promise.all([metadata(issuer), document(card)]); } catch (e) { throw unfit("it did not answer as expected", e); }
    const offer = profile(meta);

    const entry = Array.isArray(agent.supportedInterfaces) ? agent.supportedInterfaces.find(i => i?.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0") : undefined;
    if (!isHttps(entry?.url) || !["string", "undefined"].includes(typeof entry.tenant)) throw unfit("the agent has no usable inbox");
    // RFC 9728: the well-known part goes between the host and the path.
    const inbox = new URL(entry.url), path = inbox.pathname === "/" ? "" : inbox.pathname;
    let resource; try { resource = await document(`${inbox.origin}/.well-known/oauth-protected-resource${path}${inbox.search}`); } catch (e) { throw unfit("the inbox does not say who protects it", e); }
    if (resource.resource !== entry.url || !has(resource.authorization_servers, issuer)) throw unfit("the inbox belongs to another provider");

    return { handle: h.handle, issuer, ...offer, inbox: entry.url, tenant: entry.tenant };
  }

  const unfit = (why, cause) => refuse("unsupported_provider", `That provider cannot be used here: ${why}.`, { status: 502, cause });

  /** What the metadata of a provider must say (4.2), and what a site uses of it. */
  function profile(meta) {
    const version = highestCommon(meta.agent_profile_versions_supported, versions);
    if (!version) throw unfit("it speaks no version of xAgentConnect that this site speaks");
    if (!["authorization_endpoint", "token_endpoint", "revocation_endpoint"].every(k => isHttps(meta[k])) || !has(meta.scopes_supported, "openid", "agent:inbox") ||
        !has(meta.code_challenge_methods_supported, "S256") || meta.client_id_metadata_document_supported !== true || meta.authorization_response_iss_parameter_supported !== true ||
        !has(meta.token_endpoint_auth_methods_supported, "private_key_jwt") || !has(meta.token_endpoint_auth_signing_alg_values_supported, "ES256") || !has(meta.id_token_signing_alg_values_supported, "ES256"))
      throw unfit("its metadata lacks something that is required");
    return { version, offersActions: has(meta.scopes_supported, "agent:act"), offersProofs: has(meta.agent_approval_proofs_supported, "webauthn-1"),
      offersData: has(meta.authorization_details_types_supported, DATA) && isHttps(meta.pushed_authorization_request_endpoint), // proposal 0008, section 3
      endpoints: { authorization: meta.authorization_endpoint, token: meta.token_endpoint, revocation: meta.revocation_endpoint, jwks: meta.jwks_uri, ...(isHttps(meta.pushed_authorization_request_endpoint) ? { push: meta.pushed_authorization_request_endpoint } : {}) } };
  }

  /** A provider that the site offers to a person without a handle (6.6): it must list "create". */
  async function signUp(issuer) {
    let meta; try { meta = await metadata(issuer); } catch (e) { throw unfit("it did not answer as expected", e); }
    if (!has(meta.prompt_values_supported, "create")) throw unfit("it does not offer to create an agent here");
    return { issuer, ...profile(meta) };
  }
  return { discover, signUp, metadata, document };
}
