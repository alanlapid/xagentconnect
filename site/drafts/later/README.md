# Drafts for a version after 0.2

Schemas and vectors of proposals that are not in the closed list of 0.2. They are first drafts, open for comments: they can change, they have no frozen address, and nothing of [v0.1](https://xagentconnect.com/developers/specification.md) or of [0.2](../v0.2/README.md) depends on them. The text of each proposal prevails.

| Proposal | What it adds | Turned on in the starter kits with |
|---|---|---|
| [0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md) | A person takes the list of their connections to another provider and connects each site again. A site that takes the statement of the provider before knows that the new agent takes the place of the old one | `experimental.providerChange`, in both kits |

## Files

| File | What it is |
|---|---|
| `schemas/connection-list.schema.json` | The file that the person carries (0017, section 5.1) |
| `schemas/provider-change-statement.schema.json` | The statement, decoded (0017, section 5.2) |
| `vectors/provider-change-cases.json` | 25 statements and what a site does with each (0017, section 7) |

## The vectors

`given` holds for every case; a case that has a `given` of its own replaces those members. `now` and `connected_at` are in seconds. `account_connection` is the connection that the signed-in account has, with the keys pinned for it. `used` lists the pairs of `iss` and `jti` that the site took before.

Each case has one statement as `input`. `expected.taken` says whether the new connection takes the place of the old one. When it does not, `why` is the first step of section 7 that fails, in the order of the text: `form`, `type`, `audience`, `same_provider`, `address`, `time`, `expired`, `connection`, `signature`, `used`. The words are for tests: a site tells nobody which step failed.

The keys were made for this file, and no private key is in it. `site-kit/test/change-vectors.test.mjs` runs the cases twice: with the code of the website kit, and with a reader of forty lines written from the text. To run them against yours: `node conformance/module-vectors.mjs --module 0017 -- <your program>`. The [checker](https://github.com/alanlapid/xagentconnect/blob/main/conformance/README.md#the-drafts-of-03) tries a running provider with `--provider-change`.

## In the starter kits (0017)

Both kits have it off. Each kit's guide says what it adds.

**Website kit:** `createSiteKit({ ..., experimental: { providerChange: true } })`.

- The client metadata says `agent_provider_change: ["change-1"]`.
- A statement that holds: `connection(account)` and `onConnected` have `changedFrom`, the issuer of the provider before, and the person is not told that "another agent has this address".
- A statement that does not hold changes nothing. The connection is made as a new one, and `onError` gets one word under `change`.
- No link fills the address box in: the person types the address, and the door of 0012 passes no query on, as without this module.
- With `experimental.field` too, a statement that holds carries what the site held and counted against the old connection to the new one, as section 8 asks: the same cases with the same end, and nothing longer. The new provider gets the notice of each hold in force, signed for its own connection. Calls of the old connection count for the limit of a rule and never start a new hold. The old connection keeps all of it, so no statement takes a hold away from anybody.
- **Without a statement nothing follows:** a person who connects another agent with no statement, or whose new provider does not hand it on, starts with nothing held (0017, open question 1).
- **Not built:** the provider kit does not know a hold that came along. One that counts calls (`rate`, `repeat`) it shows as against the site's rules, because it did not send those calls, and the site refuses the action all the same (0010, section 5 and open question 5). Taking such a hold to an arbiter from the new provider has not been tried.

**Provider kit:** `createProvider({ ..., experimental: { providerChange: true } })`. The metadata says `agent_provider_change_supported: ["change-1"]`. Two pages, which your own pages link to:

| Page | Who uses it | What it does |
|---|---|---|
| `/connections/leave` | a person who leaves you | With the passkey, the file of section 5. Nothing ends. `onEvent` gets `connection_list_made`: tell the person on every channel you have |
| `/connections/arrive` | a person who comes to you | They paste the file. Each site gets one button, which opens the site's own page to connect again. The link carries nothing about the person: they type their address there |

`provider.change.take(ownerId, text)`, `waiting(ownerId)` and `forget(ownerId)` do the second page from your own screens. No call makes the file: that takes the passkey.
