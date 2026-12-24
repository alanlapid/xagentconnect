# Wire formats

One JSON Schema (2020-12) in `schemas/` and one example in `examples/wire/` with the same name. JWTs and JWS are shown decoded as `header` and `claims` (or `payload`); form and query parameters are shown as JSON objects.

Each schema has its frozen address as `$id`, for example `https://xagentconnect.com/schemas/0.1/webfinger.schema.json` (specification section 2.1).

The schemas check shape only. They do not express the rules that depend on another document or on time, such as `subject` matching the requested resource, same-origin URLs, expiry or signatures, and they are not a substitute for the specification.

`examples/wire/tools-call-request.body` is the exact byte sequence whose SHA-256 is the `body_sha256` in `call-token.json`.

| Name | Format | Spec section |
|---|---|---|
| [`webfinger`](schemas/webfinger.schema.json) | WebFinger response (JRD) | 4.1 |
| [`provider-metadata`](schemas/provider-metadata.schema.json) | Provider metadata (only the members this profile constrains) | 4.2 |
| [`agent-card`](schemas/agent-card.schema.json) | A2A 1.0 Agent Card (required members and the inbox interface) | 4.3 |
| [`protected-resource-metadata`](schemas/protected-resource-metadata.schema.json) | Inbox protected resource metadata (RFC 9728) | 4.3 |
| [`client-metadata`](schemas/client-metadata.schema.json) | Site client metadata document | 5 |
| [`jwks`](schemas/jwks.schema.json) | Public JWK Set (provider or site) | 8.3 |
| [`authorization-request`](schemas/authorization-request.schema.json) | Authorization request query parameters | 6.1, 6.6 |
| [`authorization-response`](schemas/authorization-response.schema.json) | Authorization response parameters (success) | 6.1 |
| [`token-request`](schemas/token-request.schema.json) | Token request form parameters | 6.1, 6.6 |
| [`client-assertion`](schemas/client-assertion.schema.json) | Client assertion JWT, decoded | 6.1 |
| [`token-response`](schemas/token-response.schema.json) | Token response | 6.4 |
| [`id-token`](schemas/id-token.schema.json) | ID token, decoded | 6.4 |
| [`revocation-request`](schemas/revocation-request.schema.json) | Revocation request form parameters (RFC 7009) | 6.5 |
| [`send-message-request`](schemas/send-message-request.schema.json) | A2A SendMessage request | 7.1 |
| [`send-message-response`](schemas/send-message-response.schema.json) | A2A SendMessage response | 7.1 |
| [`get-task-request`](schemas/get-task-request.schema.json) | A2A GetTask request | 7.2 |
| [`get-task-response`](schemas/get-task-response.schema.json) | A2A GetTask response with an owner-approved reply | 7.2 |
| [`tools-list-request`](schemas/tools-list-request.schema.json) | MCP tools/list request body | 8.1 |
| [`tools-list-response`](schemas/tools-list-response.schema.json) | MCP tools/list response | 8.1 |
| [`tools-call-request`](schemas/tools-call-request.schema.json) | MCP tools/call request body | 8.1 |
| [`tools-call-response`](schemas/tools-call-response.schema.json) | MCP tools/call response | 8.4 |
| [`call-error`](schemas/call-error.schema.json) | MCP error response to a call | 8.5 |
| [`call-token`](schemas/call-token.schema.json) | Call token JWT, decoded | 8.3 |
| [`key-endorsement`](schemas/key-endorsement.schema.json) | Key endorsement JWS, decoded | 8.3 |
