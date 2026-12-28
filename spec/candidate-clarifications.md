**Status: a draft, like the rest of this text.** An operator and a website were written from the text of v0.1 alone and then connected to the two starter kits. The points below are where two correct readings could fail to understand each other. Both were written by the author of this text, so this is not a test by third parties.

**Nothing here changes v0.1, and nothing that conforms to v0.1 stops conforming.** Part 1 prevails. Each point has up to two parts:

- **Already in v0.1** says in one place what the text of v0.1 requires, with its section. The key words there are those of Part 1.
- **Recommended** settles what v0.1 leaves open. It has no MUST, because an implementation that does otherwise can conform to v0.1. A later version could require it.

### C.1 Size of a message (7.1)

- **Already in v0.1.** The two minimums are separate: 4,000 Unicode code points of text, and a body of 64 KB. A provider MUST NOT refuse a message because its `data` parts are long while the whole body is within 64 KB and its `text` parts within 4,000 code points. `data` counts towards the body only.
- **Recommended.** A provider SHOULD count 64 KB as 65,536 bytes, and a site SHOULD stay within 64,000. A site SHOULD NOT send more than 4,000 code points of text, `data` nested more than 32 levels deep or a `messageId` of more than 200 characters: a provider may bound them to protect itself. A provider SHOULD refuse a message that is too large with `413` or with code `-32602`, and the site SHOULD NOT repeat it unchanged.

### C.2 Times in a JWT (6.1, 6.4, 8.3)

- **Recommended.** Whoever signs a JWT of this profile SHOULD write `iat`, `exp` and `nbf` as whole numbers of seconds. The schemas of v0.1 ask for integers and its text does not say it; [RFC 7519] allows a fraction, so a receiver that only knows the text can meet one. Some receivers answer `401` to it.

### C.3 `resource` in a token request (6.1, 6.4, 6.6)

- **Already in v0.1.** The site sends `resource` in every token request, refreshes included. The one exception is the code exchange of 6.6.
- **Recommended.** Without it where it is due, a provider MAY take the inbox URL of the grant or MAY answer `invalid_target` ([RFC 8707]); a site SHOULD NOT count on the first. If the value is not the inbox URL of the grant, a provider SHOULD answer `invalid_target`.

### C.4 Errors of the authorization request (6.1, 6.3)

- **Already in v0.1.** `invalid_request` for a version that is missing or not listed (2.1), and `access_denied` for a `login_hint` or a `resource` that is not the owner's (6.3).
- **Recommended.** For the rest, a provider SHOULD use the codes of OAuth 2.0 (RFC 6749, section 4.1.2.1): `unsupported_response_type` for a `response_type` that is not `code`, `invalid_scope` for a `scope` that is missing, unknown or malformed, and `invalid_request` for another parameter that is missing or malformed. For a missing `resource`, `invalid_target` or `invalid_request`. These answers go to the site only if its `client_id` and `redirect_uri` are good. If one of the two is missing or wrong, the provider SHOULD say so to the person on a page of its own, and the browser never returns to the site. A site SHOULD treat every `error`, also one that it does not know, as the end of that attempt.

### C.5 When the site's data is read (5, 6.1)

- **Already in v0.1.** The provider SHOULD read the site's metadata only after the owner has signed in, and it never sends anybody to a `redirect_uri` that it has not compared with that metadata.
- **Recommended.** So a site SHOULD expect that an error of its request reaches it only after the person signed in, or not at all. For `prompt=none`, a provider MAY read the metadata before.

### C.6 A site that gets a key later (6.4)

- **Already in v0.1.** The authentication method is fixed for each grant, and a client that lists `private_key_jwt` cannot use `none`. It follows that when a public site starts to list `private_key_jwt`, its earlier connections can be neither refreshed nor revoked by it.
- **Recommended.** Such a site SHOULD tell the people connected before the change to connect again.

### C.7 Errors of the inbox (7.4)

- **Recommended.** For JSON that cannot be read, code `-32700`; for JSON that is not a JSON-RPC request, `-32600`; for a body over the limit, `413`. `-32004` is for the other operations of A2A 1.0: `SendStreamingMessage`, `SubscribeToTask`, `ListTasks`, `CancelTask` and `GetExtendedAgentCard`. `-32003` is for those on push notification configurations. Every other name is `-32601`. A site SHOULD treat a `4xx` or a code that 7.4 does not list as final.

### C.8 Push notifications inside `SendMessage` (2.1, 7.1)

- **Recommended.** A site SHOULD NOT put a push notification configuration in `SendMessage`. A provider that offers none MAY ignore it or answer `-32003`.

### C.9 An empty `tenant` (4.3, 6.4)

- **Recommended.** A provider SHOULD NOT publish an empty `tenant`. Where the agent card has none, a provider SHOULD take an empty `tenant` in a request as none.

### C.10 Keys of an "inbox only" provider (4.2, 8.3, 12.1)

- **Already in v0.1.** The ID token is signed with a key of `jwks_uri` as 8.3 defines it (6.4, 8.3), and `agent_key_endorsements` is present once keys have been rotated (4.2).
- **Recommended.** An "inbox only" provider SHOULD follow the rest of 8.3 on its signing keys too: a new key and its endorsement published 1 hour before use.

### C.11 Two keys with one `kid` (5, 8.3)

- **Already in v0.1.** Each key in a set MUST have its own `kid`, and a `kid` never decides whether a key is trusted.
- **Recommended.** If two signing keys of one set share a `kid`, a receiver SHOULD use neither. It MAY refuse the whole set.

### C.12 Keys that cannot be read (2.3, 8.3)

