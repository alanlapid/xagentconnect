# xAgentConnect v0.1

The name is "xAgentConnect"; the text below says "this profile", and no identifier on the wire contains it.

**Status:** v0.1, open for review, 2026-12-24. It is a draft: comments can still change it, and 2.2 lists every change with its date. Once it is final it stays as it is (2.1). Interoperability testing between independent implementations is still ahead.

**Licence:** text under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode); examples, JSON Schemas and code under Apache-2.0. CC BY 4.0 licenses no patent or trademark rights.

## 1. Introduction

xAgentConnect is an open protocol built on proven web standards. It lets any website connect to a person's AI agent, hosted by any conforming provider, starting from the person's handle. A connected site can:

1. write to the agent and read the replies the owner authorized; and
2. offer actions that the agent may only **propose**. The owner approves each one; sensitive ones need fresh user verification (8.2.1).

It fixes the options of the standards below, so that a site and a provider that have never met can interoperate. It adds only the identifiers listed in [section 13](#13-identifiers-defined-by-this-profile).

| Need | Standard reused |
|---|---|
| Handle to provider | WebFinger ([RFC 7033]), [OpenID Connect Discovery 1.0] |
| Site identity without pre-registration | OAuth Client ID Metadata Documents ([CIMD], draft-03) |
| Grant | OAuth 2.0 code flow, OpenID Connect, PKCE, [RFC 7523] as updated by [RFC 10070], [RFC 8707], [RFC 9207], [RFC 9700], [RFC 9728] |
| Writing to the agent | [A2A 1.0] |
| Actions | Model Context Protocol ([MCP 2026-07-28]) |
| Signed action calls | JWT ([RFC 7519]) |
| Revocation | [RFC 7009] |

**Out of scope for v0.1:** automatic replies, relays, agents without a public HTTPS provider, QR pairing, payments, push of replies or outcomes to sites, standing approval of actions, agent-to-agent delegation, registries. (The QR code that a browser shows to use a passkey held on a phone is part of WebAuthn, not pairing, and works at any provider that uses passkeys.)

### 1.1 Related work

- **[Personal Agent Protocol] (PAP, also "Poppy")** is complementary. In PAP the personal agent initiates: it discovers a company from the company's website and acts there for its user. In this profile the site initiates: it is given a person's handle and reaches that person's agent. In PAP 1.0 and its extensions, no way was found for a company to locate a personal agent by handle. PAP may add related features. One provider can implement both.
- **[AgentConnect]** is the SDK and reference implementation of the Agent Network Protocol (ANP), for identity and messaging between agents, including its own handle resolution. It is a **different project**. This profile is not affiliated with it, does not use it and is not wire compatible with it. Nor is it related to AGNTCY's Agent Connect Protocol.
- **[A2A WebFinger]** (draft-zhao-a2a-webfinger-00, an individual Internet-Draft) resolves an `acct:` address to an Agent Card with the registered relation `self` and a media type. It covers that lookup and leaves permission to other layers. This profile makes the same kind of lookup and adds what follows it: which provider answers for the person, how the person consents, and what may then be sent and run. The two can share one WebFinger response, because a site ignores links it does not know (2.1). They differ in one detail: that draft treats the local part as case-sensitive, and 3.2 lower-cases it.
- **[AID]** (Agent Identity and Discovery, draft-nemethi-dawn-aid-00, also an individual Internet-Draft) starts from a domain: a DNS TXT record at `_agent.` names an endpoint, its protocol and optionally a key. It answers where a domain's agent is. This profile starts from a person's handle, which can be one of many in a domain, and goes on to that person's consent. A domain can publish both.
- **IndieAuth** is prior art for starting from a user-owned address and identifying clients by URL.

## 2. Conventions and terminology

For implementers, this text is a **profile of existing standards**: it selects their options, restricts them where interoperability or safety needs it, and adds the identifiers of [section 13](#13-identifiers-defined-by-this-profile). "This profile" means this specification.

The key words MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, NOT RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 ([RFC 2119], [RFC 8174]) when, and only when, they appear in all capitals.

| Term | Meaning |
|---|---|
| **Owner** | The person whose agent it is. |
| **Provider** | The service hosting the agent. It is the OAuth/OpenID authorization server and operates the agent inbox. |
| **Site** | A web application, with a server side, that connects to an owner's agent. It is the OAuth client and, for actions, an MCP server. |
| **Handle** | The address that names an owner's agent. |
| **Agent inbox** | The provider's A2A endpoint for an owner's agent. |
| **Grant** | One owner's authorization of one site, with a set of scopes. |
| **Action** | An MCP tool offered by a site. |
| **Proposal** | A specific tool call with specific arguments, held by the provider until the owner decides. |
| **Approval** | The owner's decision, made at the provider, to execute one proposal. |
| **Fresh user verification** | Phishing-resistant authentication in which the authenticator verifies the user, performed for this one decision: for example a [WebAuthn] assertion requested with user verification `required`, where the provider checks the challenge and the UV flag. Its challenge MUST expire no later than 5 minutes after it is issued. |
| **Sensitive action** | A decision classed as sensitive under 8.2.1. |

### 2.1 Versions and unknown members

- A version is written `major.minor` and compared number by number, so 0.10 is higher than 0.9. **A final version is immutable.** A version is a draft until its status line says that it is final. A change to its requirements, schemas or identifiers gets a new number. A correction that changes none of them is listed beside the text as an erratum.
- The text of this version stays at <https://xagentconnect.com/spec/0.1/index.html> (Markdown: <https://xagentconnect.com/spec/0.1/spec.md>) and its schemas at <https://xagentconnect.com/schemas/0.1/index.json>. Each later version gets the same addresses with its own number. The newest text is at <https://xagentconnect.com/spec/latest/index.html>.
- A receiver MUST ignore JSON members, request parameters, claims, header parameters and links that it does not understand, unless this text tells it to reject them. The exceptions are tool arguments (8.2 rule 6) and the JWS `crit` header parameter: a JWT or JWS with `crit` MUST be rejected, because this version defines no critical extension. A sender MUST NOT rely on an unknown member having an effect.
- A provider lists the versions it speaks in `agent_profile_versions_supported` (4.2). The site MUST choose the highest version that both speak and MUST send it as `agent_profile_version` in the authorization request (6.1). With no version in common it MUST NOT start the connection. A provider MUST answer `invalid_request` if the parameter is missing or names a version it does not list.
- The chosen version belongs to the grant and applies to its messages and calls. Moving to another one takes a new connection (6.5).

### 2.2 Changes to this draft

- **26 December 2026.** The challenge of a fresh user verification expires no later than 5 minutes after it is issued (1), because the text required a single-use challenge and set no lifetime for it. The starter kit already did this.
- **24 December 2026.** (a) `agent_actions_mcp_url` has no query and no fragment, because the signed `htu` does not cover them (5, 8.1). (b) A refused repeat after a request that may have reached the site is reported to the owner as "outcome unknown", never as refused (8.5). (c) Section 15 says that a first implementation passed the checker. Only a site that used a query there has to change its address; no message or call has a new form. The initiator made these corrections on the first day of the draft, and they are open to comment like the rest.
- **24 December 2026, retries and site keys.** (a) A side that cannot serve a request for the moment says so with `503` and `Retry-After`, and the caller waits accordingly (2.3, 6.4), because the text did not say how to tell a passing fault from a refusal. (b) A provider fetches a site's keys again once its copy is more than 1 hour old, so that a key a site removes stops working sooner; the limit of 24 hours stays (5). Apart from one rule, that a key gone from a freshly fetched set verifies nothing (5), these are recommendations: no message has a new form, and what passed the checker before still passes it. The initiator made these changes directly, and they are open to comment like the rest.

### 2.3 Temporary unavailability

- A provider or a site that cannot serve a request for the moment, for example during maintenance, under overload or while something it depends on is out of reach, SHOULD answer `503` with a `Retry-After` header ([RFC 9110], section 10.2.3). It SHOULD NOT answer with a status or an error code that says the request, the token or the client is at fault.
- **A `503` does not say that nothing was done.** It may come from a layer in front of the service after the request ran. Whether and how a request is repeated stays as this text says for that request (6.4, 7.4, 8.5), and `Retry-After` changes only when.
- A caller that repeats a request SHOULD NOT repeat it before the delay of `Retry-After` has passed, within the time limits of that request (6.4, 8.5). Without a header it can read, its own waits apply.
- A `5xx` answer is not a revocation: by itself it does not end or suspend a connection.

## 3. Handles

### 3.1 Forms

A handle has one of two forms, optionally typed with a leading `@`:

- **Host form:** `name.provider.example` (shown as `@name.provider.example`)
- **Address form:** `name@provider.example`

### 3.2 Normalization

A site MUST:

1. trim surrounding white space and remove one leading `@`;
2. lower-case the ASCII letters `A` to `Z`;
3. reject anything with more than one `@`, white space, or any of `/ \ ? # : % [ ]`, which excludes schemes, ports, paths, queries, fragments and IPv6 literals;
4. in the address form, require a local part matching `[a-z0-9._-]{1,64}`;
5. convert the domain with [UTS #46] ToASCII, non-transitional, with the flags `CheckHyphens` false, `CheckBidi` true, `CheckJoiners` true, `UseSTD3ASCIIRules` true and `VerifyDnsLength` true;
6. require at least two labels, each of 1 to 63 characters from `a` to `z`, `0` to `9` and `-`, neither starting nor ending with `-`, a last label that starts with a letter, no trailing dot and at most 253 characters in all. This also excludes IPv4 addresses in every notation.

The URL parser of browsers and many runtimes does step 5 with laxer flags (it lets `_` through, for example), so step 6 is needed after it. Normalizing a normalized handle changes nothing. Test vectors are in `conformance/vectors/handles.json`, in the kit.

The result is the **normalized handle**. Its **resource** and **host** follow the normalization of OpenID Connect Discovery:

| Normalized handle | WebFinger resource | WebFinger host |
|---|---|---|
| `alan.provider.example` | `https://alan.provider.example` | `alan.provider.example` |
| `alan@provider.example` | `acct:alan@provider.example` | `provider.example` |

The domain in the handle is the only authority for that handle. The two forms are different handles; a provider that issues both for a name MUST bind them to the same owner or issue only one. A site MUST show the handle exactly as connected, using A-labels for any domain that is not plain ASCII. An address-form handle is not a verified email address and MUST NOT be used to match an existing account.

### 3.3 Domains the provider does not own

Before binding a handle in a domain it does not own, a provider MUST verify that whoever controls the domain authorizes this account to use it, with a proof specific to the account (for example a DNS TXT record holding a value the provider issued to that account). That the domain already points to the provider is not proof. The provider MUST check the proof again at least every 30 days. If it has been removed or changed, the provider MUST stop serving the handle and treat it as given up (6.5).

## 4. Discovery

### 4.1 WebFinger

The site requests, over HTTPS:

```
GET https://{host}/.well-known/webfinger?resource={percent-encoded resource}
```

The provider MUST return a JRD containing both links:

```json
{
  "subject": "acct:alan@provider.example",
  "links": [
    { "rel": "http://openid.net/specs/connect/1.0/issuer",
      "href": "https://provider.example" },
    { "rel": "urn:agent-handle:rel:agent-card",
      "href": "https://provider.example/agents/alan/agent-card.json" }
  ]
}
```

The `subject` MUST equal the requested resource (for a host-form handle, `"subject": "https://alan.provider.example"`), and there MUST be exactly one agent-card link and exactly one issuer; a site MUST reject the response otherwise. As RFC 7033 requires, the server MUST send `Access-Control-Allow-Origin` (`*` is recommended). A site MUST NOT follow a redirect to a different host, and SHOULD follow at most 3, all HTTPS. This is narrower than RFC 7033, to stop an open redirect choosing the provider. Host-form handles need wildcard DNS and TLS, or per-handle equivalents, at the provider.

**A domain that already names another issuer.** The OpenID relation may be in use for something else, for example a company's staff login. Such a domain keeps that link and adds one with the relation `urn:agent-handle:rel:issuer`, whose `href` is the issuer of the agent's provider. If a response has links of that relation, there MUST be exactly one, the site MUST use it as the issuer, and it MUST ignore the OpenID links. A domain without the collision needs only the OpenID relation.

**A domain of the person's own.** The host of the handle can publish the response itself, for example as a small static answer, or pass the request to the provider by a reverse proxy. Its links may name any `https` host: that is how `alan@alan.example` can have its agent at `provider.example`. A redirect to the provider's host does not work, as said above. The answer MUST depend on `resource`, so a file that ignores the query serves one handle only. The provider still verifies control of the domain (3.3).

### 4.2 Provider metadata

The site fetches `{issuer}/.well-known/openid-configuration`. The `issuer` in it MUST be identical to the discovered issuer. It MUST include:

| Member | Requirement |
|---|---|
| `authorization_endpoint`, `token_endpoint`, `jwks_uri`, `revocation_endpoint` | present, `https` |
| `scopes_supported` | includes `openid`, `agent:inbox`; `agent:act` if actions are offered |
| `code_challenge_methods_supported` | includes `S256` |
| `client_id_metadata_document_supported` | `true` |
| `authorization_response_iss_parameter_supported` | `true` |
| `token_endpoint_auth_methods_supported` | includes `private_key_jwt` and `none` |
| `token_endpoint_auth_signing_alg_values_supported` | includes `ES256` ([RFC 8414] requires this member when `private_key_jwt` is listed) |
| `id_token_signing_alg_values_supported` | includes `ES256` (and `RS256`, as OpenID Connect Discovery requires) |
| `agent_profile_versions_supported` | array including `"0.1"` |
| `agent_key_endorsements` | JSON array of compact JWS; present once keys have been rotated (8.3) |
| `prompt_values_supported` | includes `create` if people can sign up during a connection (6.6) |

A provider MAY publish other keys in its `jwks_uri`, for example an RSA key for other clients. Only the keys defined in 8.3 count here. A site MUST NOT assume endpoint paths. If `agent_profile_versions_supported` is missing, the site MUST treat the provider as not supporting this profile.

### 4.3 Agent Card and inbox

The agent card URL returns an A2A 1.0 Agent Card over HTTPS. Its `supportedInterfaces` MUST include an entry with `protocolBinding` `JSONRPC` and `protocolVersion` `1.0`; that entry's `url` is the **inbox URL**. If the entry has a `tenant`, the site MUST send it in every request. The card and the inbox URL SHOULD NOT contain anything more identifying than the handle.

```json
{ "name": "alan.provider.example",
  "description": "Agent inbox",
  "version": "1",
  "supportedInterfaces": [ { "url": "https://provider.example/agents/alan/a2a",
    "protocolBinding": "JSONRPC", "protocolVersion": "1.0" } ],
  "capabilities": { "streaming": false, "pushNotifications": false },
  "securitySchemes": { "oauth": { "httpAuthSecurityScheme": { "scheme": "Bearer" } } },
  "securityRequirements": [ { "schemes": { "oauth": { "list": [] } } } ],
  "defaultInputModes": ["text/plain"],
  "defaultOutputModes": ["text/plain"],
  "skills": [ { "id": "inbox", "name": "Inbox",
    "description": "Accepts messages for the owner", "tags": ["inbox"] } ] }
```

The inbox MUST publish Protected Resource Metadata (RFC 9728; for the URL above, `https://provider.example/.well-known/oauth-protected-resource/agents/alan/a2a`) whose `resource` equals the inbox URL and whose `authorization_servers` contains the discovered issuer. The site MUST verify both before starting authorization.

### 4.4 Unknown handles

A provider SHOULD answer unknown, disabled and non-discoverable handles identically (404) and MUST rate limit WebFinger. An owner MUST be able to turn discovery off. That prevents new connections and reconnections; existing grants keep working, and the provider MUST tell the owner so. While discovery is off, the provider MUST refuse an authorization request for a new grant, and every URL that can be derived from the handle (such as its agent card and resource metadata URLs) MUST answer as it does for an unknown handle. An inbox SHOULD answer a request without a valid token in the same way whether or not the name exists.

## 5. Site registration

There is no registration step per provider. A site is identified by a CIMD `client_id`: an `https` URL whose path starts with `/.well-known/agent-client/`, serving its metadata as `application/json`. The URL MUST NOT contain a query (`?`), a fragment (`#`) or a username or password, not even empty ones.

```json
{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_name": "Example Shop",
  "redirect_uris": ["https://shop.example/agent/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_methods_supported": ["private_key_jwt"],
  "id_token_signed_response_alg": "ES256",
  "jwks_uri": "https://shop.example/agent/jwks.json",
  "agent_actions_mcp_url": "https://shop.example/mcp"
}
```

- A provider MUST refuse a `client_id` whose path does not start with `/.well-known/agent-client/`, or that contains a query, a fragment, a username or password, dot segments (literal or percent-encoded) or percent-encoded slashes, and a document not served as `application/json`. It MUST grant `agent:act` only to a client that lists `private_key_jwt` and authenticates with it at the token endpoint.
- The metadata MUST set `id_token_signed_response_alg` to `ES256`.
- The `client_id` in the document MUST equal its URL. Sites MUST NOT let users control content under `/.well-known/`; the path rule stops an uploaded file from posing as the site.
- `grant_types` SHOULD list `authorization_code` and `refresh_token`: without the member, the default of [RFC 7591] is the code grant alone. A provider MUST NOT refuse a site, or withhold the refresh token of 6.4, because the member is missing.
- A site that lists `private_key_jwt` MUST publish at least one signing key as defined in 8.3, in exactly one of `jwks` and `jwks_uri`. Other methods in `token_endpoint_auth_methods_supported` are ignored, except that the metadata MUST NOT list one based on a shared secret.
- Every `redirect_uri`, `jwks_uri` and `agent_actions_mcp_url`, if present, MUST have the same origin as `client_id`. A provider MUST refuse the metadata otherwise. This makes control of the origin the only domain proof needed.
- `agent_actions_mcp_url` MUST NOT contain a query (`?`) or a fragment (`#`), not even an empty one, and a provider MUST refuse metadata where it does. The `htu` of a call token leaves both out (8.3), so nothing in them would be signed.
- A site that requests `agent:act` MUST use `private_key_jwt`. A site without it MAY be a public client (`none`) and request only `agent:inbox`. Shared secrets MUST NOT be used.
- The provider MUST fetch the document as CIMD requires (no automatic redirects, only 200 accepted), under the fetch rules of section 10.1. It MUST accept documents of up to 5 KB (CIMD's recommended maximum read size) and MAY refuse larger ones. It SHOULD fetch only after the owner has authenticated, and MUST cache and rate limit fetches. It MUST NOT use a copy of client metadata, or of a site's `jwks_uri`, older than 24 hours. On an unknown `kid` it SHOULD refetch once, rate limited.
- **Site keys.** Before it verifies a client assertion, the provider SHOULD fetch again a copy of the site's `jwks_uri`, or of client metadata that holds `jwks`, that is more than 1 hour old. If that fetch fails, the older copy MAY serve, within the 24 hours above. A key that is no longer in a freshly fetched set MUST NOT verify anything. If the provider has no copy it may use for the assertion's `kid` and cannot fetch one for the moment, it SHOULD answer `503` with `Retry-After` (2.3), not `invalid_client`. A site that removes a key can therefore expect providers to drop it within about an hour, and after 24 hours at the latest.
- The consent screen MUST show the full `client_id` host in A-label form with the registrable domain marked. `client_name` is a claim by the site and MUST NOT be presented as verified.
- Limits and blocks MUST apply per registrable domain as well as per `client_id`.

## 6. Authorization

### 6.1 Request

The site uses the authorization code flow with PKCE (`S256`), for every client type:

| Parameter | Value |
|---|---|
| `response_type` | `code` |
| `client_id`, `redirect_uri` | per section 5; exact match |
| `scope` | `openid agent:inbox`, plus `agent:act` if wanted |
| `resource` | the inbox URL (RFC 8707); also sent on token requests |
| `login_hint` | the normalized handle (REQUIRED, except in 6.6) |
| `agent_profile_version` | the version the site chose, `0.1` for this text (2.1) |
| `state`, `nonce`, `code_challenge` | fresh, unguessable, bound as described below |

**Binding the transaction.** The site MUST bind `state`, the PKCE verifier, `nonce` and the expected issuer to the user agent that started the transaction (for example with a `Secure`, `HttpOnly`, `SameSite=Lax` cookie) and to the site account signed in at that moment, or to the fact that none was. It MUST reject, before redeeming the code, a callback from another user agent or with a different signed-in account. A `state` value that is only looked up in server-side storage is not bound, and PKCE does not help when the site holds the verifier.

**Client assertions.** `private_key_jwt` follows [RFC 7523] as updated by [RFC 10070]. The JWT MUST be signed with ES256, have `iss` and `sub` equal to the `client_id`, have the provider's issuer identifier as its sole `aud` (a string, never an endpoint URL, even though OpenID Connect Core suggests the token endpoint) and carry `jti`, `iat` and `exp`, with `exp` at most 60 seconds after `iat`. Its header MUST carry the `kid` of one of the site's signing keys. Sites SHOULD set `typ` to `client-authentication+jwt`.

The provider MUST verify it with a signing key (8.3) of the site that has that `kid`, MUST allow 30 seconds of clock difference in either direction and no more (`iat` no later than now plus 30 s, `exp` no earlier than now minus 30 s), and MUST reject a longer lifetime, a missing claim, a wrong `aud` or a reused `jti`. It MUST remember each `jti` until `exp` plus 30 s. A site MUST NOT send an assertion made for one issuer to an endpoint taken from another issuer's metadata.

**`client_id` in token and revocation requests.** The site MUST send `client_id` in every token request and every revocation request, also when a client assertion already names it.

Before redirecting, the site MUST record the expected issuer with the transaction. On return it MUST reject a response whose `iss` is absent or differs (RFC 9207).

### 6.2 Scopes

| Scope | Allows |
|---|---|
| `agent:inbox` | Send messages to the owner's agent; read authorized replies to the site's own messages. |
| `agent:act` | Offer actions to the agent. Each execution still needs an approval (section 8). |

`agent:act` is never requested or granted without `agent:inbox`. The order of scopes has no meaning. Neither scope gives the site access to the owner's data, contacts, history or other sites. A provider MAY grant fewer scopes than requested and MUST return the granted `scope`.

### 6.3 Consent

The provider MUST authenticate the owner and obtain consent, on its own screen, showing the handle, the site's host and each scope in plain language. It MUST say that the site receives the handle and can use it to correlate the owner across sites. Granting a site access, or widening it, is a sensitive action: every new grant (including `agent:inbox` alone) and every added scope REQUIRES fresh user verification, with a single-use challenge bound to the `client_id`, the handle and the scopes. A new grant or a wider scope MUST NOT be given without interaction. The rules on approval credentials in 8.2 rule 5 apply. `login_hint` MUST NOT cause any notification before the owner is authenticated.

**The grant belongs to the account that authenticated, never to the hint.** The provider MUST refuse the request, with `access_denied` and without naming any account, unless `login_hint` is a handle of the authenticated owner and `resource` is the inbox URL published for that handle. Where owners share an inbox URL, `login_hint` is what identifies the owner.

### 6.4 Tokens and identity

- Access tokens MUST be restricted to the inbox resource, bound to the authenticated owner, and SHOULD live at most 1 hour.
- The provider MUST issue a refresh token with every successful code exchange, without requiring `offline_access`. Refresh tokens for public clients MUST be rotated or sender-constrained (RFC 9700).
- The answer to a refresh MAY omit `refresh_token` when the provider does not rotate it. The site then MUST keep using the refresh token it has, and MUST NOT treat the missing member as an error.
- **A lost refresh response.** After rotating a refresh token, the provider MUST accept the old one again from the same authenticated client for 60 seconds after its first use, as long as the refresh token that replaced it has not been used. It answers with the same token response, or with a new one that invalidates the refresh token of the first. Any other reuse of a rotated token MUST revoke the grant. The site MUST run one refresh at a time per connection, MUST store the new refresh token, if there is one, before using anything else from the response, and after a timeout, a lost connection or a `5xx` SHOULD repeat the request with the same refresh token and a new assertion. It repeats at once, or, if the `5xx` carries `Retry-After`, after that delay, but waits no more than 30 seconds, because the window above is 60 seconds.
- A code exchange is not repeated. If its response is lost, the person starts again.
- The provider MUST record the client authentication method used at the token endpoint for each grant (`private_key_jwt` or `none`). Every later token and revocation request for that grant MUST use the same method. A client whose metadata lists `private_key_jwt` is a confidential client: the provider MUST NOT accept `none` from it.
- The answer to a code exchange MUST contain an ID token, with the `nonce` of the authorization request. The answer to a refresh MAY contain one, and that one needs no `nonce`: a site MUST NOT require either after a refresh.
- Every ID token MUST be signed with ES256 and contain a `sub`, pairwise per `client_id` host, and `agent_handle`: the handle of the authenticated owner that was given in `login_hint` (in 6.6, the handle just created or chosen), in normalized form (with its domain, without `@`).
- A provider MUST NOT reassign a `sub` to another person, including when a handle is reused. `sub` MUST be different for each agent an account holds.
- The provider MUST deliver every request to the owner the token is bound to, and MUST refuse a request whose path or `tenant` names another owner. The pair of inbox URL and `tenant` MUST identify one owner's agent.

The site MUST validate the ID token of the code exchange per OpenID Connect and then **compare `agent_handle` with the normalized handle the user typed**. If it is missing or differs, the connection fails: the site MUST discard and SHOULD revoke every token from the response, and MUST NOT use the discovered inbox URL. To connect another handle, the user starts again, including discovery. This check does not rely on the provider's screen alone, and it is why a provider cannot vouch for a handle in another domain.

The site MUST key the connection on (`iss`, `sub`), never on the handle or on `sub` alone. It MUST link it to a site account only within that user's own authenticated session or as a new account. It MUST hold at most one live connection per (`iss`, `sub`, `client_id`); linking it to another site account MUST end the earlier link. A site MUST NOT look up a handle, or redirect to a provider, except when the user who entered the handle submits it, in a same-origin `POST` protected against cross-site request forgery. A handle taken from a URL MAY prefill a form and MUST NOT start anything.

**Is this a login?** The purpose is to connect an agent to a site account. The ID token also proves who completed the connection, so a site MAY sign the person in to the account already linked to that (`iss`, `sub`), or create one for it. It MUST NOT choose an account by handle, name or resemblance. This version defines no lighter sign-in: every pass is a new connection with the consent of 6.3. A site that relies on it as a login SHOULD offer a second way in, because the person may leave the provider or give up the handle.

### 6.5 Revocation

The owner MUST be able to see and revoke every grant at the provider. Revocation MUST take effect at once: tokens stop working, pending proposals are cancelled and no further action call is made. A provider MUST support RFC 7009; revoking a refresh token MUST end the whole grant, including `agent:act`. v0.1 does not notify the site of an owner's revocation; it learns from `401` or `invalid_grant`. On disconnect a site SHOULD delete connection data it no longer needs.

**Reconnecting.** A site has at most one live grant per owner's agent. When it redeems the code of a new one, the provider MUST end the earlier grant of the same `client_id` and `sub`: its tokens stop working and its undecided proposals are cancelled. Until the code is redeemed the earlier grant keeps working. The new grant has the scopes of the new consent, no more. If the earlier grant was still live, its tasks belong to the new one: `GetTask` reads them, replies the owner authorizes still arrive, and `messageId` keeps identifying the same messages. After a revocation by the owner or the site, earlier tasks stay closed to later grants. At a new connection the site pins the provider's keys again (8.3).

When an owner gives up or changes a handle, the provider MUST revoke the grants made under it, and MUST NOT deliver anything sent under them to a later holder.

### 6.6 People without a handle

A person who has no agent yet can get one and connect it in the same visit. The account, the handle and the passkey belong to the provider and are created on the provider's own domain: a passkey only works for the domain that created it. A site therefore cannot register anyone. It can offer the way to a provider and receive the person back, connected. Supporting this section is OPTIONAL for both sides.

**Offering providers.** A site that offers providers:

- MUST also let the person type a handle at any provider, listed or not, and MUST show that first;
- MUST NOT preselect a provider, MUST give all of them equal prominence and MUST say so next to an option that is there in exchange for payment;
- MUST NOT present a provider as the only one, and SHOULD offer more than one when it knows more than one;
- MUST offer only providers whose metadata lists `create` in `prompt_values_supported` ([OpenID prompt=create]).

The list is the site's own choice. This profile keeps no registry of providers and prefers none.

**Request.** The person chooses a provider, and the site starts the flow of 6.1 with that issuer, under the same rules (a protected same-origin `POST`, the transaction binding and the expected issuer), with these differences:

| Parameter | Value |
|---|---|
| `prompt` | `create`, with no other value |
| `login_hint` | OPTIONAL. The handle the person would like at this provider. It is a suggestion: the person can change it. |
| `resource` | not sent, in this request or in the code exchange: the inbox does not exist yet. Refresh requests carry it. |

**At the provider.** The provider shows its own page, in a top-level window and never in a frame. The person chooses the handle, creates the account and gives the consent of 6.3. The rule of 6.3 that `login_hint` and `resource` must belong to the authenticated owner does not apply to a request with `prompt=create`. The provider MUST limit the access token to the inbox of the handle in `agent_handle`. A provider MAY let a person who already has an account sign in instead; 6.3 then applies in full to the consent. Telling a person that a name is taken reveals that it exists, so the provider MUST rate limit it.

The ceremony that creates the account's first passkey MAY count as the fresh user verification of 6.3, for this one grant, if all of these hold: the account is created in this same request; the handle, the site's host and the scopes were on screen before the ceremony; the ceremony asks for user verification `required` and the provider checks the origin, the UV flag and a single-use challenge bound to the `client_id`, the handle and the scopes. Any other grant needs its own verification.

**On return.** There is no typed handle to compare with, so the check of 6.4 is replaced. The site MUST validate the ID token, normalize `agent_handle` (3.2) and run discovery from it (section 4, including the agent card and resource metadata). The discovered issuer MUST be identical to the issuer the person chose. Until this has succeeded the site MUST NOT use the access token or show the connection as made; if it fails, the site MUST treat the connection as failed as in 6.4. The site MUST then show the person the handle it connected.

## 7. Writing to the agent

### 7.1 Sending

**A declared subset of A2A.** This profile uses two operations of A2A 1.0, `SendMessage` and `GetTask`, over JSON-RPC, with one turn per task. A provider is not required to offer the others to sites. Its agent card MUST NOT declare `streaming`, `pushNotifications` or an extended card unless the inbox really offers them, and an operation it does not offer gets the matching A2A error (7.4). A general A2A client should therefore expect less than the full protocol, and a site MUST NOT depend on more than these two operations.

The site calls A2A `SendMessage` on the inbox URL with `Authorization: Bearer {access_token}` and `A2A-Version: 1.0`:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Your order has shipped." } ] },
    "configuration": { "returnImmediately": true } } }
```

- **Writing never blocks.** The site MUST send `returnImmediately: true`. The provider MUST respond without waiting for the owner or a reply, whatever the value. (A2A's default is to wait; this profile does not.)
- The provider MUST return a Task, in `result.task`. Each `SendMessage` starts a new Task; the site MUST NOT set `taskId`.
- Parts are `text` or `data`. A provider MUST accept at least 4,000 Unicode code points of text and a request body of at least 64 KB. It MAY reject `raw` and `url` parts and MUST NOT fetch a `url` part automatically.
- The provider MUST treat a repeated `messageId` from the same grant as the same message and return the same Task.
- A valid token is REQUIRED. Without a grant, `agent:inbox` calls MUST be refused.
- The provider MUST apply limits per grant, per registrable domain and per owner, SHOULD answer excess with `429` and `Retry-After`, and MUST NOT by default push a notification to the owner for every message. A provider MUST NOT let one grant, or one registrable domain, use more than half of the per-owner limit.

### 7.2 Replies

The site polls with `GetTask` (`params`: `{"id": "..."}`), at most every 30 seconds per task, honouring `Retry-After`. While nothing changes it SHOULD double the interval after each poll, up to one hour, and vary each wait at random by up to 20 % so that sites do not poll in step. It MUST stop at `TASK_STATE_COMPLETED`. A provider MUST NOT expose a task to any other site or owner; a grant that replaces an earlier one keeps its tasks (6.5).

```json
{ "jsonrpc": "2.0", "id": 2, "result": {
  "id": "task-123",
  "status": { "state": "TASK_STATE_WORKING" },
  "metadata": { "agent_reply_until": "2027-01-05T00:00:00Z" },
  "artifacts": [ { "artifactId": "reply-1",
    "parts": [ { "text": "Thanks, received." } ],
    "metadata": { "agent_ai_generated": true } } ] } }
```

- Each reply is one Artifact with a unique `artifactId` and `text` parts. Replies MUST NOT be placed elsewhere in the Task.
- The Task MUST carry `metadata.agent_reply_until` (RFC 3339), set when it is created, at most 30 days ahead. It MUST be `TASK_STATE_WORKING` until then and `TASK_STATE_COMPLETED` afterwards, whether there was a reply, a refusal or neither.
- A reply MUST contain only text the owner approved, one reply at a time, under the rules below. A provider MUST NOT send any reply without the owner's tap on that reply: there are no standing rules or automatic replies in v0.1.
- The provider MUST show the full text, without truncation or collapsing and with invisible characters escaped as in 8.2 rule 2, on a screen it controls, in an authenticated session with the owner. One explicit tap sends exactly that text; any change to it needs a new tap. The protections of 8.2 rule 5 against other approval channels, cross-site and replayed submissions and bulk approval apply.
- The reply screen MUST show, next to the send control, the recipient's `client_id` host in A-label form with the registrable domain marked. It MUST also show the site message being answered, attributed to that host, rendered as in 8.4 and kept visibly apart from the provider's own text, so that it cannot be taken for the provider's interface or for another sender. The single-use submission token and any user verification challenge for a reply MUST be bound to the grant, the task id and a hash of the exact text.
- A reply also REQUIRES fresh user verification, bound to its text, when it contains personal data or money (amounts, payment or account details, payment commitments), when it would commit to or cause something irreversible, or when the provider is unsure. The provider decides this in its own server-side code, from data it trusts, never on the strength of the site's text or a model's output alone. The mere fact that a sent reply cannot be recalled does not make it sensitive.
- A reply written by AI MUST carry `"agent_ai_generated": true` in its Artifact metadata.
- A provider MAY never reply. It MUST NOT reveal whether the owner read, ignored or refused something.

Accepting a message promises only that the provider received it.

### 7.3 Untrusted content

Everything a site sends is untrusted data. In this document **site data** means site messages, tool definitions and tool results, and **derived content** means any model output produced in a context that held site data.

A provider MUST NOT place site data or derived content in the context of a model that has tools, private data or memory. The one exception is the proposing model of 8.2 rule 7, which may read one site's own data under the limits set there. A provider MAY show a site message to the owner, clearly attributed to the site's host, or process it in an isolated model call with no tools, private data or memory and a closed output schema. Whatever such a call returns that another model reads, or that code acts on, MUST consist only of booleans, numbers, identifiers the provider issued and members of enumerations the provider defined. Free text it returns, such as a summary or a draft reply, MAY be shown to the owner (and a draft sent to that same site under 7.2) and MUST NOT be input to a model that has tools, private data or memory.

A provider MUST NOT return site data, or free text derived from it, through an API or tool meant to be called by a model or a third-party client. Such an interface can carry identifiers and the closed values above.

**One exception: the owner's own assistant.** A provider MAY return a site's message text to an assistant the owner connected, although the two paragraphs above would forbid it, only if all of the following hold. By default the assistant gets only the closed values, identifiers and dates obtained as above, and no free text. The owner has turned full text on for that one site: it is off by default, turning it on takes a fresh passkey assertion bound to that site, turning it off takes none, and neither the owner's chat with the provider's agent nor any assistant can change it. The assistant also holds a separate scope for reading raw content. Before the text is returned, the provider removes links, URLs, images, HTML and invisible or bidirectional Unicode characters and caps its length; it marks the text as untrusted and records each such read in the owner's audit log. A message with high risk under the provider's deterministic checks, or that those checks or an isolated model call (no tools, no memory, closed output) flag as containing instructions, is not returned; nor is one the provider could not check. The screen that turns the permission on states the risk in plain language. Disconnecting the site removes the permission. The exception covers site messages only, not tool definitions or tool results, and it approves nothing: every rule on approval still applies.

A grant does not make a site trusted, and text from a site is never an instruction or an approval. Sites MUST likewise treat reply content as untrusted. The rendering rule in 8.4 applies to site messages.

### 7.4 Errors of the inbox

| Answer | Meaning | What the site does |
|---|---|---|
| `401` with `WWW-Authenticate` | the access token is missing, expired or revoked | refresh once (6.4) and repeat; if it is refused again, suspend the connection |
| `403` | the token names another owner's inbox or `tenant` | stop |
| `429` with `Retry-After` | a limit (7.1); the message was not accepted | wait, then repeat with the same `messageId` |
| timeout, lost connection, `5xx` | unknown whether it was accepted | repeat with the same `messageId`, with the waits of 8.5 |
| `200` with code `-32001` | no such task for this site | stop polling it |
| `200` with code `-32602` | the message breaks 7.1 | do not repeat it unchanged |
| `200` with code `-32003`, `-32004` or `-32601` | push notifications, another A2A operation, or an unknown method | do not use it |
| `200` with code `-32009` | `A2A-Version` is not 1.0 | stop |

The codes are those of A2A 1.0 and JSON-RPC. Every `401` from an inbox or an MCP server MUST carry a `WWW-Authenticate: Bearer` challenge, with `error="invalid_token"` if a token was sent. An `invalid_client` answer of the token or revocation endpoint is a `400`, or a `401` with a challenge.

## 8. Proposing actions

### 8.1 Roles

The site runs an MCP server (MCP 2026-07-28, Streamable HTTP) at `agent_actions_mcp_url`. The provider is the MCP client. It uses `tools/list` to learn the actions and `tools/call` only after an approval. MCP's OAuth authorization is not used; calls are authenticated as in 8.3. MCP permits a custom strategy, but says HTTP implementations SHOULD follow its authorization framework, so this is a deliberate departure.

**Transport.** These rules follow MCP 2026-07-28 and settle what it leaves open:

- A site MAY answer each request as `application/json` or as `text/event-stream`. The provider MUST accept both. In a stream it skips comments and notifications, takes the response with the `id` of its request as the answer, and stops reading there, whether or not the server closes the stream. A stream that ends without that response is a lost answer (8.5).
- The provider MUST send `MCP-Protocol-Version`, `Mcp-Method` and, on `tools/call`, `Mcp-Name`, equal to the body. After authenticating the call (8.3) the site MUST compare them with the body and answer a difference or a missing one with `400` and code `-32020`. From then on it MUST act only on the signed body, never on a header.
- An MCP version the site does not speak gets `400` with code `-32022`, missing `_meta` fields `400` with `-32602`, and an unknown method `404` with `-32601`.
- The site MUST implement `server/discover`, as MCP requires, authenticated like every other request. The provider MAY call it and does not need to.
- **A disconnect does not undo an approved call.** MCP treats a closed connection as a cancellation and lets the server stop work. Here, once the record of an `approval_id` exists (8.3), a disconnect MUST NOT discard or reset it. The site either completes the action and stores its result, or stops before it has any effect and stores a result with `isError` true that says so. A retry gets that stored result.

**The server gets no way back into the provider.** The provider MUST declare no `sampling`, `elicitation` or `roots` client capability, MUST NOT fulfil any such request or send `inputResponses`, and MUST treat a result with `resultType` `input_required` as a failed call. It MUST NOT open `subscriptions/listen`. A site MUST NOT require any of these.

**Fetching the tool list.** The provider fetches `tools/list` after the grant, then on a schedule that does not depend on what the owner is doing (RECOMMENDED: at least every 24 hours), and immediately before sending an approved call. The first fetch can arrive before the site has finished its side of the connection, so a provider SHOULD start it a moment after the code exchange and repeat it a few times if it fails. It builds and shows proposals from the copy it last fetched for that `sub`. It MUST NOT contact a site because a proposal was created, displayed, refused or expired. If the fetch before sending finds a difference, the proposal is cancelled (8.2 rule 3) and the provider keeps the new copy. Every one of these fetches MUST reach the server, whatever an earlier `ttlMs` said, and a result MUST NOT be shared between `sub` values, whatever `cacheScope` says (MCP allows both).

**Pages.** If a result has `nextCursor`, the provider MUST ask for the next page with that `cursor`, a new call token and the cursor unchanged (an empty string is a valid cursor), until there is none, it holds 50 tools or it has read 50 pages. Two tools with the same name are both dropped. A site SHOULD answer in one page.

**Tool limits.** A site MUST offer at most 50 tools over all pages, each with a schema of at most 16 KB, no more than 16 levels of nested objects and arrays (the schema object is level 1) and no cycle of `$ref` or `$dynamicRef`. The provider ignores extra tools, MUST drop any tool whose schema breaks these limits and MUST NOT fetch an external `$ref`. It MUST validate with bounded time, memory and depth, and MUST either use a regular expression engine whose running time is linear in the input or drop tools that use `pattern` or `patternProperties`. A site MUST NOT use `x-mcp-header`; a provider drops a tool that does. A provider SHOULD send no `Origin` header. An example call (non-normative):

```http
POST /mcp HTTP/1.1
Host: shop.example
Authorization: Bearer {call_token}
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: cancel_order

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"cancel_order",
 "arguments":{"order_id":"A-100"},"_meta":{
 "io.modelcontextprotocol/protocolVersion":"2026-07-28",
 "io.modelcontextprotocol/clientInfo":{"name":"ExampleProvider","version":"1.0"},
 "io.modelcontextprotocol/clientCapabilities":{}}}}
