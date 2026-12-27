# Proposal 0012: a door without a button

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1. It relaxes no rule of v0.1 and starts no connection by itself, so it does not depend on the version of a connection. The website starter kit publishes it, off by default (`experimental.door`).

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). The closing date and the issue are added when it is published.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 the site starts: a person who is looking at one of its pages presses Connect Agent. Many people will not begin there. They ask their agent to "book at shop.example", and the agent has no way to learn that the site takes connections, nor where to send the person.

## 2. Summary

- A small public file says "a person's agent can connect here".
- It leads to one fixed address, which sends the person on to the page of the site with the button.
- **It grants nothing and starts nothing.** The person presses Connect Agent there, as always.

## 3. The file

`GET https://{host}/.well-known/xagentconnect.json`, `application/json`, at most 5 KB, without authentication and the same for everybody:

```json
{ "version": "1", "domain": "shop.example",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "profile_versions": ["0.1", "0.2"] }
```

| Member | Rule |
|---|---|
| `version` | REQUIRED, `"1"` |
| `domain` | REQUIRED: the host, with its port if it has one, that served the file |
| `client_id` | REQUIRED: the client of the site (v0.1, 5), an `https` address under `https://{host}/.well-known/agent-client/`, without query or fragment |
| `profile_versions` | REQUIRED: the versions of the specification the site speaks (v0.1, 2.1). A hint: the version of a connection is chosen when it starts |

The same members, without `domain`, can be an extension of the Personal Agent Protocol (PAP) 1.0, under the name `xagentconnect.com/door`, in `extensions` of `/.well-known/poppy.json`:

```json
{ "extensions": { "xagentconnect.com/door": [
  { "version": "1", "client_id": "https://shop.example/.well-known/agent-client/client.json", "profile_versions": ["0.1", "0.2"] } ] } }
```

There, `organization.domain` of PAP takes the place of `domain`.

## 4. The address

Every door leads to `https://{host}/.well-known/agent-client/connect`.

- The site answers a `GET` there with `303` to its own page with the button, on the same origin. The query of the request, if any, MUST NOT reach that page.
- **The file cannot name another address.** An assistant shows the address to a person, and a path chosen by the site could carry words to that person or to the assistant.
- It is under `/.well-known/agent-client/`, where v0.1, 5 already asks that nobody else can put files. A first draft used `/agent/connect`, which could be a page that a site has for something else.

## 5. Rules

For whoever looks for a door:

1. `domain` MUST be the host that was asked, and `client_id` MUST be under the path of section 3 at that host. Otherwise there is no door.
2. Requests follow v0.1, 10.1: `https`, public addresses only, no redirects, a limit of size and time.
3. The site's own file comes first. An answer of `text/html` is no file, because many sites answer any address with their home page. Any other answer that is wrong is an error, not a reason to read the PAP file.
4. Looking MUST NOT send anything about the person to the site: no handle, no identifier, no cookie, and no reason for the visit.
5. The assistant shows the person the host, and gives them the address of section 4, built by code from the host. It MUST NOT show or follow a text of the file.
6. A file that is found says only that the site publishes one. It MUST NOT be shown as a sign that the site is safe, verified or approved by anybody.

For the site:

7. The page with the button MUST NOT take the handle from its own address, nor from anything the visitor did not type or choose there. A link with somebody else's handle in it could get a person to connect a stranger's agent to their own account.
8. The page has the button as v0.1, Appendix A says. **The button says only "Connect Agent".**
9. A `GET` of the file, of the address or of the page MUST NOT start a connection. Section 6 of v0.1 runs as it is, from the person's press.
10. The site MUST NOT ask for more, or offer less, because the person came through the door.

## 6. After connecting

Nothing new. The person asks their agent, the provider reads the actions of the site and proposes one (v0.1, 8), the person approves, and the provider calls the site.

## 7. Conformance cases

| # | Case | Expected |
|---|---|---|
| 1 | The file, asked with and without a cookie | the same bytes, `application/json` |
| 2 | The option is off | `404` for the file and for the address |
| 3 | `GET` of the address with `?handle=` or `?next=` of another place | `303` to the site's own page, without them |
| 4 | A file whose `domain` is another host | no door |
| 5 | A `client_id` on another host, outside `/.well-known/agent-client/`, with a query or with `..` | no door |
| 6 | The file answers with a redirect, also to the same host | no door |
| 7 | The file answers `200` with `text/html` | no file: the PAP file may be read |
| 8 | The file is JSON and wrong, and the PAP file is right | an error; the PAP file is not used |
| 9 | A file with other members: a message, an address, a price | ignored, and never shown |
| 10 | A host that resolves to a private address | refused before any request |
| 11 | The person opens the page and does not press | no connection, and no request to any provider |
| 12 | The file lists no version that the person's provider speaks | the page can be opened; the connection does not start (v0.1, 2.1) |

Cases 2 and 3 run in `npm test` for the website starter kit, and so does the content of the file. The rest are for whoever builds the side that looks. The provider starter kit does not look for doors.

## 8. Limits

- A PAP agent that does not know the extension ignores it.
- Where a platform writes `poppy.json` and the merchant cannot add to it, only the site's own file works.
- Neither path is registered with IANA ([RFC 8615]).

## 9. Open questions

1. v0.1 keeps the name of the project out of its identifiers. The file and the extension have it, so that a person who finds them can look it up. Should the file be `/.well-known/agent-client/door.json` instead?
2. Should the client metadata document (v0.1, 5) be enough by itself, with one more member, and no second file?

[RFC 8615]: https://www.rfc-editor.org/rfc/rfc8615
