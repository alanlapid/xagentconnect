# Proposal 0019: small teams

**Status:** proposal for v0.3, a draft for comments. It goes on top of [0014](0014-delegated-approvers.md), for version 0.3, and works only where 0014 does. Both starter kits implement it, off by default, by the same author. It has had no independent security or cryptographic review, and no legal review.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027. Comments: [issue 21](https://github.com/alanlapid/xagentconnect/issues/21).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

A bare section number is one of this text; "0014, 5.1" is one of a proposal. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A shop, a clinic desk or a family business has **one account** at a site, and several people who look after it. They should not all be able to do the same things, and people come and go. 0014 already gives each person listed actions on one connection, with a passkey of their own. Five things are missing for a team:

1. a connection has at most 3 delegations;
2. taking somebody out means ending each delegation, one by one;
3. who did what is spread over the delegations;
4. nothing lets the owner ask for two people;
5. 0014, 13 leaves open what happens when the person who signed leaves.

## 2. Summary

- **A team is a set of delegations of 0014**, one for each person and site. There is no object "team" and no role. What a person may do is what the owner signed for them.
- **On the wire there is one new member**: a site says how many delegations it takes (4).
- The rest is what the provider does: a second person for chosen actions (5), one step that takes a person out of everything (6), one list of who did what (7), and what happens when the holder leaves (8).

Two people have different permissions over the same thing when the owner signs two delegations with different actions. **The site enforces that by itself** (0014, 7.2, check 13), whatever the provider does.

## 3. What each part adds

| Need | Answer | New on the wire |
|---|---|---|
| Different permissions | 0014 as it is | nothing |
| More than 3 people | `agent_delegates_max` (4) | one member, because the site counts too and refuses the fourth |
| Two people for chosen actions | a rule of the provider (5) | nothing. The site cannot check it |
| Somebody leaves | one step at the provider (6) | nothing: a `delegation-ended` of 0014 for each |
| Who did what | one list at the provider (7) | nothing |
| A business as the owner | an ordinary account with one holder (8) | nothing |
| The holder leaves | all that they signed ends (8) | nothing |

## 4. More than three

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_delegates_max` | an integer from 4 to 20: how many delegations that have not ended this site takes on one connection |

```json
{
  "agent_delegates": ["delegation-1"],
  "agent_delegates_max": 12
}
```

- It takes the place of the 3 of 0014, 5.1 and 5.4, check 6. Without it, or with any other value, the number is **3**. It says nothing about mandates (0016).
- **Both sides still count.** The provider uses the site's number at the moment the owner signs, and MAY keep a lower one of its own. A provider that does not know the member stays at 3, and nothing breaks.
- A site that lowers its number ends nothing. It takes no new delegation until there is room.
- The site lists each one with its own control, as in 0014, 8. It does not learn names, so the provider MUST show the owner the first 8 characters of each `s256` next to the person's handle, and the owner can match the two lists.

Why 20: it is above the team this text is for, and low enough for a person to read the list. It is a starting point, not a measurement.

## 5. A second person

On the signing screen of 0014, 5.3 the owner MAY mark actions of a delegation that **need a second person**. The mark is fixed with the signature, and to change it the owner signs another delegation.

1. The delegate prepares the call as in 0014, 6. It waits.
2. The **second person** sees the exact action and arguments, and who prepared them, and agrees with fresh user verification by an approval credential of their own account that is under no recovery delay. That sends nothing.
3. Then the delegate approves it as in 0014, 7. Their signature is made last, so its 15 minutes do not run while somebody is waited for.

- The second person is the owner, or another person with a live delegation on the **same connection** that covers the **same action**, also when it is sensitive. It MUST NOT be the account of the delegate who prepared it.
- The provider checks this again when the delegate approves, and once more after it has written the approval down and before anything is sent. If the second person was taken out meanwhile, their yes does not count and somebody else has to agree. A yes belongs to the delegation that was on when its page opened: signed on a page from before that one ended, it does not count under a later one, also if it arrives after it.
- A yes belongs to the delegation under which it was given, and ends with it. If the owner signs a new one with the same person, that person has to agree again.
- A yes is for one call, with these arguments, and is used once. A no ends that call.
- The delegate cannot remove the mark. Before accepting (0014, 5.2) each person reads that others may see what they prepare, and that they may be asked in the same way.
- This is the one exception to "nothing of another delegate" in 0014, 6. The second person sees the call and the handle, and not the result.
- The owner's record says who agreed and when.

**What it is worth.** It stops one person of the team from acting alone, and catches mistakes. **It is a rule that the provider keeps.** The site gets one signature, as before, and is not told. A provider that is dishonest, together with one delegate, gets around it. The signing screen MUST say that the site does not check it, and a provider MUST NOT offer the record as proof by two signatures. A version that the site checks needs a new signed statement (10).

## 6. Taking a person out of everything

In **one step**, from any signed-in session and with no passkey, the owner ends every delegation between the two people, at every site, and withdraws everything that was asked and not signed yet. The delegate can do the same: leave everything of that owner.

- It takes effect **at once and as a whole** at the provider: one write is enough, and if the process stops just after it, nothing more of that person is sent.
- What was asked or accepted before that moment cannot be signed after it. The owner can ask the same person again, and that starts from the beginning.
- Each site is told with the `delegation-ended` of 0014, 8, repeated until it answers. The event does not say why, and the site does not learn that several ended together.
- Nobody else's delegation ends, nor any connection or mandate.
- It undoes nothing that was done, and takes back no yes (5) for a call that was already approved.
- **It does not reach outside the provider.** A user of that person at the site, a shared password or a session there goes on. The provider SHOULD say so.

## 7. Who did what

The provider MUST give the owner one list of every delegated call at every site: the person, the action, the arguments, when, the result, the second person if there was one, and whether the site's receipt holds. Only the owner sees it. A delegate sees their own calls (0014, 6). It is kept as long as 0014 keeps each delegation: 30 days after its `exp`. The provider SHOULD let the owner save it before.

The site sees that a delegate acted, by `delegate.id`, and has the evidence of 0014, 9. It does not see who that is. The name is the provider's word.

## 8. A business as the owner, and when its holder leaves

- **A business is an ordinary account at the provider**, with its own handle if it wants one. Nothing on the wire says that it is a business: nobody checked that it is one.
- **One named person is its holder**, and signs. The others are delegates, with accounts of their own. An account that several people sign in to breaks 7, since what they do has one name. A provider MUST NOT offer that as a way to have a team.
- **When the holder leaves, what they signed ends.** The provider ends all connections of the account before anybody else gets it, and with them end all delegations and mandates (0014, 8). They are not passed on: the next holder never agreed to them, and the passkey that signed them belongs to the one who left.
- The next holder connects the business's account at each site again and signs a delegation for each person. For the site it is a reconnection with another key. What the business has at the site stays there, because it belongs to the site's account.
- An address is given out once (0013, 6). In the provider's own domains the next holder therefore has another handle. With a domain of the business, its handle can go to the next holder.
- **If the holder left without doing any of this**, whoever is signed in to the business's account at the site ends the connection there. That needs neither the holder nor the provider (v0.1, 6.5).

This answers question 3 of 0014, 13 with the safe side. The price is an interruption: until the next holder signs, nobody of the team can act through their agent. They can still use the site itself.

## 9. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A person does something that was not given to them | **Yes**, by the site | 0014, 7.2, check 13 |
| One person alone does what needs two | **By the provider only** | 5 |
| Two people act together, or one person has two accounts | **No** | The code of 0014, 5.2 helps the owner to know who each one is |
| The owner marks a second person in one delegation, and gives the same person the action without it in another | **No** | Both are signed by the owner. The list of 7 shows both |
| Somebody who was taken out goes on, from an open page or with something half signed | **Yes** | 6 |
| The provider hides the end of somebody from the site | **No** | As in 0014, 10. The person can end it at the site |
| Somebody leaves and has their own way into the site | **No** | Outside this text |
| The holder's account is taken | **Limited** | More delegates do not make it worse: a new one needs the holder's passkey for that site. All of them can be ended without one |

**Privacy.** The people of a team learn of each other only through 5. The site learns how many can approve, and nothing about who they are.

## 10. What is left out

| Left out | Why |
|---|---|
| Two signatures that the site checks | It needs a delegation of a new type and a second assertion in the call. In the 51 cases we looked at, three need two people. One moves money, one is a dinner among friends, and one is two parents who sign a school form. To be done if a site asks for it |
| Roles, groups and templates | A role that changes later changes what was signed. Each person has a signed list |
| An organization as a signer, proof that a business is who it says, powers of representation | They need somebody who vouches for it, and law. An account and its holder are enough here |
| Passing what the holder signed to the next one | 8 |
| People at different providers | As in 0014, 13 |
| A manager who adds people | Delegating further stays forbidden (0014, 6) |
| Asking upwards, so that the owner approves in place of the delegate | With 5 the owner can be the second person, and the delegate still approves |
| Limits by amount, hour or shift | The site's rules (0010) hold for everybody on the connection |
| Payments | Never delegated (0014, 6) |
| More than 20 people | Such a business should have users of its own at the site |

## 11. Compatibility, and new names

Nothing changes in v0.1, 0.2, 0014 or 0016 for who does not adopt this. The one new name is `agent_delegates_max`. Its [schema](../drafts/v0.3/schemas/team-client-members.schema.json) checks the shape and no more: this text prevails.

## 12. Test vectors

[`team-cases.json`](../drafts/v0.3/vectors/team-cases.json) has the cases marked **V**, with real signatures and no private key ([how to read it](../drafts/v0.3/README.md)). The others are tested in [`examples/teams`](../examples/teams/README.md), with one real kit against the other, and in the provider kit.

| # | | Case | Expected |
|---|---|---|---|
| 1 | V | `agent_delegates_max` absent, 4, 12, 20; and 3, 21, 0, 4.5, `"12"`, `null`, a list | 3, 4, 12, 20; and 3 for each of the others |
| 2 | V | `delegation-created` with 3 others at a site without the member; with 3 and with 11 at one that says 12; with 12 there; the same again with 12 | `400`; `202`, `202`; `400`; `202` |
| 3 | V | Two people on one connection: each does what was signed for them; the second one does what only the first one may | it runs, it runs; `not_covered` |
| 4 | | An action with the mark: approved without a second person; the delegate as their own; somebody who may not do it; the owner; another delegate who may | refused, refused, refused; it can be approved |
| 5 | | The second person is taken out before the delegate signs | refused, and another one can agree |
| 6 | | A person with two delegations and an acceptance half way is taken out, also with the site out of reach | all over at once; the site hears of each; the others go on |
| 7 | | The process stops just after the first write of 6 | nothing of that person can be used |
| 8 | | A delegate asks for the list of who did what, or takes out another one | nothing is shown, and nothing ends |
| 9 | | The holder leaves, and another person connects the account | all delegations end; new ones work; the site's data stays |

## 13. Open questions

1. Is a second person that only the provider checks worth having, or does it promise too much?
2. Is 20 right? Is 3 still right as the number for who says nothing?
3. Should the next holder get a list of who had which permission, to sign anew faster? It would show what the one before did.

## 14. How this relates to 0018 and 0017

[0018](0018-organizations.md) is also about a business and its people. The two answer different questions, share nothing on the wire, and can be used together.

| | This text | [0018](0018-organizations.md) |
|---|---|---|
| Who is on each side | Several people of one account, and a site | Two organizations, each with its own operator |
| What they do | Approve actions that the site offers | Share documents under one matter |
| Who the business is | An ordinary account with one holder. Nobody checks that it is a business | A domain, whose operator signs with its key |
| What a person may do | The actions that the holder signed for them. No roles | What their role allows on that matter |
| What the other side learns | That a delegate acted, by `delegate.id`. No name and no role | The role, on the word of the operator. No name |
| Who enforces it | The site, for the actions. The provider, for the second person (5) | Each operator, for its own people |

- **"Team" means two things.** Here it is the set of delegations of one account. In 0018 it is the list of people on a matter, which never leaves the operator.
- **Neither gives authority in the other.** A delegation does not let anybody approve or read in a matter, and being on a matter lets nobody act at a site.
- **Somebody who leaves a business that uses both is taken out twice**: with the step of 6 at the provider, and at the operator of 0018. The step of 6 does not reach a matter.
- An organization as the signer of a delegation stays left out (10). 0018 gives an organization a key, but does not say who may sign delegations with it.

**With [0017](0017-changing-provider.md)**: if the holder moves to another provider, the delegations end with the old connection (0017, 8). The holder signs them again there, and each person of the team needs an account at the new provider too, because 0014 works inside one provider.
