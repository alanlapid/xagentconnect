# Proposal 0008: the data for one task

**Status:** proposal for v0.3, a draft for comments. Optional, and not part of v0.1 nor of 0.2. Nothing here changes either. It works on a connection of any version. Both starter kits have it to try, off by default, by the same author. Nobody outside has reviewed the text or the code. Schemas and vectors are in [drafts/v0.3](../drafts/v0.3/README.md).

**Comments:** open for 14 days from 29 December 2026, when this edition was published with schemas, vectors and code, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027, in place of the 10 January 2027 of the first edition, which was a proposal for v0.2.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 6.1" are those of [v0.1](../spec/xagentconnect-v0.1.md). Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A shop needs a name, an address and an email to send a lamp. A person with an agent still types them, because in v0.1 a site gets little more than a handle: nothing the person could put on a parcel (v0.1, 11). The person is present, the site needs a few things at once, and one decision should settle them.

## 2. Summary

- The site adds what it needs to the authorization request of v0.1, as an authorization details type ([RFC 9396]).
- The provider shows each item with its purpose, fills in what the person's agent already holds, and asks only for what is missing.
- One approval connects the agent and hands over the items. The answer comes back in the token response, from server to server. No value goes through a URL.
- A person without an agent creates one in the same pass (v0.1, 6.6). The provider asks them for the items. The site shows no form.
- No new scope or operation. The provider adds one standard endpoint, pushed authorization requests (RFC 9126). A provider that does not read this behaves as in v0.1.
- The site keeps another way to do the same thing, its own form. The connection is never the only way.

## 3. Discovery

A provider that supports this lists `agent_data_request` in `authorization_details_types_supported` (RFC 9396, 10) and publishes `pushed_authorization_request_endpoint` (RFC 9126, 5). A site MUST NOT send the type to a provider that lacks either.

## 4. The request

The request of v0.1, 6.1, plus the member below. A site that already holds a live connection for this account MUST ask for all of its scopes again, because a new grant replaces the old one (v0.1, 6.5).

```json
"authorization_details": [ {
  "type": "agent_data_request",
  "version": "1",
  "task": "Send your order",
  "items": [
    { "name": "name", "type": "text", "label": "Name", "purpose": "To put on the parcel" },
    { "name": "street-address", "type": "text", "label": "Street and number", "purpose": "To deliver it" },
    { "name": "postal-code", "type": "text", "label": "Postcode", "purpose": "To deliver it" },
    { "name": "address-level2", "type": "text", "label": "City", "purpose": "To deliver it" },
    { "name": "tel", "type": "tel", "label": "Phone", "purpose": "For the courier to call", "required": false }
  ]
} ]
```

| Member | Rule |
|---|---|
| `type`, `version` | REQUIRED: `agent_data_request`, `"1"` |
| `task` | REQUIRED, one line, at most 80 characters: what the person is doing |
| `items` | REQUIRED, 1 to 10, each `name` once |
| `name` | REQUIRED, `[a-z0-9_-]{1,40}`. Where an [HTML autofill token] names the datum, the site MUST use it, except a refused name (below). A `text` value is one line: use `address-line1` and `address-line2`, not `street-address`, for an address of several lines |
| `type` | REQUIRED: `text`, `integer`, `date`, `time`, `choice`, `boolean`, `email` or `tel` (below) |
| `label`, `purpose` | REQUIRED, one line each, at most 80 and 200 characters |
| `required` | OPTIONAL, `true` if absent. A claim of the site about its own service |
| `less` | OPTIONAL: a coarser form of the same, with its own `label` and `type` |

A line has no control, invisible or direction-changing characters.

**Types**, with the JSON value each one has: `text` (one line, `max_length` 1 to 200, 200 if absent), `integer` (a number; `minimum`, `maximum`), `date` (`2027-01-31`), `time` (`20:30`), `choice` (one of `choices`, 2 to 12 texts of at most 60 characters), `boolean` (`true` or `false`), `email` (one address, at most 200 characters) and `tel` (digits, spaces and `+ - ( )`, at most 40 characters).

**Refused names.** `current-password`, `new-password`, `one-time-code`, `webauthn` and every name that starts with `cc-` or `transaction-`. A request with one of them is refused whole.

- The site MUST send the request with [RFC 9126] (PAR), authenticated with `private_key_jwt`, so that nothing in the browser can add or change an item (RFC 9396, 12). A public client cannot use this proposal.
- The provider MUST refuse this type, with `invalid_authorization_details`, in any request that did not arrive by an authenticated PAR.
- PAR is an exception to the SHOULD of v0.1, 5: the provider fetches the site's metadata and keys before the owner authenticates, under the fetch rules of v0.1, 10.1, and MUST cache and rate limit these fetches.
- The client metadata of the site MUST have a `policy_uri` (RFC 7591), an https address of its privacy notice. Without it the provider MUST refuse the request.
- The provider MUST refuse the whole request with `invalid_authorization_details` if it breaks a rule of this section or has an unknown member (RFC 9396, 5).

