# Proposal 0017: changing provider

**Status:** proposal for v0.3, a draft for comments. Unlike 0014 and 0016 it needs no connection of 0.3: it works on a connection of any version, and whether it becomes part of 0.3 is decided after the comments. Not part of v0.1 nor of 0.2. It changes no schema of either and nothing of v0.1; one paragraph of proposal 0010, section 5, names it as an exception, and [the final text of 0.2](../spec/xagentconnect-v0.2.md) leaves that paragraph out, because it rests on this draft. So in 0.2 no hold follows the person to another connection, and a site that carries one along departs from 0.2 there. Both starter kits have it, off by default (`experimental.providerChange`), by the same author. **The website kit carries holds, counts and cases to the new connection when it takes a statement (section 8, T16), with `experimental.field`. A person who connects another agent without a statement still sheds a hold (open question 1).** Decided on 29 December 2026: a hold follows the person who changes provider with a statement, and proposal 0010, section 5, now says so. The project made one security review of the draft and of the kits, and one of how the website kit carries holds; it has had no independent security review and no legal review.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027. Comments: [issue 20](https://github.com/alanlapid/xagentconnect/issues/20).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 6.4" are those of [v0.1](../spec/xagentconnect-v0.1.md); "0013, 6" is section 6 of [proposal 0013](0013-version-0.2.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A person has an agent at one provider and wants to take it to another. Their sites know the agent as a pair, the issuer and a `sub` that the old provider made up (v0.1, 6.4). The new provider has another issuer, and makes up another `sub`. To every site the agent that arrives is a stranger.

**What v0.1 and 0.2 give today, and this text does not change:**

- The person connects each site again from the new provider. A site keeps one agent for an account, so the new connection takes the place of the old one.
- The account at the site stays, with all that the site keeps in it.
- An address in a domain of the person's own stays the same (v0.1, 3.3). An address in the domain of the old provider does not: the person gets a new one.
- Nothing that the person allowed at the old provider comes along. Each permission is given again.
- A site of v0.1 that sees a known address with another agent behind tells the person so (0013, 6). It cannot know that the person moved it themselves.

So a connection is **not** kept with a site of v0.1 or of 0.2. It is made again. This module makes that shorter and lets a site that takes it know what happened. It does not make it unnecessary.

## 2. Summary

- **A list.** The old provider gives the person one file with the sites that their agent is connected to.
- **One press for each site.** The new provider reads the file and sends the person to each site's own page. The person connects there, with the consent of every new connection.
- **A statement.** For each site that asks for it, the old provider signs "this agent moves to that address". The new provider hands it to the site with the new connection. A site that can check it knows that the new agent takes the place of the old one, by the will of the person.
- **Nothing depends on the old provider.** Without the list the person opens each site themselves. Without the statement the connection is a new one, as today.
- **No permission moves.** Not through the list, not through the statement.

## 3. Threat model

### 3.1 What is protected

1. **The account at each site.** Nobody but the person may link an agent to it.
2. **What the person allowed.** Nothing allowed at the old provider may work at the new one without a new approval.
3. **Where the person has accounts.** The list of their sites is personal data.
4. **The address.** A site must not take a new holder of an address for the person.

### 3.2 Who may attack

| Who | What they have |
|---|---|
| The old provider, hostile | Its signing keys, the `sub` of every connection, the list of the person's sites, live tokens until each site ends its connection |
| The old provider, gone or unhelpful | Nothing. It does not answer, or it refuses to give the list |
| The new provider, hostile | The list that the person brought, the statements in it, the consent screens of the new connections |
| A thief of a session at the old provider | A signed-in browser session, and not the passkey |
| A thief of the file | The list and its statements |
| A thief of a session at a site | A signed-in session of the person's account there |
| A thief of a session at the new provider | A signed-in browser session, and not the passkey |
| A site | Its own connection, and what the two providers tell it |
| Somebody on the way | What passes through the person's browser |

### 3.3 The rule that carries the rest

**A statement is a remark about a connection that the person makes anyway.** It never stands in for the session at the site (v0.1, 6.4), for the consent at the new provider (v0.1, 6.3) or for the check of the address (v0.1, 6.4). A site treats a connection with a bad statement exactly as one with no statement. So whoever forges, steals or replays a statement gains at most what they could do without one.

### 3.4 Each attack, and what stops it

| # | Attack | What stops it |
|---|---|---|
| T1 | The old provider signs a statement that moves a person's connection to an agent of the attacker | The site takes a statement only about the connection of the account that is signed in now (section 7, step 3). The attacker would need that session, and with it could connect an agent without any statement |
| T2 | The old provider puts false sites, addresses or permissions into the list | The new provider believes nothing in the list. It reads each site from the site's own address, opens only the site's own door or front page, and makes nothing from the list but a line on a page (section 6). A line can still name a real site that the person never used: the person sees its host, and connecting it takes the consent of any connection |
| T3 | The old provider keeps using its tokens after the move | The site ends the old connection at once when the new one is linked, whatever the old provider answers (v0.1, 6.5) |
| T4 | The old provider refuses the list, or is gone | The person opens each site and connects again. A statement signed before it went is checked with the keys that the site pinned, and nobody is asked (section 7, step 5) |
| T5 | The old provider gives the address to somebody else afterwards | Forbidden for its own domain (0013, 6). The site keys on the issuer and `sub`, never on the address |
| T6 | A session at the old provider is stolen, and the thief makes a list for an address of their own | The list takes the passkey, with a challenge for that agent and that address, used once. The person is told of every list on every channel (section 5). A statement would still need the person's session at the site |
| T7 | The file is stolen | Each statement names one site and one new address, and lasts 7 days. The thief cannot make that address answer for them. For any other address the site refuses the statement. What leaks is where the person has accounts: section 9 |
| T8 | A session at a site is stolen | v0.1 already lets whoever is signed in connect an agent. The statement adds nothing: for the thief's own address it is refused. A site SHOULD ask the person to sign in again before a connection (section 7) |
| T9 | A statement is used twice | The site keeps each `jti` until the statement runs out, and refuses a statement signed before the old connection was last made (section 7, steps 4 and 6) |
| T10 | The new provider claims that a connection of somebody else moved to it | As T1 |
| T11 | The new provider makes connections from the list by itself | It cannot. A site starts a connection only from its own page, in the person's session (v0.1, 6.4), and there is no token in the list |
| T12 | Something allowed at the old provider works at the new one | No message carries a permission. The list has none, and a member that looks like one is not read. The site gives the new connection only what the new consent says, and ends everything that hung on the old one (section 8) |
| T13 | A link starts a connection without the person, or fills the box with the address of a stranger's agent, which a provider of the attacker would connect with no consent of anybody | Nothing starts before the person presses the button on the site's page (v0.1, 6.4). The link of the new provider carries no address and nothing else about the person, and the page takes no address from a link (0012, sections 4 and 5; section 6 here). The person types it |
| T14 | A site learns from the statement where else the person has accounts | A statement holds the `sub` that this site already knows, the site's own `client_id` and the new address, which the site gets anyway |
| T15 | Somebody on the way swaps or removes the statement | It travels inside the ID token of the code exchange, from the provider to the site. Removed, the connection is a new one |
| T16 | A person under a hold of a site (0010) changes provider to shed it | The site MUST keep against the new connection what it held against the old one (section 8). See the open questions: connecting another agent without any statement sheds it today |
| T17 | A thief of a session at the new provider puts a list of their own there, with sites that look like the person's | A list makes no connection and carries no address to open: each line is a host that the new provider read itself. The page says that a line can name a site the person never used. At a site that the person does open, linking an agent takes their session there, and the consent of the new provider takes the passkey. What is left is a lure to a site that looks like another: section 3.5 |

### 3.5 What this module does not solve

- **A site where the agent is the only way in.** A site MAY sign a person in by their agent (v0.1, 6.4). If the old provider is gone and the site has no second way in, the person cannot open a session there, and nothing here opens one. v0.1 already says that such a site SHOULD offer a second way in.
- **An old provider that lies while it is still trusted.** It can sign ID tokens for the `sub` of any of its people, with or without this module.
- **A line that lures.** The old provider, or a thief of a session at the new one, can put a real site into the list that the person never used, with a host that looks like one they know. The new provider shows the host and nothing else of it, but it cannot know which sites the person had. A person who opens it is at a stranger's site.
- **A stolen file together with the person's own domain.** Whoever has the file and makes the person's own domain answer for them within the 7 days has a statement that holds. They still need the person, signed in at the site, to connect that address. The site then does not tell the person that another agent has the address.
- **A new address for contacts.** People and agents that wrote to the old address are not told. Nothing forwards.
- **What the old provider keeps.** That it deletes the person's data is between the two of them, and the law.

## 4. Terms

- **Old provider, new provider:** the one the person leaves and the one they go to. Each is a provider of v0.1 with its own issuer.
- **Old connection, new connection:** the connection of the site with the agent at the old provider, and the one with the agent at the new provider. They have different `iss` and `sub`.
- **The list:** the file of section 5.
- **The statement:** the signed text of section 5.2.

## 5. Leaving: the list and the statements

A provider says that it does this with the metadata member `agent_provider_change_supported`, a list that contains `"change-1"`. A site says that it takes statements with the client metadata member `agent_provider_change`, a list that contains `"change-1"`. A side that does not know the member ignores it (v0.1, 2.1).

An old provider:

- MUST give the list only to the owner, in an authenticated session, after fresh user verification with a single-use challenge bound to the agent and to the new address;
- MUST show the new address to the person before they confirm, and SHOULD ask them to read it letter by letter;
- MUST tell the person on every channel it uses for security news that a list was made, and for which address;
- MUST NOT end, change or pause anything because a list was made. The person ends the old connections, or the sites do;
- MUST NOT send the list to anybody else. The person carries it.

### 5.1 The list

One JSON object, at most 80 KB:

```json
{ "format": "xagentconnect-connection-list-1",
  "provider": "https://old.example",
  "address": "ana@old.example",
  "to": "ana@new.example",
  "made_at": "2027-02-01T10:00:00.000Z",
  "expires_at": "2027-02-08T10:00:00.000Z",
  "connections": [
    { "client_id": "https://shop.example/.well-known/agent-client/client.json",
      "scopes": ["agent:inbox", "agent:act"],
      "connected_at": "2026-11-03T09:12:00.000Z",
      "statement": "eyJ0eXAiOiJhZ2VudC1wcm92aWRlci1jaGFuZ2Urand0Ii4uLg..." } ] }
```

- `provider` is the issuer of the old provider. `address` is the address of the agent there. `to` is the normalized address that the agent has, or will have, at the new provider. For an address in a domain of the person's own the two are equal.
- `connections` has at most 100 entries, one for each live connection of that agent. `client_id` is the site. `scopes` and `connected_at` are for the person to read, and nobody acts on them.
- `statement` is there only for a site that says it takes one.
- The list MUST NOT hold a token, a key, a credential, a message or a permission.

### 5.2 The statement

A compact JWS signed with a current signing key of the old provider (v0.1, 8.3). Header: `typ` `agent-provider-change+jwt`, `alg` `ES256`, `kid`. Payload:

| Member | Meaning |
|---|---|
| `iss` | The issuer of the old provider |
| `sub` | The `sub` of the old connection, as this site knows it |
| `aud` | The `client_id` of the site, and nothing else |
| `to` | The normalized address of the agent at the new provider |
| `iat`, `exp` | In seconds. `exp` is at most 7 days after `iat` |
| `jti` | A value that this provider never signs twice, with at least 128 bits of entropy |

A statement says: "the owner of this connection asked us to say that their agent moves to that address". It says nothing about the new provider, and it is no promise that the old provider did anything else.

## 6. Arriving: the new provider

The person gives the list to the new provider. A new provider:

- MUST take a list only from the owner, in an authenticated session, and only if `to` is the address of an agent of that owner at this provider;
- MUST treat every member as written by somebody who may lie. It reads each site again from the site's own `client_id` (v0.1, 5), shows the host that it worked out itself, and MUST NOT show or open an address that the list gives;
- MUST NOT make a connection, a permission, a standing permission, a switch of a playbook or an approval from the list. The only thing a list becomes is a line on the person's page;
- sends the person, when they press the line of a site, to that site: to `https://{site host}/.well-known/agent-client/connect` if the site has the door of proposal 0012, and otherwise to the site's front page. The address has no query and no fragment: nothing about the person goes along, not even `to` (0012, section 5, rule 4);
- shows `to` on its own page, for the person to copy;
- runs the consent of v0.1, 6.3 for each site, in full, one site at a time. There is no "approve all";
- puts the statement of a site into the ID token of the code exchange, as the claim `agent_provider_change`, only when the site says that it takes one, the new connection is for the address `to`, and the statement has not run out. It MAY send it again at a later connection of the same site: the site takes it once;
- SHOULD delete the list 30 days after it came, and when the person says so.

**The person types the address at the site.** This module adds no way for a link to fill the address box, and relaxes nothing of proposal 0012: the query of the door's address does not reach the page (0012, section 4), and the page takes no address from its own address (0012, section 5, rule 7). A link is written by anybody: a box that holds the address of an attacker's agent is one press away from that agent in the person's account, because the attacker's provider asks nobody for consent. That holds also for the address that the account has now, when it is in a domain of the person's own: whoever makes that domain answer for them would need one press of the person in place of the typing. A site without a door SHOULD NOT fill the box from a link either, though v0.1, 6.4 lets it.

## 7. The site

A site that gets `agent_provider_change` in the ID token of a code exchange first finishes every check of v0.1, 6.4, as for any connection. Then, with the account that is signed in:

1. **Form.** The statement is a compact JWS of at most 4096 characters with the header above, and `iss`, `sub`, `aud`, `to`, `iat`, `exp` and `jti` as above. `aud` is the site's own `client_id`. `iss` is not the issuer of the new connection. `exp - iat` is at most 7 days, `iat` is not more than 30 seconds ahead, and `exp` has not passed.
2. **Address.** `to` equals the `agent_handle` of the new connection, which the site has compared with what the person typed.
3. **Connection.** (`iss`, `sub`) is the connection that this account has now. Not one of another account, and not one that this account had before.
4. **Grant.** `iat` is not more than 30 seconds before the time the old connection was last made.
5. **Signature.** One of the keys pinned for the old connection verifies it (v0.1, 8.3). The site MAY refresh those pins first if the old provider answers. It MUST NOT trust a key that it cannot reach from a pin.
6. **Once.** The site has not taken a statement with this `iss` and `jti` before. It keeps the pair until `exp`.

If every step holds, the new connection **takes the place of** the old one:

- the site links the new connection to the account and ends the old one at once, as for any second agent of an account (v0.1, 6.5);
- it does not tell the person that a known address has another agent behind, because the person moved it. That notice is a SHOULD of 0013, 6, and this is the one case where a site that takes this module leaves it out. With a statement that does not hold, the notice is given as always;
- it SHOULD tell the person instead "your agent moved from old.example", with the way to disconnect it. The kits give the site `changedFrom` for that, and show no page of their own.

If any step fails, the site MUST go on as if there were no statement: the connection is a new one. It MUST NOT fail the connection, and MUST NOT tell the browser or the new provider which step failed, nor whether the old connection exists.

A statement MUST NOT sign anybody in, find or choose an account, or be taken outside a code exchange. A site SHOULD ask the person to sign in again, or to confirm with what it uses for a change of password, before it links an agent to an account.

## 8. What moves and what does not

| | At the site | At the providers |
|---|---|---|
| The account and its history | Stay | |
| The address | Stays if the domain is the person's own. Otherwise new | The old one is never given to another holder (0013, 6) |
| Tokens, pinned keys | New | New |
| Scopes | Those of the new consent, no more | Those of the new consent |
| Approvals, waiting proposals (v0.1, 8) | End with the old connection | Not copied |
| Approval key (0001) | New key. The site treats it as it treats any changed key | A passkey is bound to the old provider's domain |
| Standing permissions (0002) | End with the old connection | Not copied. The person makes them again |
| Mandates and delegations (0016, 0014) | End with the old connection | Not copied. The person signs them again |
| What a site may start (0007), lent data | Off and deleted, as for any new connection | Not copied |
| Messages and tasks (v0.1, 7) | The site's own copies stay | The old provider keeps them until the person deletes them. Nothing is delivered to the new one |
| Receipts and records (0004) | Stay where they are | The person downloads theirs from the old provider |
| Holds, counts and cases of a site (0010) | **Go on against the new connection** (the website kit does, with `experimental.field`) | |

A site MUST NOT give the new connection anything that needs the owner's approval because the old one had it. A site MUST apply to the new connection every hold and every count that was in force against the old one.

**Holds, and proposal 0010.** Proposal 0010, section 5, says that a hold does not follow the person to another connection, with this one exception, written there since 29 December 2026: a site that takes a statement keeps the hold against the connection that takes the place of the old one. It is the same case, with the same start, rule and facts and an end that is never later, and the site signs its notice again for the new connection. Calls of the old connection count for the limit of a rule and never start a new hold: the new provider did not send them. The old connection keeps what it had, so no statement takes a hold away, and none moves one to another account.

- **Without a statement nothing follows.** A person under a hold who connects another agent with no statement, or with one that does not hold, starts with nothing held. A new provider that does not hand the statement on has the same effect. This module does not close that (open question 1).
- **A hold for too many calls at the new provider.** Under 0010, section 5.1, a provider compares a `rate` or `repeat` notice with the calls that it sent. The new provider sent none of them, so it tells the owner that the notice does not follow the site's rules and still offers the action. The site refuses the call until the hold ends. A hold that a person of the site's team decided is shown as any other.

## 9. Privacy

- The list says where a person has accounts. The old provider gives it only to the person, the new provider keeps it only for the person, and neither shares it. A provider SHOULD say on the page what the file reveals.
- The new provider learns, for each site with a statement, the `sub` that the site knew the old agent by. It MUST NOT use it for anything but handing the statement on.
- A site learns that the person changed provider, from which and to which. It would see the same without this module.
- The new provider learns of a hold that goes on (section 8): the case, the rule, the facts and the references of its pieces, as the site signed them for the old connection. For calls those are the ids that the old provider gave its approvals. It does not get the `sub` of the old connection from the site.
- Making a list is the person's right to take their data along. A provider SHOULD offer it also when it does nothing else of this module.

## 10. Own domain and provider's domain

**A domain of the person's own.** The address stays. The person takes the list while the old provider still serves the address, then points the domain to the new provider, which proves control anew (v0.1, 3.3). `to` equals `address`. The old provider stops serving the address and revokes its grants (v0.1, 6.5); the sites see their old connections fail and suspend them. A suspended connection still counts in step 3 of section 7 while the account has it.

**The provider's domain.** The address changes. The person creates the agent at the new provider first, and types that address at the old one. The old provider keeps the old address unused for ever (0013, 6). This module defines no forwarding from the old address: an old provider could point it anywhere.

## 11. Conformance cases

1. A person with one connection moves: the list, the new provider, the site. The account has the new agent, the old connection is over at both ends, and an action at the new provider takes a new approval.
2. The same with an address in a domain of the person's own: no notice that another agent has the address.
3. A site without the module: no statement is made or handed on. The connection is a new one.
4. The old provider does not answer: a statement it signed before is taken, and without one the person connects again.
5. A statement about a connection of another account is not taken, and that account does not change.
6. A list with invented members, false sites and permissions connects nothing and opens no address of the list.
7. The old provider goes on calling after the move: the site runs nothing.
8. A list is not made without the passkey, nor with a passkey press given for another address.
9. A stolen list: statements are refused for any other address, in any account.
10. A statement is taken once, not for a connection made again after it, and not after `exp`.
11. Each failure of section 7, steps 1 to 6: the connection is made as a new one.
12. The link of the new provider has no query. A link with an address in it fills no box at the site, for any account and any address, and asks no provider anything.

Schemas and vectors are in [`drafts/later/`](../drafts/later/README.md). The kits run cases 1 to 12 in `site-kit/test/change.test.mjs` and `site-kit/test/change-attacks.test.mjs`. What a site holds and counts (section 8, T16) is in `site-kit/test/change-holds.test.mjs`: the website kit carries it to the new connection when it takes a statement, and not otherwise.

## 12. Open questions

1. **A hold that a person sheds by connecting another agent.** Section 8 has a site carry its holds to the new connection when it takes a statement. A person can also connect an agent with no statement at all, and then starts with nothing held. Whether a site should hold an account, not only a connection, belongs to proposal 0010.
2. **A site where the agent is the only way in, and an old provider that is gone.** A key of the person that no provider holds could open the account. It is a larger change, and not proposed here.
3. **Should the old provider be told?** Today it learns of the move from each site that ends its connection. A notice of proposal 0003 in the other direction is not defined.
4. **Should a site wait before it takes a statement?** A delay with a notice to the person, as for a lost phone (v0.1, 8.2), would give time to object. It also makes every honest move slower.
5. **A notice in place of the one of 0013, 6.** Section 7 leaves out "another agent has this address" when a statement holds. Whoever has a stolen file and the person's own domain (section 3.5) is then not announced by the site. Should the words "your agent moved from old.example" be a MUST, on a page of the site that the person cannot miss?
6. **Several agents.** One list is for one agent. A person with several makes one for each.
7. **The claim in the ID token or a member of the token response.** The claim is signed by the new provider, which says nothing about the statement. A plain member would do.