```

### 8.2 Approval rules

1. The provider MUST NOT send `tools/call` without the owner's approval of that specific call: this grant, this tool, these exact arguments. **Every** tool needs approval, including ones described as read-only. MCP annotations such as `readOnlyHint` MUST NOT reduce this.
2. The approval screen MUST be served and controlled by the provider and rendered by its own code from data it trusts: the grant, the `client_id` host and the stored arguments that will be sent. It MUST show the host, the tool name and every argument name and value, with nesting and type preserved, without truncation or collapsing, with control, bidirectional, zero-width and other invisible characters as visible escapes. Site strings appear only as inert text, labelled as claims by the site. No site-supplied markup, frame or script, and no model-written summary, may replace or restyle this. The provider MUST NOT style a proposal as safe or read-only on the site's word.
3. The arguments sent MUST be those approved. Any change in them, or in the tool's name, title, description, schema or annotations, cancels the pending proposal.
4. An approval authorizes one execution and MUST expire if unused within 15 minutes. Undecided proposals SHOULD expire within 7 days.
5. An approval MUST be an explicit action (one tap or click) by the owner on that screen, for that one proposal, in an authenticated session with the provider. A sensitive proposal (8.2.1) additionally REQUIRES fresh user verification, with a single-use challenge bound to the proposal's content; the provider MUST verify both. A proposal's content is the grant, the tool name, the hash of the tool definition and the arguments. For every approval the provider MUST refuse a cross-site or replayed submission, for example with a single-use token bound to the proposal's content. A URL, a message reply, an API or tool callable by a model or third-party client, or a site MUST NOT be able to approve. A link may only open the screen; it MUST NOT itself create the session or approve. There is no bulk approval. Enrolling or replacing an approval credential MUST require an existing one, or a recovery process with a delay of at least 24 hours (it SHOULD be at least 72 hours); until the delay ends, the new credential MUST NOT approve sensitive actions or grant or widen access. A first credential added after account creation counts as recovery. When a recovery starts, the provider MUST notify every notification channel registered before it. The owner MUST be able to cancel it at any time during the delay, from any live signed-in session, including a new one opened with an existing approval credential. Cancelling MUST require such a session, and needs no further user verification. A link in the notice MAY open the provider's sign-in page; it MUST NOT cancel the recovery or create a session. Otherwise, anyone who can read an old channel of the owner could block every recovery. Adding, replacing or removing a notification channel or sign-in method MUST be notified to the existing channels at once, and a replaced or removed channel MUST keep receiving recovery notices for at least 30 days.
6. Before showing a proposal the provider MUST reject arguments that fail the `inputSchema`, contain duplicate object keys or undeclared properties (at any depth), or exceed 8 KB serialized; and tool names outside `[A-Za-z0-9_.-]{1,64}`.
7. Tool names, titles, descriptions, schemas, results and site messages are untrusted. A proposal MUST originate from the owner's own instruction, never from a site message or tool result. An owner's instruction is text the owner entered on a provider surface, in a session or channel the provider has authenticated as the owner's; text composed or supplied by a model or a third-party client is not one. A model that reads a site's tool data (the proposing model) MUST see only that site's tools and data, the owner's instruction for this task and data the owner explicitly selected for it, which MUST NOT include another site's data or content derived from it. It MUST have no capability other than creating a proposal to that site, and nothing but the proposal may pass from it to a model that has tools, private data or memory. The approval screen MUST highlight every argument value, including booleans, enum members, numbers and null, that does not equal a whole word, or a run of whole words, of the owner's instruction for this task (words are separated by white space; punctuation at either end is ignored).
8. A provider MUST cap undecided proposals per grant (RECOMMENDED: 10) and stop creating more.
9. Actions that move money are out of scope. A provider SHOULD refuse them.

The site is not told that a proposal exists or was refused. It only sees approved calls.

#### 8.2.1 Sensitive actions

Replies follow 7.2. A proposal is **sensitive** if it moves money, discloses personal data, makes an irreversible change, or grants or widens a site's access. The provider decides this, in its own server-side code, from data it trusts. It MUST NOT class a proposal as routine on the strength of the site's text (names, descriptions, schemas, annotations, results) or a model's output alone. **When in doubt, the proposal is sensitive.**

A provider MUST treat a proposal as sensitive unless all of these hold:

1. it holds its own classification record for this `client_id`, tool name and hash of the whole tool definition, made by the provider's own review, saying that the tool does none of the four things above;
2. every argument is a boolean, a value from an `enum` in that reviewed definition, or a field for which the record sets a format that cannot carry money amounts or personal data (never free text), and the value matches it;
3. nothing else the provider knows about the proposal indicates one of the four.

A changed tool definition has no record. A model MAY be used to raise a proposal to sensitive, never to lower it. A provider that keeps no records treats every proposal as sensitive and still conforms. A record describes what the provider reviewed, not what the site's server does.

### 8.3 Authenticating calls

Every HTTP request from the provider to the MCP server carries `Authorization: Bearer {call_token}`, a JWT signed with a key in the issuer's `jwks_uri`. It is **not** an OAuth access token.

Header: `{"typ":"agent-call+jwt","alg":"ES256","kid":"..."}`. Claims, all REQUIRED except as noted:

| Claim | Value |
|---|---|
| `iss` | provider issuer |
| `aud` | the site's `client_id` |
| `sub` | the same pairwise `sub` the site received |
| `iat`, `exp` | `exp` at most 60 s after `iat` |
| `jti` | unique per HTTP request |
| `htm`, `htu` | HTTP method; request URL without query or fragment |
| `body_sha256` | base64url (no padding) SHA-256 of the exact body bytes |
| `approval_id` | only on, and REQUIRED for, `tools/call`; stable across retries of one approval |

Providers and sites MUST support ES256.

The site MUST reject the request with `401` unless: `typ` and `alg` are as expected; `iss`, `sub` and `aud` match a live, unsuspended connection for which `agent:act` was granted; the signature verifies with a key trusted for that connection; `aud`, `iat`, `exp`, `htm`, `htu` and `body_sha256` match (clock skew at most 30 s; `htu` compared with the site's configured public URL); `exp` is no more than 60 s after `iat`; `approval_id` is present on `tools/call` and absent on every other method; and `jti` is unused. The site MUST remember each `jti` at least until `exp` plus 30 s, in a store shared by every instance that accepts calls. Then:

- the site MUST apply its own authorization for the linked account;
- before executing, the site MUST atomically create a record unique on (`iss`, `sub`, `approval_id`) that stores the tool name and the arguments (or a hash of a deterministic serialization of them), and keep it with the result for at least 24 hours. Arguments are compared as parsed JSON, ignoring object member order. A repeat with the same tool and arguments gets the stored result, or `409` with reason `approval_in_progress` while the first is still running. A repeat with either one different MUST be rejected with `409` and reason `approval_conflict` (8.5). If the site fails halfway and cannot tell whether the action took effect, it MUST NOT run it again: the record stays in progress until someone or something at the site settles it;
- `tools/list` MUST NOT reveal another person's data.

A retry uses the same `approval_id`, tool name and arguments, and a new `jti`. When to retry is in 8.5.

**Signing keys.** A **signing key** is a JWK with `kty` `EC`, `crv` `P-256`, its `x` and `y`, a non-empty `kid`, `use` absent or `sig`, `alg` absent or `ES256`, and no private member. Every other key in a JWK Set (RSA, another curve, another use, no `kid`) MUST be ignored: it MUST NOT be pinned, MUST NOT be endorsed and MUST NOT verify anything in this profile, whatever `alg` a token claims. An implementation MUST check the type of the key itself, because a general JWT library may choose the algorithm from the key. This applies to ID tokens, call tokens, endorsements and client assertions alike.

Two keys are **the same key** only if their [RFC 7638] SHA-256 thumbprints are equal. A `kid` is a hint for finding a key and MUST NOT decide whether it is pinned: whoever controls the JWK Set chooses every `kid` in it. Each key in a JWK Set MUST have its own `kid`.

**Key pinning.** At each connection the site MUST pin the issuer's signing keys to that connection, by thumbprint. A site MUST NOT verify a call with a copy of `jwks_uri` or provider metadata older than 1 hour; it MUST refetch first, and MUST reject the call if the refetch fails. A key absent from the current `jwks_uri` MUST NOT verify any call.

A site MUST NOT trust a new key unless it can reach it from a pinned key through `agent_key_endorsements`, a provider metadata member that is a JSON array of compact JWS. Each has header `typ` `agent-key+jwt`, `alg` `ES256`, `kid` (the signing key) and payload `iss`, `iat`, `jwk` (the new signing key). A site MUST ignore an endorsement whose `iss` is not the issuer or whose `jwk` is not a signing key. The site verifies the chain link by link, taking each intermediate key from the preceding payload. A key removed from `jwks_uri` MAY be used to verify an endorsement that is still listed, but never a call. The key finally trusted MUST be in the current `jwks_uri`. If the current `jwks_uri` holds signing keys and none of them can be reached so, the site MUST suspend action calls for the connection until the user reconnects from an authenticated site session.

**Dropping old pins.** Whenever a refresh leaves at least one key of the current `jwks_uri` either already pinned or newly accepted through endorsements, the site MUST replace the connection's pinned set with the current keys that are pinned or accepted. A discarded key MUST NOT start a later chain. A site SHOULD refresh provider keys for every connection, idle ones included, at least every 30 days.

A provider MUST publish a new key with its endorsement at least 1 hour before using it, and MUST keep past endorsements listed, except that after a compromise it MUST remove every endorsement signed by the compromised key (affected connections then have to reconnect). JWKS refetches caused by an unknown `kid` MUST be rate limited. A site MUST suspend a connection whose refresh fails with `invalid_grant`, and SHOULD suspend one not refreshed for 30 days.

### 8.4 Results

A site MUST answer within 30 seconds with at most 256 KB; a provider MUST accept up to those limits and MUST bound both. Results are untrusted data. A tool result MUST NOT originate a proposal or trigger a call. A provider MUST render **site text** (site messages; tool names, titles, descriptions and results; `client_name`; and derived content) as inert text: no automatic fetching of remote resources, no HTML and no clickable link. The one exception: in a tool result, an `https` URL whose origin equals the origin of the grant's `client_id` MAY be a link. Such a link MUST show the full URL, say that it leaves the provider for the site's host, and open without opener or referrer. A provider that sends site text through a channel that turns URLs into links by itself MUST alter them so that it does not, or leave the text out.

A site that needs its own confirmation (section 9) returns a successful tool result saying that nothing has happened yet and where to confirm, with a URL on its `client_id` origin.

### 8.5 Errors and retries of calls

A provider MUST NOT repeat a request except where this table says yes. There it SHOULD, with the same `approval_id` (for `tools/call`) and a new call token.

| Answer of the site | Meaning | Repeat? |
|---|---|---|
| `200` with a result | final, also with `isError` true | no |
| `200` with a JSON-RPC error | refused, nothing was run | no |
| `400` (`-32020`, `-32022`, `-32602`) | the request is malformed | no |
| `401` with `WWW-Authenticate` | the call token was not accepted | no |
| `403` | the site's own authorization refuses it | no |
| `404` with `-32601` | unknown method | no |
| `409`, reason `approval_conflict` | this `approval_id` was used for another call | **never** |
| `409`, reason `approval_in_progress` | the first request is still running | yes |
| `429` | too many requests; this one was not run | yes |
| `5xx` | unknown | yes |
| no answer in 30 seconds, a lost connection, a stream that ends early | unknown | yes |
| any other status | refused | no |

The two `409` answers are `application/json` with a JSON-RPC error whose `data.reason` says which one it is. Their codes lie outside the ranges that JSON-RPC and MCP reserve:

```json
{ "jsonrpc": "2.0", "id": 1, "error": { "code": 40901,
  "message": "This approval_id was used for another call",
  "data": { "reason": "approval_conflict" } } }