- **Already in v0.1.** The site rejects the call if it cannot read the provider's keys again when its copy is more than 1 hour old. A `401` is final for the provider, and a `5xx` is repeated (8.5).
- **Recommended.** If the fault is a passing one, the site SHOULD reject the call with `503` and `Retry-After`, not with `401`.

### C.13 `aud` of a call token (8.3)

- **Recommended.** A provider SHOULD write `aud` as one string, the `client_id`, as the schema of v0.1 has it. JWT also allows a list, and a site MAY refuse one.

### C.14 `server/discover` (8.1)

- **Already in v0.1.** The site answers it as MCP requires, and the provider does not need to call it.
- **Recommended.** So the result SHOULD have what the `DiscoverResult` of [MCP 2026-07-28] requires: `resultType`, `supportedVersions`, `capabilities`, `ttlMs` and `cacheScope`. The website starter kit gives `ttlMs` 0 and `cacheScope` `private`. MCP also says that a server SHOULD name itself, in the `_meta` of each result, as `io.modelcontextprotocol/serverInfo`. A provider SHOULD NOT depend on that name.

### C.15 Order of the checks of a call (8.1, 8.3)

- **Already in v0.1.** The call token comes first (`401`).
- **Recommended.** Then the `_meta` fields (`-32602`), the headers against the body (`-32020`), the MCP version (`-32022`) and the method (`-32601`). A provider treats all of them as final, so another order breaks nothing.

### C.16 An unknown tool or wrong arguments (8.5)

- **Already in v0.1.** `400` with `-32602`, `200` with a JSON-RPC error and `200` with a result whose `isError` is true are all final. The provider MUST NOT repeat the call after any of them.

### C.17 A first call that takes long (8.4, 8.5)

- **Already in v0.1.** The site answers within 30 seconds. `409` with `approval_in_progress` says that the first request is still running, and the provider repeats the call later.
- **Recommended.** A site that cannot finish in time SHOULD give that `409` also to the first request, and store the result when it has it. A provider SHOULD take it as the answer to a first request too.

### C.18 Three characters that implementations treat differently (3.2)

- **Recommended.** 3.2 names no version of [UTS #46], and implementations differ on `≠` (U+2260), `≮` (U+226E) and `≯` (U+226F). A provider SHOULD NOT give out a handle whose domain has one of them, because some sites refuse it.

### C.19 Testing on one machine (3.2, 4, 10.1)

- **Already in v0.1.** It has no local mode: everything is `https`, a handle has no port, and private addresses are refused.
- **Recommended.** Three ways work without changing a public program: an isolated network with a certificate authority and names of its own; the `--map` option of the checker; and a **local map**, which lets two programs of different authors meet if both do the same. In it, every identifier stays as in public, with names of `.test`: the issuer `https://provider.test`, the `client_id` under `https://shop.test`, the handle `ana@provider.test`. Nothing that is published, signed or compared changes. Each program has a table from an `https` origin to an `http` origin of this machine, such as `https://provider.test` to `http://provider.localhost:4000`. It uses it for its own requests, and for the addresses where it sends the browser. Each side has its own loopback name, so that cookies and passkeys stay apart. The one value that cannot stay is the origin of a passkey, which the browser writes: there a test site takes the `http` origin of the map (0001.4 asks for `https`, in public). Both starter kits have this map, as `local`. A test mode SHOULD be off by default, SHOULD accept only loopback addresses in the table, and SHOULD NOT exist in a public service.

### C.20 The registrable domain (5, 7.1, 7.2)

- **Recommended.** v0.1 uses the term and does not define it. It is the public suffix of the host by the [Public Suffix List](https://publicsuffix.org/) and one more label: `shop.example.co.uk` gives `example.co.uk`. A provider SHOULD use the whole list, its private part included, so that two customers of one hosting service are two sites, and SHOULD keep it up to date. For a host that is itself a public suffix, or that has none, it is the whole host. The last two labels of a name are not a substitute: they join every site under `co.uk`. Only the provider works it out, so a site does not need the list. Where a module says "registrable domain" it is this one.

### C.21 Codes and `prompt=none` (6.1, 6.3, 6.4)

- **Already in v0.1.** Granting access takes the owner, so `prompt=none` never makes a grant.
- **Recommended.** To `prompt=none` a provider SHOULD answer `interaction_required`, `consent_required` or `login_required` of OpenID Connect, and a site SHOULD take the three alike. A code SHOULD live a minute or two, and never more than the 10 minutes of OAuth 2.0. A code that was used SHOULD give `invalid_grant`, and the provider SHOULD then end what the first use gave. A failed exchange MAY use the code up: the site SHOULD start again and not repeat it. A request without `state`, `nonce` or `code_challenge` is one with a parameter missing, as in C.4.

### C.22 No `A2A-Version` (7.4)

- **Recommended.** A2A reads a missing header as its version 0.3. So a provider SHOULD answer a request without `A2A-Version` as one of another version, with `-32009`.

### C.23 Members for generic clients (4.2, 5)

- **Already in v0.1.** The ID token of this profile is always signed with `ES256` (6.4). `RS256` is in the provider's list only because OpenID Connect Discovery asks for it.
- **Recommended.** A provider SHOULD also publish what that specification requires and 4.2 does not name: `response_types_supported` and `subject_types_supported`, which are `["code"]` and `["pairwise"]` here. A site SHOULD NOT refuse a provider for lacking them. In the client metadata, `token_endpoint_auth_methods_supported` is the member that counts. A site MAY add `token_endpoint_auth_method` of [RFC 7591] with the same value for generic servers, and SHOULD NOT count on a provider of this profile reading it alone.
