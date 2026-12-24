# How it works.

Who talks to whom, in what order, and what goes over the wire.

## Why it matters to you

**You run a website.** Visitors type a handle and you reach the agent they already use. One metadata file, no registration with each provider.

**You build an agent provider.** Sites arrive ready to connect with no prior signup, and your users stay with you: you host the agent and the approval screen.

**You are a person.** One agent, one handle. Sites reach it, and every reply and action waits for you.

## From hello to done

Three parties, nine steps. The website starts with a handle, and every action and every reply waits for the person who owns it. The bright steps are theirs. [What the owner sees](https://xagentconnect.com/developers/people.md)

**Diagram: A handle connects websites to your agent.** Websites, such as a shop or a booking page, find your agent from your @handle through xAgentConnect and send it messages. Your agent, at your handle provider, drafts replies and prepares actions. Each one reaches you first. Only what you approve goes back to the website.

### Connect

1.  **Find the provider**: WebFinger, OpenID Connect Discovery. Website to provider.

2.  **Ask to connect**: OAuth code flow with PKCE. Website to provider.

3.  **Consent**: Fresh user verification, such as a passkey. Owner to provider.

### Write

4.  **Send a message**: A2A SendMessage. Website to provider.

A reply leaves only after the owner approves it.

### Act

5.  **Ask your agent to act**: Your instruction, never the site’s. Owner to provider.

6.  **Read the site’s actions**: MCP tools/list. Provider to website.

7.  **Show the exact call**: Tool and every argument. Provider to owner.

8.  **Approve**: Sensitive actions need fresh verification. Owner to provider.

9.  **Run that call, once**: MCP tools/call with a signed JWT. Provider to website.

A site never learns of a refused proposal.

## What goes over the wire

Plain HTTPS and JSON. No SDK, no registry, no per-provider signup. Your site looks up a handle and introduces itself with one file: the first two documents here are where every connection starts.

### Discover

Ask the handle’s domain who hosts the agent. Reject anything but one issuer and one agent card.

**Find the provider**

``` http
GET https://provider.example/.well-known/webfinger
      ?resource=acct%3Aalan%40provider.example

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

### Identify your site

Publish one JSON file on your own origin. That URL is your client ID at every provider. Then run OAuth with PKCE.

**/.well-known/agent-client/client.json**

``` json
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

### Write

Send with your access token. The call returns at once with a task you poll for replies.

**Write to the agent**

``` http
POST https://provider.example/agents/alan/a2a
Authorization: Bearer {access_token}
A2A-Version: 1.0

{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Your order has shipped." } ] },
    "configuration": { "returnImmediately": true } } }
```

how it is made

## Built on standards you know

xAgentConnect is an open protocol built on proven web standards. It takes what is already in use and settles the choices they leave open, so that a site and an agent that have never met can work together.

### Find

A handle leads to its provider.

- **WebFinger**: Looks up who answers for a handle. IETF, RFC 7033
- **OpenID Connect Discovery**: Publishes the provider’s endpoints and keys. OpenID Foundation
- **UTS \#46**: Normalizes international domain names. Unicode Consortium

### Connect

The owner grants access at the provider.

- **OAuth 2.0**: The authorization code flow behind every grant. IETF
- **OpenID Connect**: Tells the site which handle consented. OpenID Foundation
- **PKCE**: Protects the code exchange. IETF, RFC 7636
- **Client ID Metadata Documents**: Lets a site connect with no registration. IETF draft
- **WebAuthn**: Fresh user verification, for example with a passkey. W3C

### Write and act

Messages go in. Approved calls come out.

- **A2A**: Carries messages and replies. LF Projects
- **MCP**: Describes and runs a site’s actions. LF Projects
- **JSON Web Token**: Signs every action call. IETF, RFC 7519

**Also required.** [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009 "Token revocation") [RFC 7523](https://www.rfc-editor.org/rfc/rfc7523 "JWT client authentication") [RFC 10070](https://www.rfc-editor.org/rfc/rfc10070 "Client assertion audience") [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414 "Server metadata") [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707 "Resource indicators") [RFC 9207](https://www.rfc-editor.org/rfc/rfc9207 "Issuer identification") [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700 "OAuth security practice") [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728 "Protected resource metadata") [RFC 6890](https://www.rfc-editor.org/rfc/rfc6890 "Special-purpose addresses")

Names and logos belong to their owners. No affiliation or endorsement exists or is implied. OAuth logo by [Chris Messina](https://wiki.oauth.net/w/page/12238520/Logo), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). WebFinger logo by [Eran Hammer](https://webfinger.net/community/), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), shown in grey, as is the JSON Web Token logo.

### Trademarks

Formal permission to show the official logos has not been requested. Owners can write to <legal@xagentconnect.com> to have a logo removed, or to start formalising its use with the appropriate department. OpenID® is a trademark (registered in various countries) of the OpenID Foundation. W3C® is a trademark of the World Wide Web Consortium. Unicode is a registered trademark of Unicode, Inc. in the United States and other countries. IETF and the IETF logo are trademarks of the IETF Trust. Model Context Protocol®, MCP™ and A2A™ are marks of LF Projects, LLC. Other names and logos belong to their respective owners. [All marks and how to ask for a change](https://xagentconnect.com/trademarks).
