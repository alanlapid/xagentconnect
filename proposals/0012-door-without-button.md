# Draft: the agent door

Status: draft, no number yet. Optional. Changes nothing in v0.1.

## Problem
In v0.1 the site starts: a person presses Connect Agent there. An agent that is asked to "book at shop.example" has no
way to learn that the site takes connections.

## The file
`GET https://{host}/.well-known/xagentconnect.json`, `application/json`:

```json
{ "version": "1", "domain": "shop.example",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "profile_versions": ["0.1"] }
```

The same members, without `domain`, can be a Personal Agent Protocol (PAP) 1.0 extension named
`xagentconnect.com/door` (PAP 3.3), in `extensions` of `/.well-known/poppy.json`:

```json
"extensions": { "xagentconnect.com/door": [ { "version": "1", "client_id": "...", "profile_versions": ["0.1"] } ] }
```

## The page
The page with the button is always `https://{host}/agent/connect`. The door cannot name another: an assistant shows the
address to a person, and a path chosen by the site could carry words to it. A site with its page elsewhere redirects.

## Rules
1. `domain` (PAP: `organization.domain`) is the host that served the file. `client_id` is under
   `https://{host}/.well-known/agent-client/` (section 5), with no query or fragment.
2. Fetched under section 10.1: no redirects, public addresses only, size and time limits.
3. The site's own file comes first. An answer of `text/html` is no file (many sites serve their home page for any
   address). Any other answer that is wrong is an error, not a reason to read the other.
4. The door grants nothing. The agent shows its person the host and gives them the page; the person presses the button
   there, and section 6 runs as it is. Looking for the door sends nothing about the person to the site.
5. The page MUST NOT take the handle from its own URL. A link that pre-fills somebody else's handle could get a person
   to connect a stranger's agent to their own account.

## After connecting
Nothing new: the person asks their agent, the provider reads the site's tools and proposes (section 8), the person
approves, the provider calls the site.

## Limits
- A PAP agent that does not implement this extension ignores it.
- Where a platform writes `poppy.json` and the merchant cannot add to it, only the own file works.
- The path is not registered with IANA (RFC 8615).