## 5. At the provider

The provider shows this on the consent screen of v0.1, 6.3, rendered by its own code. The site's words are inert text, labelled as claims of the site.

- Each item with its label, purpose and the **exact value** that would leave. For a known autofill token the provider also shows its own word for it, so that a birth date cannot be asked under another label.
- Required items start on. **Optional items start off** and leave only if the person turns them on. The person can edit a value, choose the `less` form, or turn any item off. The connection still goes through, and the site does without.
- The host of `policy_uri` and a link to it, opened without passing on the address of this page.
- On a request with `prompt=create` where the person signs in to an account they already have, the screen shows which account before any of its values.
- An item the provider does not hold is asked for there, once. Keeping it for next time is the person's choice and is off by default.
- Only values the person typed or saved are offered, never one the provider inferred. A saved value under a name that is not an autofill token is offered only to the registrable domain it was typed for.
- The provider MUST NOT ask for or hand out passwords, one-time codes, payment data, identity documents, health data or the like, whatever the request calls them. Code cannot recognise all of these: the person reads every item.
- Handing out values takes the fresh user verification of v0.1, 6.3, bound also to the values. The ceremony that creates an account (v0.1, 6.6) counts only if every value was on screen before it and its challenge covers them. Any later change needs a new verification.
- A provider MUST NOT hand out any item without that screen: not under a standing permission, and not from a model or an assistant.

## 6. The answer

In the response to the code exchange. This type adds `data` to the details, as RFC 9396, 7.1 allows. A refresh response carries no `data`:

```json
"authorization_details": [ {
  "type": "agent_data_request",
  "version": "1",
  "data": {
    "name": { "form": "full", "value": "Alex Rivera" },
    "street-address": { "form": "full", "value": "12 Calle Mayor" },
    "postal-code": { "form": "full", "value": "28013" },
    "address-level2": { "form": "full", "value": "Madrid" }
  }
} ]
```

- `form` is `full` or `less`. `value` has the JSON type of that form and, for text, at most 200 characters.
- An item that is not there was not given. The site is not told why.
- Values MUST NOT appear in the ID token, the access token, the redirect or a refresh response. The provider MUST delete them when the code is redeemed or expires, apart from what the person chose to keep, and MUST NOT write them to logs.
- The person can see and delete what they chose to keep, and can see a record of which items went to which site and when, without the values.
- A code exchange is not repeated (v0.1, 6.4). If the response is lost, the person starts again.
- A person who refuses the whole request gets `access_denied`, as in v0.1.

## 7. What the site does with it

- It MUST NOT use or store any value until every check of v0.1, 6.4 (or 6.6) has passed. If one fails it MUST delete the values. It MUST attach them only to the transaction and the account that started the flow.
- It MUST accept only names it asked for, and check each value against its type.
- It MUST offer another way to do the same thing that needs no connection, such as its own form, as prominently as this one.
- It MUST use a value only for the `task` and the `purpose` it declared, and MUST NOT make the connection or the service depend on an item it marked as optional.
- It keeps the data as its own, under its privacy notice and the law that applies to it, for example what it must keep for an invoice.
- It MUST NOT put a value in a URL or a log.

## 8. Security and privacy

| Risk | What limits it |
|---|---|
| A site asks for more than it needs | every item has a purpose and can be turned off; the limits per registrable domain of v0.1, 5 |
| Someone changes the request on its way | PAR |
| Values left in browser history or sent to another address | values travel only in the token response, to an authenticated client with an exact `redirect_uri` |
| A look-alike site | the host on screen is the only proof, as in v0.1, 6.3 |
| The same person tracked across sites | a name, an email or a phone identifies a person more surely than a handle. The screen MUST say that the site can recognise them by what they give |
| False data | nothing here proves anything about the person. A site MUST treat values as typed by them |

Out of scope: verified attributes (for example OpenID4VP or the Digital Credentials API), later updates of a value, and payments.

## 9. Open questions

1. **Data without a connection.** Here the items come with a standing connection that the person can revoke. The site's own form is the way for those who refuse, but a buyer may want to use their agent to give an address and nothing else. That needs a request without `agent:inbox`, which changes a rule of v0.1 and is not proposed here.
2. **Finding the provider.** The person still types a handle or picks a provider (v0.1, 6.6). That is the one field left.
3. **A business with no website** (a link or QR code at a counter) needs someone to host the receiving end. Not covered.
4. **Email aliases.** A provider could offer an address for each site instead of the real one, as a `less` form.

[RFC 7591]: https://www.rfc-editor.org/rfc/rfc7591
[RFC 9126]: https://www.rfc-editor.org/rfc/rfc9126
[RFC 9396]: https://www.rfc-editor.org/rfc/rfc9396
[HTML autofill token]: https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill
