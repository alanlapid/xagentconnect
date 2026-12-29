# A small team with one account

A shop, a clinic desk or a family business has one account at a site, and several people who look after it. This plays [proposal 0017](../../proposals/0017-teams.md), a draft on top of [0014](../../proposals/0014-delegated-approvers.md), with both real kits over HTTP on this machine. Nothing leaves it, and nothing is imitated between the two.

```
node examples/teams/run.mjs
```

It says six sentences, and checks each one before it says it: four people with permissions of their own; two of them with different permissions over the same thing, which the site enforces by itself; a cancellation that needs two people; who did what; one person taken out of everything in one step; and the holder of the account who leaves.

The site and the provider are those of [examples/mandates](../mandates/README.md). What is turned on here is `delegates: { review, team: true }` in the provider kit and `maxDelegates: 12` in the website kit. `test/flow.test.mjs` runs the story and what can go wrong. It is part of `npm test`.
