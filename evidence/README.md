# Evidence

What was run to test the rules, and what came out. All of it was written inside the project, so it is not an independent review. Last run: 24 December 2026.

| Folder | The question | Run it |
|---|---|---|
| [model/](model/model.mjs) | Do the rules for an approved call hold in every order of events, within small bounds? The head of the file states the bounds and what is left out | `node evidence/model/run.mjs` |
| [stress/](stress/stress.mjs) | Do the starter kit's provider and the demonstration's site keep them over a network that fails? | `node evidence/stress/stress.mjs 2000 1` |
| [approval/](approval/results.json) | Does the starter kit's provider hold when an approval is swapped, late, refused or repeated? Every check passes since three findings were corrected: see [the findings](../conformance/approval/README.md#what-it-found-in-the-starter-kit). Run on 25 December 2026 | `npm run approvals` |
| [injection/](injection/README.md) | If a hostile message takes over the classifier of a provider completely, what crosses to the side that can act? And how does its real model label a small set of hostile and ordinary messages? | Method and results |

No dependencies. Node 20 or later. Each folder keeps the results of its last run in `results.json`; the run with the real model is in `injection/real-model.json`.
