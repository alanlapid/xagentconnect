# Proposal 0016: mandates

**Status:** proposal for v0.3, a draft for comments. Not part of v0.1, and not one of the modules that [proposal 0013](0013-version-0.2.md) lists for version 0.2: it is meant for version 0.3, and **works only on a connection made under 0.3** (section 4). Both starter kits implement it, off by default, by the same author. It has had no independent security or cryptographic review, and no legal review.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027. Comments: [issue 19](https://github.com/alanlapid/xagentconnect/issues/19).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); "0001, 7" is one of a proposal; a bare number is one of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 every action needs the owner's approval of that exact call (v0.1, 8.2). That is the right default, but it makes people sign the same harmless thing again and again, and it leaves out a car, a sensor or an agent that has to act while nobody is looking. A machine can hold a key, but a key alone does not say **who authorized it, for what, until when, and who answers for it**.

## 2. Summary

A **mandate** is one object that the owner signs once. **Example, used throughout:** you let your car reserve a charger until 31 March, at most once in any 24 hours.

1. **The owner signs the mandate** with the passkey of 0001: one site, exact actions, closed values, limits and an end date.
2. **The holder signs every use** with a key of its own, which the mandate names, and sends it **to the provider**.
3. The provider checks it and sends the site a call that carries both. **The site checks both signatures**, the limits, and that the mandate has not ended. It was told of the mandate when it was signed, so the person can end it there before the first use.
4. **One tap ends it**, at the provider or at the site, without a passkey. Every use that ran leaves a signed receipt.
5. **A risk signal pauses it**, and only the owner's passkey resumes it. There is no sub-delegation.

**Out of scope:** payments; a person as holder (that is [proposal 0014](0014-delegated-approvers.md)); an organization as signer; proof that a key sits in hardware.

## 3. Terms

| Term | Meaning |
|---|---|
| **Holder** | The one that acts: a `machine` or an `agent`. It is never a party to the connection |
| **Use** | One action, signed by the holder |
| **`s256`** | The mandate's identifier: the base64url (no padding) SHA-256 of its exact bytes |
| **Unit** | One of the uses that the limits allow |
| **End** | Final. A mandate is `active`, `paused` or `ended` at the provider. The site knows only whether it ended |

Every hash in this text is a SHA-256 in base64url without padding, 43 characters. Every time without another form is a whole number of seconds since 1970 (Unix time).

## 4. Negotiation

This relaxes v0.1, 8.2, rules 1, 4, 5 and 7, so it needs a version of its own.

**Version 0.3 is 0.2 and two modules**, this one and [0014](0014-delegated-approvers.md). Each is agreed by its own members, and neither needs the other. A connection of 0.3 has every rule of 0.2 (0013, 6 and 9), and each module of 0013, 2 works on it as on one of 0.2: where a proposal says "made under 0.2", read "under 0.2 or 0.3". An implementation keeps for each module the closed list of versions under which it works, and adds `0.3` to it on purpose. A mandate MUST NOT work on a connection of 0.1, of 0.2 or of a version that the implementation does not know. 0013, 4 applies: the ID token has `agent_profile_version` `"0.3"`. A side SHOULD announce `0.3` only when one of the two modules is on, and one that does MUST go on announcing `0.1` and `0.2`. A person who connected before has to connect that site again.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_mandates_supported` | array of types; this proposal defines `"mandate-1"` |
| Provider metadata | `agent_mandate_endpoint` | REQUIRED with it: the base of the addresses of section 7. `https`, on the origin of the issuer, without query, fragment, credentials or final slash |
| Client metadata | `agent_mandates` | array of the types that the site takes |

A site that lists `mandate-1` MUST also have all of this:

- `agent_approval_proof` `"required"` (0001), so that a use without its mandate is not an ordinary call;
- `agent_execution_receipts` with `"execution-1"` (0004);
- `agent_events_url` (0009, 3), with `urn:agent-handle:event:connection-revoked`, `urn:agent-handle:event:mandate-created` and `urn:agent-handle:event:mandate-ended` in `agent_events_accepted`. So the ID token has `agent_connection` (0003, 4);
- `agent_rules_url` (0010, 4).

A provider that lists it MUST have the same four proposals on. It MUST NOT offer or use a mandate where something of this is missing, nor on a connection without `agent_approval_key` and `agent_connection`.

**Sizes.** A site that lists `mandate-1` MUST take a body of up to 128 KB (1 KB is 1,024 bytes) at `agent_events_url` and at its MCP address. That holds the largest objects of section 6. It MAY answer `413` to a larger one without reading it, and then nothing ran.

## 5. What can be delegated

A tool is eligible only if **all** of this holds. When in doubt it is not.

1. The provider holds its own classification record for this exact tool definition (v0.1, 8.2.1, point 1): it moves no money, discloses no personal data, makes no irreversible change and widens no access. The record also says which values each argument may have (v0.1, 8.2.1, point 2). A model or the site's text cannot make a tool eligible.
2. The site opted in for that tool, in its definition in `tools/list`:

   ```json
   "_meta": { "com.xagentconnect/mandate": { "undo": "cancel_charger" } }
   ```

   `undo` names another tool of the same list that is in the `exit_tools` of the rules file in force (0010, 4), so what a mandate did can be undone. Undoing is an ordinary action of the owner, not of the holder. The site MUST serve this `_meta` in `tools/list`: it is part of the definition, and is signed and compared with it. A site whose own list or rules break this point MUST NOT list `mandate-1`.
3. It needs no confirmation of the site's own (v0.1, 9). **Payments are out of scope**: a booking with a price, a deposit or a no-show fee is not eligible.

**Always the person's, with a passkey each time:** deleting; giving data that is not in the mandate; changing rules, limits, access or keys; creating or resuming a mandate; anything not eligible. Nobody else, such as a delegated approver, an assistant or an API, creates or resumes a mandate.

## 6. The objects

Both statements are JSON objects in their **canonical form** ([RFC 8785]), in UTF-8, and a signature covers exactly those bytes. Who gets one parses it, writes its canonical form again and compares: **one byte of difference refuses it**. So there is one way to write each statement, and `45.0`, `4.5e1`, a key twice, spaces or another order of the members never pass. The examples here are laid out for reading, and are not in that form.

A statement is also refused if it is larger than its limit, has a lone surrogate, more than 32 levels or an integer beyond ±(2^53 - 1); if a member is missing or is not listed here (outside `tool`, which is the site's); or if a value is outside the limits below. Base64url has no padding, and no bits left over that are not zero.

**One table of what is signed.** An implementation has this table in code, closed, and takes no type, prefix or key from what it is checking. An object of one row never passes where another is expected.

| Object | `type` or `typ` | What is signed | Key |
|---|---|---|---|
| Approval (0001) | `urn:agent-handle:approval:1` | `xac-approval-v1` | the owner's |
| Mandate (6.1) | `urn:agent-handle:mandate:1` | `xac-mandate-v1` | the owner's |
| Resuming a mandate (8.3) | `urn:agent-handle:mandate-resume:1` | `xac-mandate-resume-v1` | the owner's |
| Use (6.3) | `urn:agent-handle:mandate-use:1` | `xac-mandate-use-v1` | the holder's |
| Registration and question (7.1, 7.2) | `agent-holder-key+jwt`, `agent-holder-status+jwt` | a JWS, which begins with `eyJ` and so never with a prefix | the holder's |
| Delegation (0014) | `urn:agent-handle:delegation:1` | `xac-delegation-v1` | the owner's |
| Delegated approval (0014) | `urn:agent-handle:delegated-approval:1` | `xac-delegated-approval-v1` | the delegate's |

### 6.1 The mandate

At most 32 KB:

```json
{
  "type": "urn:agent-handle:mandate:1",
  "iss": "https://provider.example",
  "aud": "https://charge.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "connection": "the agent_connection of the ID token",
  "responsible": { "kind": "person" },
  "signer": { "role": "self" },
  "holder": {
    "kind": "machine", "id": "h_5Rk2...", "proof": "es256-1",
    "cnf": { "jwk": { "kty": "EC", "crv": "P-256", "x": "...", "y": "..." } }
  },
  "actions": [ {
    "tool": { "name": "reserve_charger", "description": "...", "inputSchema": {},
      "_meta": { "com.xagentconnect/mandate": { "undo": "cancel_charger" } } },
    "arguments": {
      "station": { "one_of": ["MAD-014", "MAD-022"] },
      "minutes": { "integer_between": [15, 60] },
      "start": { "time_within_seconds": 86400 }
    }
  } ],
  "limits": { "max_uses": 1, "window_seconds": 86400, "total": 90 },
  "summary": "Until 31 March 2027, 22:00 UTC, your machine may ...",
  "iat": 1798794000,
  "exp": 1806530400,
  "nonce": "at least 128 random bits, base64url"
}
```

| Member | Rule |
|---|---|
| `iss`, `aud`, `sub`, `connection` | One provider, one site (its `client_id`), one live grant (0003, 4). A reconnection needs a new mandate. `iss` and `aud` have at most 1,000 characters, `sub` and `connection` 1 to 255 |
| `responsible`, `signer` | Exactly as above in this version. They are the provider's claims |
| `holder.kind` | `machine` or `agent`. The owner says which |
| `holder.id` | 22 to 64 of `[A-Za-z0-9_-]`, at least 128 random bits, **new for each mandate**. No name, plate or serial number |
| `holder.proof`, `holder.cnf` | `es256-1`, and a public P-256 key with exactly these four members. **A key of its own**: by RFC 7638 thumbprint it is not the owner's recorded key, a signing key of the provider or of the site, nor the key of another mandate or delegation that this side has on record |
| `actions` | 1 to 3, each with `tool` and `arguments`. No two have the same `tool.name` |
| `tool` | The **whole definition** as the site serves it, as in 0001, 6.1, with its `_meta` |
| `arguments` | One constraint (below) for every argument that a use has; `{}` for a tool without any. Each is in `properties` of the `inputSchema`, and each one that it requires is here. An argument of the tool that is not here cannot be sent. **Every value that is allowed passes the schema of that argument**: each value of `equals` and `one_of`, both ends of `integer_between`, and for `time_within_seconds` a text of that form |
| `limits.max_uses`, `window_seconds` | At most `max_uses` (1 to 100) uses in any `window_seconds` (3,600 to 8,640,000, and not more than `exp` - `iat`) |
| `limits.total` | Uses in all: from `max_uses` to 1,000. All the limits are shared by all the actions |
| `summary` | Text of 1 to 1,000 characters, generated by code from the other members, for people. No decision reads it, and a site does not show it as its own |
| `iat`, `exp` | `exp` is after `iat`, by at most 8,640,000 (100 days). **Each side also refuses an `iat` more than 30 s ahead of its own clock**, which would stretch those days, and an `exp` that is past |
| `nonce` | 22 to 200 characters of base64url |

A **constraint** is an object with exactly one member:

| Constraint | Its value | The argument fits if |
|---|---|---|
| `equals` | a value | it is that value |
| `one_of` | 1 to 20 different values | it is one of them |
| `integer_between` | `[min, max]`, two integers, `min` ≤ `max` | it is an integer from `min` to `max`, both included |
| `time_within_seconds` | an integer from 1 to 8,640,000 | it is a time, as below |

- A **value** is a boolean, an integer, or a text of 1 to 200 characters without control, invisible or direction-changing ones: none with the Unicode general category `Cc`, and none with the property `Default_Ignorable_Code_Point` or `Bidi_Control`. Here and in every limit of this text a character is a code point. A value fits only the same JSON type and the same code points. No object, list, fraction, pattern or wildcard.
- A **time** is a text of the form `YYYY-MM-DDThh:mm:ssZ` and of no other (no offset, no fraction, no small letters, no second 60), a date that exists, not before the `iat` of the use, at most that many seconds after it, and not after the `exp` of the mandate.

**Any change is a new mandate.** There is no edit, extension or automatic renewal.

### 6.2 The owner's signature

Creating a mandate is a sensitive decision. The provider shows, on its own screen and under the rules of v0.1, 8.2: the site's host, the kind of holder and the owner's own name for it, each action with every allowed value, the limits, the end date, that the owner answers for what is done, that the site will learn the kind of holder and the limits, and that these actions will run **without asking again**. The owner chooses or enters every value. A site, a model or the holder MUST NOT fill one in unmarked.

The owner signs with the proof key that the site recorded for this connection (0001, 5), user verification `required`, over

```
challenge = SHA-256( "xac-mandate-v1" || 0x00 || mandate_bytes )
```

The rules of [0002](0002-standing-permissions.md), 5.3 on freshness apply: the provider's server builds the statement when the owner opens the signing screen, it is pending for that owner and session, it is used once, and it is refused 300 s after its `iat`. The provider MUST refuse it while a recovery delay runs for the account. It checks the assertion as 0001, 7, points 7 to 9 describe, with this challenge.

A connection has at most **3** mandates that have not ended. Both sides count them.

### 6.3 The use

At most 4 KB:

```json
{
  "type": "urn:agent-handle:mandate-use:1",
  "mandate": "the s256 of the mandate",
  "aud": "https://charge.example/.well-known/agent-client/client.json",
  "use_id": "at least 128 random bits, base64url",
  "seq": 4,
  "tool": "reserve_charger",
  "arguments": { "station": "MAD-014", "minutes": 45, "start": "2027-01-04T18:30:00Z" },
  "iat": 1799083800,
  "exp": 1799084100
}
```

| Member | Rule |
|---|---|
| `aud` | The site, as in the mandate |
| `use_id` | 22 to 64 characters of base64url. New for each use |
| `seq` | From 1. Higher in each new use than in any before. **The holder writes it down before it signs**, so a restart never uses one twice. A holder that lost its count goes on from `last_seq` (7.2) |
| `tool` | The `name` of one of the `actions` |
| `arguments` | **Exactly** the names that the action has a constraint for: all of them and no other, also those that the tool calls optional |
| `iat`, `exp` | `exp` is after `iat`, by at most 900 s, and not after the `exp` of the mandate. `iat` is not before that of the mandate |

The signature is ES256 with the key of `holder.cnf` over

```
"xac-mandate-use-v1" || 0x00 || use_bytes
```

It is exactly the 64 bytes `r || s` of a JWS. DER, 63 or 65 bytes are refused. (The owner's passkey signature is DER, as in 0001, 6.2.)

### 6.4 Telling the site

Once the owner has signed, the provider sends `urn:agent-handle:event:mandate-created` to `agent_events_url`: a Security Event Token as in 0003, 5, with this event:

```json
"events": {
  "urn:agent-handle:event:mandate-created": {
    "connection": "the agent_connection of the ID token",
    "mandate": {
      "statement": "base64url(mandate_bytes)",
      "authenticatorData": "base64url",
      "clientDataJSON": "base64url",
      "signature": "base64url(DER)"
    }
  }
}
```

**No use exists before the site took it.** Until the `202` the mandate is `pending`, and the provider takes and sends no use of it.

**The site** checks the token as 0003, 5 says, for a live connection made under 0.3 with a recorded key. Then all of this:

1. the form (6, 6.1), with `iat` and `exp` against its own clock;
2. the owner's assertion and the four members of this connection, as checks 5 and 6 of 8.2;
3. the key of the holder is one of its own (6.1);
4. each `tool` equals the definition served now, and each `undo` is served and is in the `exit_tools` in force;
5. this `s256` has not ended here (9.2, 9.3), **however often it is sent again**, and the person has not refused all mandates (9.2);
6. there are fewer than 3 others on this connection that have not ended, and room among the ends (9.3).

It records the mandate, lists it on the person's page (9.2) and answers `202` with no body. The same bytes again get `202` and change nothing. It answers `400` as in 0009, 4 to whatever fails, the same for every reason, and `503` if it cannot tell now. The site SHOULD tell the person by a channel of its own that a mandate was made: a dishonest provider would not.

**The provider** repeats after no answer, `429` or `5xx` at the pace of 0003, 7. Any other answer than `202`, or 24 hours without one, ends the mandate, and the owner is told that the site did not take it.

**Ends first.** While an end of another mandate of this connection waits for a valid answer (9.3), the provider sends that end first, at once and not when its next turn comes, and holds the `mandate-created` back, so that the site counts right. **It holds it back for one hour after that end at most.** Then it sends it, whatever the site said about the end, and goes on asking about the end as 9.3 says. A site that never confirms an end must not leave its owner without a new mandate until the old one's `exp`; and nothing is lost, because the provider sends no more uses of the old one. Before the owner signs a new one, the screen says which ends the site has not confirmed. **An older end does not hold it back** and has its own turns (9.3). The provider MAY ask again about a few of those first, 5 at most, so that many of them do not become a flood with each new mandate. If the site still counts three, it answers `400` and the new one does not begin. The owner then ends the old one at the site (9.2), or ends the connection and connects again.

### 6.5 Counting

**Both sides count by the `iat` of the uses**, which the holder signed. So they reach the same answer, however long a call was on its way. **The provider also counts by its own clock**, because the holder chooses the `iat`.

- A new use with `iat` = *i* fits the window if fewer than `max_uses` units have an `iat` *u* with |*i* − *u*| < `window_seconds`. Exactly 86,400 s later is outside.
- **At the provider it also has to fit by the provider's clock**: fewer than `max_uses` units were taken there in the last `window_seconds`. The moment of a unit is that of step 11 of 8.1, when this `use_id` got it. It never moves, and a repeat of a use that has its unit is never counted again. So a lost answer causes no `limit`. If either count has no room, the answer is `limit`, with a `Retry-After` that is enough for both.
- It fits the total if fewer than `total` units are taken.
- A unit is taken in the atomic step of section 8, on each side. It comes back only if a receipt says `not_done` (section 10), or if the provider knows that no request with that use left. `unknown` and an undone booking keep it.

`iat` is checked against each side's clock, so a holder can move it by 15 minutes and 30 seconds at most. By the `iat` alone, one group of uses signed with the oldest date and the next with the newest would fit in two windows and take 15 minutes and 30 seconds less than one. The provider's own count stops that. The site does not count by its clock: a call that reached it late would be `limit` there and not at the provider, with nobody at fault.

**What remains.** If the provider is compromised, or does not count, the site counts by the `iat` alone. Whoever also has the holder's key, as such a provider does for an agent that it runs, can then do up to twice `max_uses` within a window, once: the group after that has to wait. The total holds. And a use that the provider took in time can reach the site later, up to its own `exp`, if the site was out of reach. **Every other time limit is measured with each side's own clock**, never with a time that the other wrote.

## 7. The holder and the provider

The holder speaks to the provider, and never to the site. It finds `agent_mandate_endpoint`, below *E*, in the metadata of the issuer (v0.1, 4.2) that the owner gave it. The three addresses take `POST` over `https` only, answer `application/json` with `Cache-Control: no-store`, and send no CORS header.

**The signature first, then the limit.** For a use or a question the provider reads the record that it names and checks its signature before it limits anything. One with a good signature counts for its own mandate or holder, and for nothing else. The provider MUST limit that. One without counts for the network that it came from, and beyond that limit gets `429` with `slow_down`. **Nothing that anybody sends without a good signature may keep out a holder**, not even from the same network, which in a mobile network is that of many strangers. So a count over all callers together MAY warn the operator, and MUST NOT refuse a good request. The registration follows the same idea with its code (7.1). Limits on volume, so many requests that checking them is too much work, belong in front of the provider.

**They are open to anybody, so without a good signature they say nothing.** A mandate that does not exist, one that is active, paused or ended, and a bad signature get the same status and the same body, and the provider does the work of one signature check in every case. Such a request changes nothing: no `seq`, no unit, no signal, and no wait for the real holder.

For an agent that the provider runs itself these requests MAY stay inside, with the same objects and the same checks.

### 7.1 Registering the key

The holder is registered **before** the owner signs, because the mandate names its key.

1. The owner, in a signed-in session, begins a mandate. The provider shows a **code** of 8 characters from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, chosen at random, valid for 10 minutes and for one key: the first good registration uses it up. The owner gives it to the device.
2. The holder makes a **new** P-256 key pair for this mandate, which SHOULD be one that cannot be exported, and sends `POST E/holders`, `Content-Type: application/jwt`. The body is a JWT signed with the new key:

   ```json
   { "typ": "agent-holder-key+jwt", "alg": "ES256",
     "jwk": { "kty": "EC", "crv": "P-256", "x": "...", "y": "..." } }
   ```
   ```json
   { "aud": "https://provider.example", "iat": 1798793700, "jti": "unique", "code": "K7QMX2PD" }
   ```

   The code is the provider's fresh challenge, so the signature proves that the holder has the key now.
3. The provider checks the form, the signature with that `jwk`, `aud`, an `iat` within 300 s, a code that waits, and a key of its own (6.1) that no registration ever had here either. It uses up the code and answers `201`:

   ```json
   { "holder_id": "h_5Rk2...", "check": "493027" }
   ```

   Every failure gets `400` with `{"error":"invalid_registration"}`, the same for every reason. The provider MUST count wrong codes for each network, and answer `429` beyond a limit. **That limit changes the answer and does not stop anybody from guessing**: a good code is taken also from a network that passed it, because its owner may share that network. What makes guessing useless is the size of the code and step 4. **Nothing that anybody sends without a code that waits may keep out a registration with one**: no lock for everybody, and no limit that a stranger can use up for the owners. So the provider looks at the code first, and limits by itself how often one code is tried. There are 30^8 codes, each good for 10 minutes and one key. Even whoever guesses one gets no mandate: step 4 stops them.
4. The device shows `check`, six digits that the provider chose at random **after** the key arrived. **The owner reads it there and types it at the provider, which does not show it.** So a device that took the code first gets nowhere: the owner's own device shows an error and no digits. After three wrong entries or 10 minutes the registration is void.
5. The provider builds the mandate with `holder_id` as `holder.id`, and the owner signs it (6.2).

`holder_id` gives no power, and neither does the registration. The key of an `agent` MUST be kept out of reach of any model. **Code decides that there is a use, checks every value and signs; a model can only propose one.** No use may begin with a message, a ring, a playbook, a tool result or any other text of the site: a site could spend the mandate when it suits it.

### 7.2 Asking how the mandate stands

`POST E/status`, `Content-Type: application/jwt`. The body is a JWT with header `typ` `agent-holder-status+jwt`, `alg` `ES256`, signed with the holder's key, and claims `iss` (the `holder_id`), `aud` (the issuer), `iat`, `exp` (at most 60 s after `iat`) and `jti` (taken once).

```json
{
  "state": "active",
  "mandate": "s256",
  "aud": "https://charge.example/.well-known/agent-client/client.json",
  "actions": [ { "tool": "reserve_charger", "arguments": { "station": { "one_of": ["MAD-014", "MAD-022"] } } } ],
  "limits": { "max_uses": 1, "window_seconds": 86400, "total": 90 },
  "iat": 1798794000, "exp": 1806530400, "last_seq": 3
}
```

- `state` is `pending` (the owner has not signed, or the site has not taken it yet; no other member), `active`, `paused` or `ended`. `last_seq` is the highest `seq` that the provider has taken note of, 0 if none.
- A registration that lapsed, an unknown `iss` and a bad signature get `401` with `{"error":"invalid_signature"}`.
- While `pending` a holder asks at most every 5 seconds.
- **The holder does not get the tool definition**: its description and schema are site text (v0.1, 7.3). The names and values are still words of the site. The code of an agent keeps them, and shows a model only labels that the provider or the owner wrote (0005, 5).

### 7.3 Sending a use

`POST E/uses`, `Content-Type: application/json`, at most 8 KB, with exactly these members:

```json
{ "use": "base64url(use_bytes)", "signature": "base64url(64 bytes)" }
```

The answer to a use that the provider **took** is `200`:

```json
{ "use_id": "...", "state": "answered" }
```

| `state` | Meaning (as in 0005, 6) |
|---|---|
| `pending` | it was taken, and there is no final answer yet |
| `answered` | the site answered without an error |
| `answered_with_error` | the site answered with `isError` |
| `not_run` | nothing was done: the site refused it, or it was never sent |
| `unknown` | it may have been done |

`pending` is not final; the others are. The provider MAY wait up to 25 seconds for the site before it answers. The holder never gets the result, an error text or anything else of the site.

**Repeating.** The holder that got `pending`, or no answer, sends **the same bytes** again: after at least 1 second, then doubling the wait up to 60. The provider compares the use bytes, not the signature. A use that it took runs once and gets its state each time, also after its `exp` and after the end of the mandate. The provider keeps that record until the `exp` of the mandate plus 30 days. A holder MUST NOT sign a new use for a purpose whose use is `pending` or `unknown`.

**Offline.** A holder without a network can sign a use and send it later, within its `exp`. After that it is refused, and the holder signs a new one if it still wants the thing.

**Refusals**, with `{"error": "..."}`. In all of them nothing ran and no unit was taken:

| Status | `error` | When | The same bytes again? |
|---|---|---|---|
| 400 | `invalid_request` | the form of the request or of 6.3: also a signature that is not 64 bytes, or a life of more than 900 s. And, after the signature held, an `aud` that is not that of the mandate | no |
| 401 | `invalid_signature` | unknown mandate, or a bad signature: one answer for both | no |
| 409 | `use_conflict` | this `use_id` was taken or noted with other bytes, or `seq` is not higher than `last_seq` | no |
| 410 | `ended` | the mandate ended | never |
| 403 | `paused` | the mandate is paused, or still `pending` (6.4) | after it is `active` |
| 400 | `not_valid_now` | the dates of the use, also against those of the mandate | no |
| 429 | `busy` | another use of this mandate is `pending` | yes, after `Retry-After` |
| 403 | `not_covered` | the tool or a value is not in the mandate | no |
| 429 | `limit` | no unit is free; `Retry-After` says when one will be | yes, or a new use |
| 403 | `held` | the site holds this action (0010), or something of section 4 is missing now | yes, later |
| 429 | `slow_down` | too many requests | yes, after `Retry-After` |
| 503 | `temporarily_unavailable` | the provider, or the site's list of tools, is out of reach | yes, after `Retry-After` |

"Yes" ends with the `exp` of the use.

## 8. The decision

### 8.1 The provider

In this order. The first that fails gives the answer of 7.3:

1. the form of the request; then the mandate and the signature of the use with the key in it, with one answer for both;
2. a use that it already took: its state; and `use_conflict` for a taken `use_id` with other bytes, whatever the state of the mandate;
3. the mandate is `active` and not past its `exp`;
4. the dates of the use: `iat` at most 30 s ahead, `exp` not past, both within those of the mandate. So a late repeat is never a signal;
5. a new `use_id` with a `seq` higher than `last_seq`, or the same bytes as the last use that it noted. The bytes of an earlier noted use get `use_conflict` too, but are no signal. **From here on the provider has noted this use**, whatever comes next: its `seq`, and the hash of its bytes until its `exp` plus 30 s;
6. no other use of this mandate is `pending`;
7. the tool, every constraint, and the `inputSchema`;
8. the limits, by the `iat` and by its own clock (6.5);
9. no hold (0010), and the site still has all of section 4, or `held`; no risk signal (8.3). **A signal that is found here pauses the mandate**, and the answer is `paused`;
10. the fetch of `tools/list` that v0.1, 8.1 asks for: every `tool` of the mandate is there and equal, compared as parsed JSON with its `_meta`, and each `undo` is there and in the `exit_tools` in force. If one changed or is gone from a list or a rules file that was read in full, the mandate ends. **It ends at the first difference, in this fetch or in any other**, and does not come back if the site puts the old definition back;
11. in **one atomic step**: the state, `pending` and the limits again; then it takes a unit and records the use as `pending`. The same step writes the use in the owner's record, so that a crash cannot hide it.

Only then does a call leave. The provider MUST NOT send or repeat it after the `exp` of the use, nor after the mandate ended.

### 8.2 The site

**What it gets** is the `tools/call` of v0.1, 8.3, with these differences:

- The `typ` of the call token is **`agent-mandate-call+jwt`** (0005, 6.1 asks for a type of its own). A site that does not know it answers `401`, and never takes the call for one that the owner approved. All the claims are those of v0.1, 8.3. It is for `tools/call` only: `tools/list` keeps `agent-call+jwt`.
- `approval_id` **is** the `use_id`, so the record of v0.1, 8.3 makes a use run once.
- The token has no `act` (0014).
- `params.name` and `params.arguments` are those of the use, and `params._meta` has, beside the members of MCP:

```json
"_meta": {
  "com.xagentconnect/mandate-use": {
    "type": "mandate-1",
    "mandate": {
      "statement": "base64url(mandate_bytes)",
      "authenticatorData": "base64url",
      "clientDataJSON": "base64url",
      "signature": "base64url(DER)"
    },
    "use": {
      "statement": "base64url(use_bytes)",
      "signature": "base64url(r || s)"
    }
  },
  "com.xagentconnect/receipt-request": "execution-1",
  "com.xagentconnect/nonce": "as in 0010, 5.2: the same in each repeat of this use"
}
```

The provider MUST send the `nonce`. A site MUST NOT refuse a call without it (0010, 5.2): it MAY tell its operator. There is no other member in `mandate-use`. `authenticatorData` and `clientDataJSON` have at most 1,024 bytes each, and the DER signature at most 80.

**What it checks**, in this order:

| # | Check | If not |
|---|---|---|
| 1 | v0.1, 8.3, with that `typ`; the connection was made under 0.3 and has a recorded key and `agent_connection` | `401` |
| 2 | exactly one kind of evidence: `mandate-use` with this `typ`, and no `approval-proof`, `delegated-approval` (0014) or `act`; and with `agent-call+jwt`, no `mandate-use`. A call with none or with two is refused, and never falls back to another kind | `403` |
| 3 | **a record of this `approval_id`**, before anything that depends on the clock: the same use bytes **and** the same mandate bytes get the stored answer, or `approval_in_progress`, and take no unit. Other bytes, or a record of a call of another `typ`, get `approval_conflict`. A record that an end left (9.3; 0003, 6) gives its answer to any call | `409` |
| 4 | the form of both statements and of `mandate-use` (6, 6.1, 6.3), and a `receipt-request` | `403` |
| 5 | the assertion, as 0001, 7, points 7 to 9, with the challenge of 6.2 and the key **recorded for this connection**, never one that came with the call | `403` |
| 6 | `iss`, `aud`, `sub` and `connection` of the mandate are those of this connection | `403` |
| 7 | the signature of the use, with the key in `holder.cnf` | `403` |
| 8 | the use: `mandate` is the `s256`, `aud` is the site, `use_id` equals `approval_id`, `tool` and `arguments` equal those of `params`, as parsed JSON | `403` |
| 9 | the dates of the use (30 s skew at both ends), and, without skew, that they are within those of the mandate; the `iat` of the mandate at most 30 s ahead | `403` |
| 10 | **a receipt can be signed**: the key is at hand now. If not, nothing runs, no unit is taken and nothing is recorded | `503` |
| 11 | the mandate did not end here | `ended` |
| 12 | the site recorded this mandate when it was told of it (6.4). **A good signature is not enough**: the person must have been able to see it on their page | `403` |
| 13 | each `tool` equals the definition served now, as parsed JSON with its `_meta`, and each `undo` is served and in the `exit_tools` in force | `ended` |
| 14 | every constraint, exactly the arguments of the action, and the `inputSchema` | `not_covered` |
| 15 | its own rules, holds and authorization. **A mandate gives no right against them** | as below |
| 16 | in **one atomic step**: the connection is live, the mandate did not end, `seq` is higher than in any use that took a unit here, the limits **as the site counts them** have room; then take a unit and create the record of v0.1, 8.3 | in this order: `ended`, also if the total is spent; `needs_person` for `seq`; `limit` for the window |

**A connection that ends while its call is being checked** gets `ended`, not `401`: check 1 had passed, and check 16 finds the end.

No check is skipped because an earlier call passed it. **A store that changes one record at a time** can do check 16, and step 11 of 8.1, in several writes, in this order: reserve the unit **under this `use_id`**, so that the same use finds its own unit and never takes two; then enter the connection and the mandate, both still live; then create the record of the call. A stop between any two leaves at worst a unit taken for nothing. It never lets a use run twice, run without a unit or run after the end.

**Two kinds of refusal.** `403` has a JSON-RPC error whose `data.reason` is `mandate`, code `40302`, the same for every check; it is not recorded. The others are a final result, recorded for this `approval_id` like any other, with a receipt that says `not_done`. There is one exception: a call that finds the record that an end left (check 3) gets a receipt only if it passes checks 4 to 9, because a receipt says that they passed (section 10). Without it the answer is the same, and has none:

```json
{ "resultType": "complete", "isError": true,
  "content": [ { "type": "text", "text": "Nothing was done." } ],
  "_meta": { "com.xagentconnect/mandate-refused": "limit", "com.xagentconnect/receipt": "..." } }
```

| `mandate-refused` | Meaning |
|---|---|
| `ended` | the mandate ended here, its total is spent, or a tool definition or its `undo` changed. The site records the end at the first difference, and it is final |
| `limit` | no unit is free in the window, as the site counts |
| `not_covered` | the tool or a value is not in the mandate |
| `needs_person` | the site wants the person for this, for whatever reason of its own. **An action that would wait for a confirmation at the site** (v0.1, 9) gets this in place of `awaiting_confirmation`, and does not begin. If the site learns it only while the action runs, it answers the same: nothing was done, the receipt says `not_done`, **the unit comes back on both sides**, and no confirmation at the site makes it go on later |

A hold or a refusal by a published rule is answered as in 0010, 5.2 and takes no unit; the site's own authorization answers as in v0.1.

**While it runs.** The step that makes the action take effect MUST check that neither the connection nor the mandate ended meanwhile, as 0003, 6 asks for a connection.

### 8.3 After the answer

| The site's answer | State for the holder | Unit | Mandate |
|---|---|---|---|
| no `isError`, and a receipt that holds, says `done` and is of the same values | `answered` | kept | stays |
| `isError`, and a receipt that holds and says `not_done` | `answered_with_error` | back | stays |
| `mandate-refused` `limit` | `not_run` | kept: the site counts more than the provider, so the provider waits as if the use had run | stays |
| any other `mandate-refused` | `not_run` | back, with such a receipt | `ended` ends it; `needs_person` pauses it; `not_covered` stays |
| `awaiting_confirmation` in the result or the receipt, against 8.2: it may still be done | `answered` | kept | paused, as `needs_person` |
| a hold (0010) | `not_run` | back, with such a receipt | stays |
| a refusal of v0.1, 8.5, and no earlier request may have run | `not_run` | kept | stays |
| any answer whose receipt is missing, does not hold, differs or says something else | by `isError` | kept | paused |
| no final answer at the `exp` of the use, or a refusal after a request that may have run | `unknown`, or `not_run` if nothing was sent | kept; back if nothing was sent | paused if `unknown` |

A receipt that cannot be checked yet (0004, 5) decides nothing until it can.

**Risk signals.** Found by code. A model may add one, never remove one. Any of them **pauses** the mandate:

| Signal | |
|---|---|
| `site_changed` | the site's `client_name`, `redirect_uris` or signing keys changed in the last 24 hours |
| `sequence` | step 2 or 5 of 8.1 finds a conflict: a well signed use, **with dates that are good now**, whose `use_id` was noted with other bytes or whose `seq` is not higher. It suggests a copied key. The same bytes again are a repeat, and never a signal |
| `refused` | two **refusals** in a row, or five **attempts without effect** in a row, as below |
| `idle` | no use for 30 days, counted from the latest of the signature, the last resuming and the last use that took a unit |
| `recovery` | an account recovery is under way |
| `receipt`, `unknown`, `needs_person` | as in the table above |

**What counts for `refused`.** "In a row" means with no use between them that was `answered`; resuming starts again from zero.

| The use ended with | Refusal | Attempt without effect |
|---|---|---|
| `not_covered`, at the provider or at the site | yes | yes |
| a refusal of v0.1, 8.5 by the site: `400`, `401`, `403`, `404`, `413`, `approval_conflict` or a JSON-RPC error | yes | yes |
| `isError` with a receipt that says `not_done`, such as "that charger is taken" | no | yes |
| `limit` from the site | no | yes |
| any other refusal at the provider (`limit`, `busy`, `paused`, `held`, `not_valid_now`, `slow_down`, ...), or a hold | no | no, and it does not break the row |

So a unit that comes back does not give tries without end.

**Resuming.** A paused mandate sends nothing. It resumes only with a fresh passkey assertion of the owner on the provider's screen, which names the signals. It is made with the proof key of this connection, as in 6.2, over

```
challenge = SHA-256( "xac-mandate-resume-v1" || 0x00 || resume_bytes )
```

where `resume_bytes` is the canonical form of an object with `type` (`urn:agent-handle:mandate-resume:1`), `mandate` (the `s256`), `signals` (their names, each once, in alphabetical order), `iat` and `nonce`. It is used once and refused after 300 s, or if there is a new signal meanwhile. It stays at the provider. No API, model, holder, delegate (0014) or recent sign-in resumes a mandate. The owner is told of every pause. `site_changed` and `recovery` cannot be resumed before they are over.

The provider MUST NOT tell the site that a mandate is paused, or that a use was stopped or why.

## 9. Ending it

A mandate ends at its `exp`; when its total is spent and the last use has a final answer that keeps its unit; when the owner says so, at either side; when the connection ends; when the proof key of the connection is removed; when a tool definition changes (8.1, point 10); when the holder is reported lost, sold or replaced; and when the handle is given up. **A new holder always means a new key, a new `id` and a new mandate.** Ending one does not undo what was done; the `undo` tool stays available. No hold (0010), full store or lost network stops anybody from ending a mandate.

### 9.1 At the provider

One tap in any signed-in session, without a passkey. It works at once: after it commits, no use or repeat is sent. A use whose answer is still missing is `unknown`. The provider lists every mandate with its actions, limits, uses, state and the reason of a pause.

### 9.2 At the site

The site MUST show the person, on the page of their account where the connection is, and at `exit_url` once they are signed in at the site, every mandate that it recorded (6.4) on a live connection, **also one that was never used**, and for 30 days after its end:

- the first 8 characters of its `s256`, which the provider shows too, so that both lists can be compared;
- the provider's host, and whether the holder is a machine or an agent;
- each action with every allowed value, the limits and the end date, written by the site's code from the signed members;
- the uses that arrived: when, which action, which values, what became of it;
- whether it ended;
- **one control to end it**, for each one, without a passkey and without asking why; and next to it, that this undoes nothing, with the `undo` action by name.

Beside the list there is **one control to refuse all**: it ends every mandate of this connection and refuses those that come later, until the person, signed in at the site, takes that back.

It works even if the provider is down or dishonest. The end is final and there is no way back. The site then answers `ended`, and the provider that gets it ends the mandate too and tells the owner. The site shows no page to the holder.

### 9.3 Telling the site

If a `mandate-created` may have reached the site, the provider sends an event to `agent_events_url` when the mandate ends. After an end it sends no `mandate-created` of that mandate any more. It sends none for an end that the site knows: by `exp`, by the total, by an answer `ended`, or with the whole connection, which 0003 tells. It is a Security Event Token exactly as in 0003, 5, with this event:

```json
"events": {
  "urn:agent-handle:event:mandate-ended": {
    "connection": "the agent_connection of the ID token",
    "mandate": "s256",
    "exp": 1806530400,
    "notice_id": "mn_81f0...",
    "approvals": ["the use_ids that may have reached the site in the 24 hours before the end"]
  }
}
```

- `approvals` has at most 50, newest first, each once. `notice_id` is the same in every repeat. The event MUST NOT say why the mandate ended.
- The site checks it as 0003, 5 says, for a connection made under 0.3, and an `exp` at most 100 days and 30 s ahead. Anything else is `400`, as in 0009, 4.
- In one atomic step it records the end, **also for an `s256` that it does not know**, and keeps it until `exp` plus 24 hours. **That end wins** over a `mandate-created` that arrives later. Then it does 0003, 6, step 2, for each `approval_id` of the list, and the same for any other use of this mandate that has not finished. **Only the mandate ends**: the connection and every other call of it are untouched.
- A `use_id` without a record gets one that answers `ended`, so that a use still on its way finds it.
- **The event can come days after the end, and `approvals` names those uses all the same.** The site answers from what it keeps of each use until `exp` plus 30 days (section 10), also when the record of v0.1, 8.3 is gone. What it cannot tell any more, because the person had it erased, that time passed or its log is incomplete, is `received`, never `stopped` (0003, 6).
- **Made-up ends must not fill the site's store.** It keeps up to 100 ends for each connection of an `s256` that it never saw; the ends of recorded ones always have room. **So do those of one that this site refused**: when it answers `400` to a `mandate-created` whose assertion and members hold (6.4, point 2), it notes that `s256` until its `exp` plus 24 hours, up to 100 for each connection beside the others. Only the owner's passkey makes one. When the 100 are taken it still answers, and takes no new mandate on that connection (6.4, point 6). **An end that finds no room is not forgotten in silence:** the site keeps the latest moment until which it would have had to keep such an end, and takes no new mandate on that connection before it, also when some of the 100 have lapsed. It cannot tell any more whether a new one is one of those that ended. The mandates on record go on, and a new connection starts with room. **The wait is not renewed** by what the owner tries meanwhile, however often it is sent, nor by the ends of those tries: they are ends of ones that this site refused. They still win: such a mandate is never taken later.

**The answer** is `200` with `Content-Type: application/agent-mandate-ack+jwt`, never `202`. It is a JWT signed by the site as in 0003, 6, with that `typ` and these claims:

```json
{
  "iss": "https://charge.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1800000001,
  "jti": "...",
  "connection": "as in the event",
  "mandate": "as in the event",
  "notice_id": "mn_81f0...",
  "notice": "the jti of the event answered",
  "status": "already_executed",
  "actions": [ { "approval_id": "...", "status": "already_executed" } ]
}
```

`status` and `actions` have the values, the meaning and the rules of 0003, 3 and 6, read for the mandate in place of the connection. The provider checks the answer and tells the owner in the words of 0003, 7: "the site says".

**It repeats until the site answers.** Without a valid answer it goes on until the `exp` of the mandate, and for 24 hours at least: at the pace of 0003, 7 on the first day, and then at least once a day. A site that was out of reach would otherwise show as on, and count, what ended. After 24 hours the owner is told that the site did not confirm it, and until when it is asked. After an answer with the status `received` it repeats for 24 hours more. Then, and after any other valid answer, it stops.

**If the connection ends, 0003 tells the site**, and this event is not sent any more. But 0003, 7 stops after 24 hours, and a site that was out of reach would go on showing the connection and its mandates as on. So if the site may have a mandate or a delegation (0014) of this connection whose end it has not confirmed and does not know of by itself, the provider repeats `connection-revoked` until the last `exp` of those, at the pace of this section. After the first 24 hours its `approvals` is empty: the site may have deleted those records and could only guess (0003, 5). A `received` that comes after that day gives 24 hours more. **Erasing the person's account does not shorten this**: a permission must not stay on at a site because its owner left. The provider keeps only what it takes to send the notice (0003, 9), and `approvals` is empty once the records are deleted.

**A provider that stops offering these modules** goes on sending the events of the ends, and ends within 48 hours each mandate and delegation that is still on: nobody could see or end them there any more.

**The two ends do not mix.** `mandate-ended` never ends a connection. `connection-revoked` ends the connection **and** every mandate and delegation (0014) of it, without a notice for each.

**What "not ended" rests on:** the site's own record, plus a call token at most 60 s old, which is the provider's word that the mandate is live. If the event is lost, an honest provider still sends no more uses.

## 10. The receipt, and what an arbiter can use

The provider asks for a receipt of 0004 in every use, and the site MUST give one for every result, also for a refusal of 8.2 that is a result. This adds to 0004 the evidence `mandate-1`, which means that checks 1 to 9 and 12 of 8.2 passed (or 1 to 9, in a receipt for `ended`):

```json
"approved": {
  "evidence": "mandate-1",
  "statement_sha256": "the s256 of the mandate",
  "use_sha256": "the SHA-256 of the use bytes",
  "key_sha256": "the thumbprint of the passkey key that the site recorded"
}
```

All four are REQUIRED. The provider compares the last three with what it sent and recorded: another value fails check 5 of 0004, 5.

**The file for a case** is the record of 0004, 6, with the object `com.xagentconnect/mandate-use` as it was sent, the public key of the passkey, the compact JWS of the receipt, and the event of 9.3 with its answer, if any. Both sides keep these until the `exp` of the mandate plus 30 days, then delete them unless a case is open (0010, 8). A request for erasure goes before (0010, 8).

| Question | Can a third party check it? |
|---|---|
| The recorded passkey signed exactly these limits; the holder's key signed exactly this use | **Yes**, from the signatures |
| The use was inside the values allowed, and what the site says it ran is the same | **Yes** |
| The limits were respected | **Only against** a side: signed receipts can show too many, never that none is missing |
| It ran after the end | **Partly**: the signed answer and the receipt can contradict each other; the times are each side's word |
| The passkey is really that person's, they understood, or the device was not in other hands | **No** |
| Who is liable in law | **No**. The mandate says who accepted to answer |

A site MUST NOT describe a use as approved or signed "by the user". "Done by a machine, under limits signed with the passkey registered for this connection" is accurate.

## 11. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Holder key stolen or copied, or the device sold or lent with it inside | **Limited** | **Whoever has the key can use it: the provider asks for nothing else.** It gets only the allowed values within the limits. `seq` may reveal a copy, late. One tap ends it |
| Holder that misbehaves, or an agent steered by site text | **Limited** | Closed values, no free text, no money, undoable. **It can still do a permitted thing at a bad moment** |
| Provider's call key stolen, without the holder's key | **Yes** | No use can be made |
| Provider compromised, `agent` holder that it runs | **Limited** | **It has the agent's key too, so the second signature adds nothing.** The limits that the passkey signed, counted by the site, and ending at the site remain |
| Provider compromised, holder with its own key | **Mostly** | It cannot make uses. It can hide them, block them or ignore an end |
| Provider dishonest when connecting or signing | **No** | It supplies the passkey key and draws the screen (0001, 3). It could name a key of its own as the holder's |
| Another device in place of the holder | **Yes**, at an honest provider | The owner reads `check` on the device and types it. Not if the owner reads it from the wrong device |
| Mandate, use or notice used at another site or connection, or as another object | **Yes** | `aud`, `connection`, `s256`, own prefixes, types and `typ` |
| A use taken for a call that the owner approved | **Yes** | Own `typ`; `approval_conflict` across types |
| Repeats, parallel uses, or an end racing a use | **Yes** | One atomic step on each side. A use that committed first counts as executed |
| Holder with a false clock | **Yes**, at an honest provider | It also counts by its own clock (6.5). At the site alone, up to twice `max_uses` in one window, once |
| A mandate that the person never saw at the site | **Mostly** | The site takes no use of one that it was not told of, and lists it at once. The person has to look, or be told |
| A site that steers an agent into spending the mandate | **Limited** | No use begins with text of the site (7.1). What an agent reads elsewhere is not covered |
| A stranger at the provider's addresses | **Yes** | One answer without a good signature, and nothing changes. Neither wrong codes nor bad signatures keep out a device, also from its own network (7, 7.1). A flood that is too much to check can still slow the provider down: that is for what stands in front of it |
| Mandate too broad, signed in haste, or many small ones that add up | **Limited** | One site, three actions, 100 days, whole text on screen, no renewal, three at a time |
| Sub-delegation | **Yes** in the format, **no** outside it | A use must be signed by the key named. Nobody can stop a holder from obeying someone else |
| Site ignores limits or an end, or lies in a receipt | **No** | It signs what it says, which can be held against it |

**Privacy.** Uses by a machine can show where a person is and when. The site learns the kind of holder and the limits when the mandate is made, also if it is never used, since the person must be able to end it there. New keys and `id`s stop sites from linking a holder, and one site from linking two mandates by them.

## 12. Compatibility, and new names

Nothing in v0.1 or v0.2 changes. A side that does not implement this ignores the new members, and no mandate is offered. A site of 0.1 or 0.2 that gets a mandate call all the same answers `401`.

New identifiers: `agent_mandates_supported`, `agent_mandate_endpoint`, `agent_mandates`; `mandate-1`, `es256-1`; `com.xagentconnect/mandate`, `com.xagentconnect/mandate-use`, `com.xagentconnect/mandate-refused`; `urn:agent-handle:mandate:1`, `urn:agent-handle:mandate-use:1`, `urn:agent-handle:mandate-resume:1`, `urn:agent-handle:event:mandate-created`, `urn:agent-handle:event:mandate-ended`; `agent-mandate-call+jwt`, `agent-mandate-ack+jwt`, `agent-holder-key+jwt`, `agent-holder-status+jwt`; the prefixes `xac-mandate-v1`, `xac-mandate-use-v1` and `xac-mandate-resume-v1`; and version `0.3`.

The [schemas](../drafts/v0.3/schemas) check the shape of each object, and no more: this text prevails.

## 13. Out of scope

For later proposals: a person as holder, which is delegation with the approval of each use ([0014](0014-delegated-approvers.md)); an organization as signer or responsible party; charging with a price; a holder that calls the site directly; a holder at another provider; proof that a key cannot be copied; one refused use that becomes a proposal for the owner to approve. Until then the owner asks for that action in their own words.

## 14. Test vectors

[`mandate-cases.json`](../drafts/v0.3/vectors/mandate-cases.json) has the cases marked **V**, with real signatures and no private key ([how to read it](../drafts/v0.3/README.md)). A small reader written from this text runs them in `npm test`, and so does the code of each kit. The others are about behaviour over time or between the two sides: each kit has tests of its own for its side, and [`examples/mandates`](../examples/mandates/README.md) plays both kits against each other. "Refused" means that nothing ran and no unit was taken.

| # | | Case | Expected |
|---|---|---|---|
| 1 | V | A good use at the site | it runs, one unit |
| 2 | V | A second use 23 h 59 min after the first; exactly 24 h after | `limit`; it runs |
| 3 | | Two uses at the same moment | one runs; the other is `busy` at the provider, `limit` at the site |
| 4 | V | A use whose `exp` is after that of the mandate; one that ran out; one from the future | refused |
| 5 | V | A `start` after the mandate's `exp`, before the `iat` of the use, too far ahead, on 30 February or with `+01:00`; a station not in the list; 61 minutes; `45.5`; `"45"`; a fraction of a second in `start`; an extra or missing argument | `not_covered` |
| 6 | V | A mandate with an unknown member, a key twice, two constraints for one argument, no `total`, 101 days, a window longer than its life, four actions, a `person` as holder, an object as a value, a value that the tool does not admit; the same mandate with a space more, another order, or `90.0` | refused |
| 7 | V | One byte changed in the mandate or the use; mandate signed with another passkey, without the UV flag, or with the prefix of 0001; use signed by another key, or in DER; a use that is not canonical (`45.0`) | `403` |
| 8 | V | A good mandate of another connection, another site, or another person | `403` |
| 9 | V | The same with `typ` `agent-call+jwt`; with an `approval-proof` beside it; with an `approval_id` that is not the `use_id`; with `act`; on a connection of 0.2 | `403`, `403`, `403`, `403`, `401` |
| 10 | V | The arguments of the call are not those of the use | `403` |
| 11 | V | The same use again, also after the end; another use with the same `use_id`, or the same use with another mandate | the stored answer, no unit; `approval_conflict` |
| 12 | V | The mandate ended here; the total is spent; the site changed the description of the tool, took the opt-in out, or took `undo` out of `exit_tools` | `ended` |
| 13 | V | A `seq` that is not higher, with a new `use_id` | `needs_person` |
| 14 | | A use sent to the provider twice, the second time after its `exp`; the same bytes again after a higher `seq`; another use with the same `use_id` or `seq` | one execution and its state; no signal; `use_conflict`, and paused |
| 15 | | A use signed offline, sent after 16 minutes | `not_valid_now` |
| 16 | | A tool with a fee, without a record of the provider, without `undo`, or whose `undo` is not in `exit_tools`; a fourth mandate; a connection of 0.2; a site without `connection-revoked` | cannot be created |
| 17 | | A code used twice, after 10 minutes, or with a key seen before; a `check` typed wrong three times | refused; the registration is void |
| 18 | | A mandate signed 301 s after its `iat`, twice, in another session, or during a recovery | not created |
| 19 | | An end while a use runs; an end notice before the first use arrives; a notice repeated | `received`, then `already_executed`; the use gets `ended`; the same answer |
| 20 | | An end notice with another connection, an `exp` in a year, or to a connection of 0.2 | `400` |
| 21 | | The person ends it at the site; the holder sends another use | `ended`; the provider ends it too, and the owner is told |
| 22 | | Each risk signal; then an API, a model, the holder or a recent sign-in tries to resume | paused; only a fresh passkey assertion resumes it |
| 23 | | The site holds `reserve_charger` (0010) | no use; ending the mandate and cancelling still work |
| 24 | | A receipt missing, with another station, or with another `use_sha256` | the owner is told; paused |
| 25 | | The answer is lost until the `exp` of the use | `unknown`, the unit is kept, paused |
| 26 | V | `mandate-created`: a good one; the same again; with an `iat` 31 s ahead; past its `exp`; for another connection; signed with another passkey; with a tool that the site does not serve so; on a connection of 0.2 | `202`, `202`; the others `400` |
| 27 | V | `mandate-created` after its end or after the person refused all; as the fourth; without room for its end; with the owner's key, a site's key or the key of another mandate as the holder's | `400` |
| 28 | V | A good use of a mandate that the site was never told of; of one whose end arrived first | `403`; `ended` |
| 29 | V | The site cannot sign a receipt now | `503`, and nothing ran |
| 30 | | Two `not_covered` in a row; four "that charger is taken" and a success; five of them; a site that answers `limit` twice | paused; not paused; paused; not paused, and the provider waits for the window |
| 31 | | At the provider's addresses: a mandate that does not exist, an ended one and a paused one, each with a bad signature | one answer, `401`, and nothing changes |
| 32 | V | A mandate and a call of the largest size | taken |
| 33 | | A stop between reserving the unit and creating the record, then the same use again | one unit, one execution |
| 34 | | More than 100 ends of mandates that the site never knew; then those 100 lapse, and one that found no room arrives as `mandate-created`, or another new one | `400` until the last of them would have lapsed; the mandates on record go on |
| 35 | | A site never confirms an end, and the owner signs another mandate | the screen says so; the new one is told one hour after that end; `400` if the site still counts three |
| 36 | | A use sent while the mandate is `pending` | `paused` |
| 37 | | The action finds while it runs that a person has to confirm at the site | `needs_person`, `not_done`, the unit back on both sides; paused |
| 38 | V | Each module of 0.2, mandates and delegated approvers, on a connection of 0.1, 0.2, 0.3, 0.4 and of a version that nobody wrote down, for an implementation that speaks 0.3 ([`version-cases.json`](../drafts/v0.3/vectors/version-cases.json)) | those of 0.2 work on 0.3; these two only on 0.3 |
| 39 | | 1,000 registrations with codes that nobody was given, from one network and from many; then an owner's device with a good code | `400`, or `429` for that network; `201` |
| 40 | | The site is out of reach for five days after an end, and nobody signs another mandate | it is told when it is back, and shows the end |
| 41 | | `max_uses` uses with an `iat` 890 s ago, and as many 30 s ahead, one window less 920 s later | the second group is `limit` at the provider until a window has passed by its clock |
| 42 | | While the 100 ends of case 34 last, the owner signs others, and each is refused, repeated and ended | `400`; the wait is no longer than before; none of them is taken later |
| 43 | | Two accounts of one site: the use, the mandate or the end of one, for the connection of the other | nothing runs; `403`, `400`; the other's mandate stands |
| 44 | | 700 requests without a good signature from ten networks, and 700 from the network of the holder; then the holder asks how its mandate stands and sends a use | `400`, `401` or `429`; the holder is answered, and the use runs |
| 45 | | The site is out of reach for more than a day, and the owner ends the mandate, and then the connection | the site is told when it is back, without a list of actions, and shows neither as on; nothing more is sent after the last `exp` |
| 46 | | 20 ends that a site never confirmed, and the owner signs another mandate | at most 5 of them are asked about again before it, beside those of the last hour |

## 15. Open questions

1. **Are the numbers right?** 100 days, 3 actions, 3 mandates, 100 uses a window and 1,000 in all are cautious starting points, not measurements.
2. **A rolling window** is exact, and not how people speak: "once a day". Is the difference a problem in use?
3. **Prices and no-show fees** are excluded, which may leave out many real chargers.
4. **`unknown` pauses the mandate**, because a second try could book twice. Is that too strict for a machine with a bad network?
5. Are two refusals, or five attempts without effect, the right point to ask the person again?

[RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