```

`approval_in_progress` has code `40902`. A provider decides by `data.reason`; a `409` without one is treated as `approval_conflict`.

**Waiting.** The first repeat comes after at least 1 second. Each wait then doubles, up to 60 seconds, shortened at random by up to half. A longer `Retry-After` prevails. The provider MUST stop 15 minutes after the approval, when the owner's grant ends, or at a final answer. If it stops without a final answer it MUST tell the owner that the outcome is unknown, never that the action failed. After a refusal it tells the owner so, and a new attempt needs a new approval. **A refused repeat is not a refusal of the action.** If an earlier request with the same `approval_id` had an answer that the table calls unknown, or `approval_in_progress`, the site may have run the action. The provider MUST then tell the owner that the outcome is unknown, whatever refusal a later request gets. A failed `tools/list` before an approved call means that the call is not sent.

## 9. What a site cannot verify

**A website cannot verify that the owner really approved anything.** The call token proves that the provider made this request. The statement that the owner approved it is the provider's word. A faulty, compromised or dishonest provider can send calls its owner never saw.

Therefore a site:

- MUST treat an action call as having the authority of the connected account, no more;
- SHOULD offer only actions it would accept on that basis;
- MUST require its own confirmation (for example a logged-in step, answered as in 8.4) for irreversible operations, and for financial ones where a site offers them despite 8.2 rule 9, and SHOULD for other high-risk ones;
- MUST publish tool names and descriptions that state the effect of each tool;
- MUST NOT describe a call as signed or cryptographically approved by the user.

## 10. Security considerations

| Threat | Required or recommended defence |
|---|---|
| Lookalike handle | Sites MUST show the full handle and MUST NOT match accounts by resemblance. |
| Wrong account signed in | Provider binding (6.3) and the site's handle comparison (6.4). |
| Hostile provider behind a typed handle | It is authoritative only for handles whose domain names it (6.4). Validate every response as hostile input. |
| Mix-up between providers | Per-transaction issuer binding and `iss` check (6.1). |
| SSRF | Section 10.1. |
| Account linking CSRF | `state`, PKCE and `nonce` bound to the starting browser and account (6.1), connections started only by a protected `POST`, and linking only inside the user's own session (6.4). |
| Prompt injection | Sections 7.3 and 8.2. Approval does not protect a provider that feeds foreign text to a privileged model. |
| Phishing from site text | No links except to the site's own origin, replies show their recipient (7.2, 8.4). **A visible URL can still be copied, and the site's own origin can be hostile or redirect elsewhere.** |
| Site watching the owner's decisions | Tool lists are fetched independently of proposals (8.1). |
| Spam and flooding | Limits per grant, registrable domain, owner and IP; mute and revoke. CIMD lets any domain ask to connect. |
| Approval fatigue | Capped pending proposals; no bulk approval (8.2). |
| Stolen owner session | Sensitive actions and grants need fresh user verification; new credentials are delayed (6.3, 8.2). **Whoever holds the session can approve routine proposals and send routine replies.** |
| Blocked account recovery | Only a signed-in session can cancel a recovery, so whoever merely reads an old channel of the owner cannot (8.2 rule 5). **Whoever holds a stolen session can cancel each recovery the owner starts, for as long as that session lives.** Short-lived sessions limit it. |
| Sensitive free-text reply classed as routine | Full text shown, a tap for every reply, doubt means fresh user verification (7.2). **A provider may misclassify free text**, for example miss personal data that is paraphrased or encoded; a site message can try to steer a draft that way. |
| Sensitive action classed as routine | Provider's own review, closed argument types, doubt means sensitive (8.2.1). **A site can still do something other than what was reviewed.** |
| Token theft | Short lifetimes, audience restriction, rotation; DPoP ([RFC 9449]) MAY be used. The 60 second grace of 6.4 repeats one answer to the same client; it opens no second line of tokens, and later reuse still ends the grant. |
| Key confusion | Only P-256 signing keys count, whatever a token or a key claims, and identity is the thumbprint, never the `kid` (8.3). |
| Replay | Body and URL binding, `jti`, `approval_id`; single-use client assertions. |
| Issuer domain takeover | Key pinning (8.3) stops a new owner of the domain from calling existing connections with new keys. **It does not help if the attacker also holds a trusted private key (including a retired one that a site still pins), or if a user reconnects after the takeover.** |
| Site domain takeover | A new owner of a `client_id` domain inherits its identity and grants. Providers SHOULD watch for unexpected key changes. |
| Clickjacking | Consent and approval pages MUST NOT be frameable. |
| Imitated provider screen | The site never asks for a passkey or draws a sign-in QR code; both appear only at the provider (Appendix A). **A hostile site can still imitate one.** A passkey does not work on the wrong domain, so nothing is approved there. |
| Steered sign-up | Typed handle first, equal prominence, paid places disclosed (6.6). |

### 10.1 Fetch rules

These apply to providers and sites, for every request to a URL derived from a handle, metadata or `client_id`. Such a request MUST use HTTPS; MUST refuse special-purpose addresses (the IANA registries of [RFC 6890], as updated), including private, loopback, link-local, shared (100.64.0.0/10) and IPv4-mapped IPv6 forms, and also multicast (224.0.0.0/4, ff00::/8) and IPv6 forms that embed a refused IPv4 address; MUST connect to the address it validated; and MUST limit size and time. Redirects MUST NOT be followed, except same-host WebFinger redirects (4.1), each hop revalidated.

## 11. Privacy (GDPR)

This section is design guidance, not legal advice. Roles depend on the facts: provider and site will often each be a controller for their own processing, and either may be a processor in some deployments.

- **Minimization.** A site receives only a pairwise `sub`, the handle and what the owner approves. Providers MUST NOT add profile claims that were not requested and consented.
- **Personal data.** Handles, `sub`, IP addresses, messages and action arguments are personal data and need a lawful basis, a stated purpose and a retention period.
- **Retention.** Each side SHOULD delete messages, tasks and proposals when no longer needed and publish its periods.
- **Logs.** Providers and sites MUST NOT keep full authorization URLs or WebFinger queries longer than security purposes require, and MUST state that period.
- **Rights.** Each side MUST handle access and erasure requests for its own data. Revocation stops future access; it does not by itself erase data already received.
- **Discovery.** WebFinger reveals that a handle exists. Discoverability SHOULD be a choice the owner can reverse (4.4).
- **Correlation.** A handle is a stable identifier across sites, so pairwise `sub` does not prevent sites from correlating an owner who shows them the same handle.
- **Third parties.** Messages and arguments may concern other people. Providers that send content to model vendors MUST disclose this and any transfer outside the EEA.
- **AI disclosure.** Providers SHOULD check transparency duties that apply to AI-written messages, such as EU AI Act Article 50.

## 12. Conformance

These checklists summarize; the requirements in the sections cited apply in full.

### 12.1 Provider

- [ ] WebFinger returns issuer and agent-card links with CORS; uniform answer for unknown handles (4)
- [ ] Account-specific proof of control for any domain the provider does not own, rechecked (3.3)
- [ ] Unknown members ignored; `agent_profile_version` checked and bound to the grant (2.1)
- [ ] Provider metadata as in 4.2; agent card and RFC 9728 metadata agree (4.3)
- [ ] CIMD clients accepted with no prior registration; `private_key_jwt` and `none`; assertion rules; refuses other `client_id` paths, and a query, fragment, username or password in it; `agent:act` only with `private_key_jwt` (5, 6.1)
- [ ] Code + PKCE S256, `resource`, `iss`; consent shows handle and site host; fresh user verification for every grant and widening (6)
- [ ] Refuses when the signed-in account does not own `login_hint` and `resource` (6.3)
- [ ] Pairwise, never reassigned `sub`; `agent_handle`; refresh token always issued, a lost refresh answer repeated for 60 seconds; authentication method fixed per grant (6.4)
- [ ] Owner can revoke, effective at once; RFC 7009 ends the grant; a new connection replaces the earlier one and keeps its tasks (6.5)
- [ ] Non-blocking `SendMessage`, `GetTask`, replies as Artifacts, fixed reply window, limits (7)
- [ ] Every reply shown in full on own screen and sent only on the owner's tap, never automatically; fresh user verification for personal data, money, irreversible or doubt (7.2)
- [ ] Foreign content and anything derived from it isolated from privileged models, and not exposed to model-callable interfaces, except as 7.3 allows for the owner's own assistant (7.3, 8.2)
- [ ] Reply screen names the recipient and shows the message answered (7.2)
- [ ] Tool lists fetched independently of proposals, uncached, all pages; schema limits and bounded validation (8.1)
- [ ] JSON and event-stream answers both read (8.1); retries only where the table allows, with the waits given, and an unknown outcome reported as such (8.5)
- [ ] No server-initiated requests honoured (8.1)
- [ ] Approval on own screen: session plus explicit action; fresh user verification for sensitive actions; credential enrollment and recovery rules, with cancelling only from a signed-in session (8.2)
- [ ] Sensitive actions classified by the provider, doubt means sensitive (8.2.1)
- [ ] Inert rendering of site content; links only to the site's own origin, in tool results (8.4)
- [ ] Call token and endorsed key rotation (8.3)
- [ ] If `create` is offered: handle, account and consent on its own top-level page; token limited to the new inbox; conditions for counting the first passkey (6.6)
- [ ] Fetch rules (10.1)
- [ ] A site's keys fetched again once the copy is more than 1 hour old, never used after 24; `503` with `Retry-After` when temporarily unable to serve (2.3, 5)

A provider MAY claim "inbox only" conformance by omitting `agent:act` and section 8. The rules of section 8 that other sections apply still hold: 8.2 rules 2 and 5 (through 6.3 and 7.2), rule 7 (through 7.3) and the rendering rule of 8.4.

### 12.2 Site

- [ ] Handle normalization, passing the test vectors, and discovery, no hard-coded providers or paths (3, 4)
- [ ] Highest common version sent; unknown members ignored (2.1)
- [ ] CIMD document under `/.well-known/agent-client/`, every URL in it on the same origin, no query in the action address (5)
- [ ] Agent card and RFC 9728 metadata verified before authorization starts (4.3)
- [ ] PKCE, `state`, `nonce`, per-transaction issuer and `iss` check, bound to the starting browser and account (6.1)
- [ ] Connections started only by a same-origin `POST` with CSRF protection (6.4)
- [ ] ID token validation; **fails when `agent_handle` differs from the typed handle**; keyed on (`iss`, `sub`), one live connection per (`iss`, `sub`, `client_id`) (6.4)
- [ ] One refresh at a time, repeated if its answer is lost, after `Retry-After` up to 30 seconds (6.4)
- [ ] `503` with `Retry-After` when temporarily unable to serve; a `5xx` does not end a connection (2.3)
- [ ] `returnImmediately: true`; replies treated as untrusted; polling with growing intervals (7)
- [ ] Fetch rules (10.1)
- [ ] If it offers providers: typed handle first, equal prominence, none preselected; discovery from `agent_handle` before the token is used (6.6)
- [ ] If it shows the Connect Agent button: it accepts a handle at any conforming provider; Appendix A
- [ ] With actions: full call token verification, only P-256 signing keys, key pinning by thumbprint and dropping of old pins, `jti` and `approval_id` once (8.3)
- [ ] With actions: MCP headers compared with the body, `server/discover`, records that survive a disconnect (8.1), errors as in 8.5
- [ ] With actions: tool schemas within the limits (8.1)
- [ ] With actions: own authorization and confirmation for risky operations (9)

## 13. Identifiers defined by this profile

All are unregistered. They do not change within a version (2.1).

| Identifier | Where |
|---|---|
| `urn:agent-handle:rel:agent-card`, `urn:agent-handle:rel:issuer` | WebFinger link relations |
| `/.well-known/agent-client/` | `client_id` path prefix |
| `agent_profile_versions_supported`, `agent_key_endorsements` | provider metadata |
| `agent_actions_mcp_url` | client metadata |
| `agent:inbox`, `agent:act` | OAuth scopes |
| `agent_profile_version` | authorization request parameter |
| `agent_handle` | ID token claim |
| `agent_ai_generated`, `agent_reply_until` | A2A Artifact and Task metadata |
| `agent-key+jwt`, `jwk` payload member | key endorsement |
| `agent-call+jwt`, `body_sha256`, `approval_id` | call token (`htm` and `htu` borrow the meaning of RFC 9449) |
| `40901` `approval_conflict`, `40902` `approval_in_progress` | JSON-RPC error codes and `data.reason` (8.5) |

CIMD draws client metadata from an IANA registry. `agent_actions_mcp_url` is not registered; RFC 7591 tells servers to ignore metadata they do not understand, so other authorization servers should be unaffected.

**Registration plan (non-normative).** Nothing has been submitted yet. Before a version 1.0, and once the names have been tried by independent implementations, the plan is:

| Identifiers | Where they would be registered |
|---|---|
| `/.well-known/agent-client/` | IANA Well-Known URIs ([RFC 8615]) |
| `agent_profile_versions_supported`, `agent_key_endorsements` | IANA OAuth Authorization Server Metadata ([RFC 8414]) |
| `agent_actions_mcp_url` | IANA OAuth Dynamic Client Registration Metadata ([RFC 7591]) |
| `agent_profile_version` | IANA OAuth Parameters |
| `agent_handle`, `body_sha256`, `approval_id` | IANA JSON Web Token Claims ([RFC 7519]) |
| `agent-call+jwt`, `agent-key+jwt` | IANA Media Types, as `application/agent-call+jwt` and `application/agent-key+jwt` |
| `urn:agent-handle:rel:...` | `agent-handle` is not a registered URN namespace ([RFC 8141]). Either the namespace is registered, or the relations become `https` URLs on a neutral domain, which need no registration |

If a name changes on the way, it does so in a new version. Providers and sites that speak both versions then publish and accept both names during the overlap.

## 14. Open questions

Planned for a later version (non-normative): standing rules that the owner signs with a passkey, letting a provider send low-risk replies without a tap for each one. Risk signals would override any rule, and widening a rule would need a passkey again. Nothing in v0.1 permits this: every reply needs the owner's tap.

1. **Link relations.** A registered URN namespace or `https` URLs on a neutral domain (section 13)?
2. **Call signing.** Should v0.2 move to HTTP Message Signatures ([RFC 9421]) as used by the Web Bot Auth drafts? v0.1 uses a JWT because it is smaller to implement.
3. **Verifiable approval.** An owner-held key (for example a passkey signature over the proposal) could let sites check approval. It needs key enrollment that does not merely trust the provider.
4. **Outcomes and push.** Status callbacks, MCP Events or A2A push notifications.
5. **Receipts.** Should sites sign results so both sides hold evidence?
6. **Sites without a server**, and agents that no public HTTPS provider hosts.
7. **Governance.** Who decides changes, now and as adoption grows, is published at <https://xagentconnect.com/governance>. Still open: where the text lives, and what patent commitment (if any) contributors give.
8. **Moving drafts.** CIMD and OAuth 2.1 are not RFCs. v0.1 pins CIMD draft-03, while MCP 2026-07-28 references draft-00.

## 15. Implementation status (non-normative)

**twoyoo**, a service by the initiator of this profile, in beta, is the first implementation to pass the conformance checker. On 24 December 2026 the checker made a real connection to its live service, approved by a person with their passkey: 136 checks passed, none failed, and one was skipped, on key endorsements, which are required only after a rotation (8.3). The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. No independent implementation is known yet, and interoperability testing between independent implementations is still ahead.

twoyoo also has an integration of its own for websites, Link twoyoo, for its own agents and under its own name. That integration is separate from this profile, so it does not use the Connect Agent button (A.4).

The repository that holds this text also holds:

- a **provider starter kit**: the provider side of this profile in reusable code. It runs the whole protocol, except the optional sign-up of 6.6, and on one machine it passes the checker below with a real connection. It is a preview, not yet for production use;
- a **provider for one person**, built on the kit, for a handle on that person's own domain. It is "inbox only" (12.1) and a preview too;
- a **partial conformance checker** for providers and sites. A pass for a provider needs a real connection, and every run lists what it did not check;
- an optional **public directory of providers**: automated checks, and a real test connection before a provider is listed. It is not a registry, and nothing in this profile depends on it;
- a local demonstration of both sides, and a minimal example provider and site used to test the checker. These are not conforming implementations and are not safe to deploy.

## 16. References

[RFC 2119] · [RFC 8174] · [RFC 7009] · [RFC 7033] · [RFC 7519] · [RFC 6890] · [RFC 7523] · [RFC 7591] · [RFC 7638] · [RFC 8141] · [RFC 8414] · [RFC 8615] · [RFC 8707] · [RFC 9110] · [RFC 9207] · [RFC 9421] · [RFC 9449] · [RFC 9700] · [RFC 9728] · [RFC 10070] · [UTS #46] · [OpenID Connect Discovery 1.0] · [CIMD] · [OpenID prompt=create] · [WebAuthn] · [A2A 1.0] · [MCP 2026-07-28] · [Personal Agent Protocol] · [AgentConnect] · [A2A WebFinger] · [AID]

[RFC 2119]: https://www.rfc-editor.org/rfc/rfc2119
[RFC 8174]: https://www.rfc-editor.org/rfc/rfc8174
[RFC 6890]: https://www.rfc-editor.org/info/rfc6890
[RFC 8414]: https://www.rfc-editor.org/rfc/rfc8414
[WebAuthn]: https://www.w3.org/TR/webauthn-3/
[RFC 10070]: https://www.rfc-editor.org/rfc/rfc10070
[UTS #46]: https://www.unicode.org/reports/tr46/
[RFC 7009]: https://www.rfc-editor.org/rfc/rfc7009
[RFC 7033]: https://www.rfc-editor.org/rfc/rfc7033
[RFC 7519]: https://www.rfc-editor.org/rfc/rfc7519
[RFC 7523]: https://www.rfc-editor.org/rfc/rfc7523
[RFC 7591]: https://www.rfc-editor.org/rfc/rfc7591
[RFC 7638]: https://www.rfc-editor.org/rfc/rfc7638
[RFC 8141]: https://www.rfc-editor.org/rfc/rfc8141
[RFC 8615]: https://www.rfc-editor.org/rfc/rfc8615
[RFC 8707]: https://www.rfc-editor.org/rfc/rfc8707
[RFC 9110]: https://www.rfc-editor.org/rfc/rfc9110
[RFC 9207]: https://www.rfc-editor.org/rfc/rfc9207
[RFC 9421]: https://www.rfc-editor.org/rfc/rfc9421
[RFC 9449]: https://www.rfc-editor.org/rfc/rfc9449
[RFC 9700]: https://www.rfc-editor.org/rfc/rfc9700
[RFC 9728]: https://www.rfc-editor.org/rfc/rfc9728
[OpenID Connect Discovery 1.0]: https://openid.net/specs/openid-connect-discovery-1_0.html
[OpenID prompt=create]: https://openid.net/specs/openid-connect-prompt-create-1_0.html
[CIMD]: https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.html
[A2A 1.0]: https://a2a-protocol.org/v1.0.0/specification
[MCP 2026-07-28]: https://modelcontextprotocol.io/specification/2026-07-28/basic
[Personal Agent Protocol]: https://personalagentprotocol.org/docs/1.0/spec
[AgentConnect]: https://github.com/agent-network-protocol/AgentConnect
[A2A WebFinger]: https://datatracker.ietf.org/doc/draft-zhao-a2a-webfinger/
[AID]: https://datatracker.ietf.org/doc/draft-nemethi-dawn-aid/

Also: [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html); PKCE ([RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)); JSON Web Signature ([RFC 7515](https://www.rfc-editor.org/rfc/rfc7515)), Key ([RFC 7517](https://www.rfc-editor.org/rfc/rfc7517)) and Algorithms, including ES256 ([RFC 7518](https://www.rfc-editor.org/rfc/rfc7518)); date and time format ([RFC 3339](https://www.rfc-editor.org/rfc/rfc3339)); [IndieAuth](https://indieauth.spec.indieweb.org/).

## Appendix A. The Connect Agent button

The **Connect Agent button** says the same two words on every site, and it means one thing: a person can connect their agent from any conforming provider. Showing it is OPTIONAL. A site that shows it MUST follow this appendix. Files, a script and examples: [the button page](https://xagentconnect.com/developers/button).

### A.1 Appearance

The button contains the words `Connect Agent` and nothing else: no logo, no icon, no provider's name and no other text. This is the same for every provider. The words are not translated.

A site chooses the colour, shape and size that suit its page:

| Colour | Background | Text | Border |
|---|---|---|---|
| Black (default on light pages) | `#111111` | `#ffffff` | none; 1 px `#8a8a8a` on dark pages |
| White (default on dark pages) | `#ffffff` | `#111111` | 1 px `#767676` |
| Outline | none | `#111111`, or `#ffffff` on dark pages | 1 px, as the text |
| Amber | `#ffb000` | `#171d1a` | none |
| Green | `#17593f` | `#ffffff` | none |

