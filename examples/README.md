# Examples

To build a provider, start from [../provider-kit/](../provider-kit/). What is here is for reading and testing.

- `demo/`: a runnable demonstration of the whole flow in a browser (`npm run demo`). See [demo/README.md](demo/README.md). Not production-safe.
- `web-bot-auth/`: the demo with a second layer, Web Bot Auth, so the shop knows which software is calling as well as which person and what permission. See [web-bot-auth/README.md](web-bot-auth/README.md). Not production-safe.
- `multi-agent/`: an orchestrator with three agents beside the starter kit, over its local API. The person approves, the work waits parked, and one agent writes to another person's. See [multi-agent/README.md](multi-agent/README.md).
- `fair-field/`: a restaurant with a rule, a hold, the ways out and an appeal, with signed messages (proposals 0010 and 0011, modules of v0.2). See [fair-field/README.md](fair-field/README.md). Not production-safe.
- `mandates/`: a car that reserves its charger within limits that its owner signed once, and a family that shares one account, between the starter kit and the website kit (proposals 0016 and 0014, drafts for version 0.3). See [mandates/README.md](mandates/README.md). Not production-safe.
- `lab-charger/`: the site of `mandates/` made to run on the internet as a public test site, with a store on Vercel Blob. Nothing real is behind it. See [lab-charger/README.md](lab-charger/README.md). Not production-safe.
- `organizations/`: a law firm and its client, each on its own operator, share a document that a person with the right role approved (proposal 0018, a draft). See [organizations/README.md](organizations/README.md). Not production-safe.

- `teams/`: a shop with one account and five people, each with permissions of their own, on top of `mandates/` (proposal 0019, a draft). See [teams/README.md](teams/README.md). Not production-safe.
- `wire/`: one example of each wire format, matching `../schemas/` (see [SCHEMAS.md](../SCHEMAS.md)). Keys, tokens and signatures in them are placeholders.
- `provider.mjs`, `site.mjs`: **test fixtures for the checker. They do not conform to the specification and are not safe to deploy.** The provider has no consent screen or approval, and its OAuth endpoints refuse everything: it cannot hold a connection, so a run against it covers only what a provider publishes. The site has no OAuth client, key fetching or pinning, persistent replay record or authorization of its own.

```sh
node examples/provider.mjs
# in another terminal
node conformance/xac-check.mjs provider alan@provider.test --map https://provider.test=http://127.0.0.1:4001
```

`BREAK=acao node examples/provider.mjs` adds a deliberate fault, so you can see a failure.
