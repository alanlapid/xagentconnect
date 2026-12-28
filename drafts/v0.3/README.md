# Drafts for version 0.3

What goes with proposals that need a connection of 0.3. Drafts: the text of each proposal prevails, and nothing here has a frozen address. Version 0.2 and its files are in [drafts/v0.2](../v0.2/README.md).

| Proposal | Schemas | Vectors |
|---|---|---|
| [0016](../../proposals/0016-mandates.md), mandates | `schemas/`, all of them | `vectors/mandate-cases.json` |

## The vectors of 0016

Plain inputs and expected results. The keys were made for this file, and no private key is in it. `given` holds for every case. `of` is the number of the case in section 14 of the proposal. Times are in seconds.

| `kind` | The question | `expected` |
|---|---|---|
| `mandate` | may this text be a mandate (6 and 6.1)? `statement` is the exact text. The form alone: no signature, clock or connection | `accepted` |
| `call` | what does the site answer (8.2)? The call token has passed v0.1, 8.3, except for what the case is about | `answer`, `takes_unit` |

In a `call`:

- `call` has the `typ` and the `approval_id` of the token, and the `params` of the body without the members of MCP. `connection_version` is that of the connection.
- `state` is what the site has kept: whether the mandate `ended`, the `iat` of each of its `units`, the `last_seq` that took one, and the `record` of this `approval_id`, or `null`. A record of a use has its `use_sha256`.
- `served_tools`, where it is there, takes the place of the `tools` of `given`.
- `answer` is `runs`, `stored` (the stored answer), `401`, `403`, `approval_conflict`, or a value of `mandate-refused`. The site has no rules of its own in these cases.
