# Domain lookup

What public sources say about one domain, each with its address, the time and the terms of reuse.

```sh
node lookup/cli.mjs shop.example          # add --json for tools
```

| Source | Where it is read |
|---|---|
| xAgentConnect provider directory | its public index |
| xAgentConnect provider and site files, poppy.json, A2A agent card, Web Bot Auth keys | the domain's own `/.well-known/` |
| [MCP Registry](https://modelcontextprotocol.io/registry/terms-of-service) (CC0) | its public API, domain namespace only |

- No score and no verdict, and no list is copied. The command line asks again on every run; the web service keeps an answer for ten minutes.
- `found`, `none` (the source has nothing) or `unknown` (it could not be asked). A failure never reads as absence.
- A domain file is what the domain says about itself. It is shown, not verified.
- Only public https addresses, no redirects, limits of size and time (specification, section 10.1).
- Another source is added only if its terms allow it, or with its owner's permission.

On the web at `/lookup`, answered by `lib/service.mjs`: 20 lookups an hour for a caller, 30 for one site asked about, 600 in all, and an answer kept ten minutes. These counters live in the memory of one instance, so they are a first line and not a guarantee.