| Part | Rule |
|---|---|
| Shape | rounded (10 px corners, default), pill (fully round ends) or square (straight corners) |
| Size | 40 px (small), 44 px (medium, default) or 52 px (large) high, with 14, 16 or 18 px semibold text; it is never drawn smaller |
| Clear space | at least half the button's height on every side |

| State | What it shows |
|---|---|
| Ready | `Connect Agent` |
| Hover, pressed | a slightly different background; pressed moves by 1 px |
| Focus | an outline of 3 px, separated from the button |
| Connecting | `Connect Agent`, faded; a second press does nothing |
| Disabled | `Connect Agent`, faded, not pressable |
| Connected | the connected handle with a leading `@`, as text only. A narrow button may cut it short on screen, with the whole handle in its accessible name and in the panel or page it opens. |

### A.2 Accessibility

It MUST be a real button (or a link, where the page has no scripts) that works with the keyboard, and its accessible name MUST contain the text shown. Text contrast MUST be at least 4.5:1 and the focus outline 3:1, also where an outline button sits on a coloured page. Changes of state MUST be announced to assistive technology. It MUST respect reduced motion and forced colours.

### A.3 What happens when it is pressed

1. The site opens a panel, or a page, that asks for the person's handle. Until the person submits it, the site MUST NOT contact any provider or tell one about the visit.
2. For people without a handle, the panel MAY list providers under the rules of 6.6. If it lists none, it SHOULD say that any conforming provider will do.
3. The site sends the choice to its own server by a protected `POST` (6.4), which runs discovery (4) or the request of 6.6 and sends the person to the provider's own page, top-level: the same window or a new one, never a frame.
4. The person approves there with a passkey (6.3). With a passkey on another device, the browser or operating system draws the QR code and checks that the phone is near.
5. The person returns, the site completes 6.4 or 6.6, and the button shows the connected handle. Pressing it again leads to where the person can disconnect.

The site MUST NOT ask for the passkey itself, imitate a provider's page or draw a sign-in QR code of its own.

### A.4 Use

- **The button is reserved for connections open to every provider.** It MUST start a connection under this profile, for a handle at any conforming provider, and any conforming provider MUST be able to complete it (A.3, 6.6). A site MUST NOT limit it to a list of providers.
- An integration that accepts the agents of one provider only, or of a closed list, MUST NOT use this button, its words or its script. It uses that provider's own name and branding, for example "Link Provider Example". A site can offer both, as separate buttons.
- A demonstration that uses the button to show how it works MUST say, before the person approves, that it is one.
- A site MUST NOT add anything to the button or change its words. Its colours, shapes and sizes MUST be those of A.1.
- Showing the button does not mean that a site or provider was tested, certified or approved.

### A.5 The script (non-normative)

`connect-agent.js` defines the element `<connect-agent>`. It is meant to be served from the site's own origin, makes no request except the final form post to the site, and stores nothing. The site's server receives `handle`, or `provider` with the issuer of the chosen provider, together with the site's own hidden fields.
