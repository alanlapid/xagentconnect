// node run.mjs            every scenario, and the table in results.json
import { writeFileSync } from "node:fs";
import { explore, PROPERTIES } from "./model.mjs";
const ALL = Object.keys(PROPERTIES), not = (...x) => ALL.filter(p => !x.includes(p)), one = p => [p];
/** With a thief, a live copy can overtake the original, so the last property (what the owner is told) is not asked there.
 *  [name, configuration, properties, whether they should hold] */
export const SCENARIOS = [
  ["Rules as written, one approval, up to three requests", { proposals: 1, sends: 3 }, ALL, true],
  ["Rules as written, two approvals", { sends: 1 }, ALL, true],
  ["A thief holds a copy of every token, one approval", { proposals: 1, sends: 3, thief: true }, not("truthfulOutcome"), true],
  ["A thief holds a copy of every token, two approvals", { sends: 1, thief: true }, not("truthfulOutcome"), true],
  ["A hostile second site forwards its tokens", { sends: 1, otherSite: true }, ALL, true],
  ["Without: a refused repeat reported as unknown", { proposals: 1, honestUnknown: false }, one("truthfulOutcome"), false],
  ["Provider key stolen, or provider dishonest", { forger: true, proposals: 1 }, one("onlyApproved"), false],
  ["Provider key stolen: after revocation at the provider", { forger: true, proposals: 1 }, one("nothingLongAfterRevocation"), false],
  ["Provider key stolen: after disconnecting at the site", { forger: true, proposals: 1 }, one("nothingAfterSiteDisconnect"), true],
  ["Provider key stolen, with proposal 0001", { forger: true, proof: true, proposals: 1 }, ["onlyApproved", "atMostOnce"], true],
  ["Without: record of the approval", { proposals: 1, record: false }, one("atMostOnce"), false],
  ["Without: record created in one atomic step", { proposals: 1, atomic: false }, one("atMostOnce"), false],
  ["Without: record kept longer than retries last", { proposals: 1, D: 0 }, one("atMostOnce"), false],
  ["Without: the same approval_id on every retry", { proposals: 1, sameApproval: false }, one("atMostOnce"), false],
  ["Without: an unfinished record stays unfinished", { proposals: 1, keepStuck: false }, one("atMostOnce"), false],
  ["Without: hash of the body", { sends: 1, thief: true, body: false }, one("onlyApproved"), false],
  ["Without: audience", { sends: 1, otherSite: true, audience: false }, one("onlyApproved"), false],
  ["Without: tool list read again before sending", { proposals: 1, recheckTool: false }, one("toolUnchanged"), false],
  ["Without: end of sending on revocation", { proposals: 1, stopOnRevoke: false }, one("noSendAfterRevocation"), false],
  ["Without: expiry of the token", { proposals: 1, thief: true, expiry: false }, one("nothingLongAfterRevocation"), false],
  ["Without: single use of jti (the record still protects)", { proposals: 1, thief: true, jti: false }, ["onlyApproved", "atMostOnce"], true],
];
if (process.argv[1] === new URL(import.meta.url).pathname) {
  let wrong = 0; const rows = [];
  for (const [name, config, wanted, expected] of SCENARIOS) {
    const t = performance.now(), r = explore(config, wanted), ok = r.holds === expected; wrong += !ok;
    rows.push({ name, config, properties: wanted, expected: expected ? "holds" : "fails", ...r });
    console.log(`${ok ? "as expected" : "UNEXPECTED "}  ${r.holds ? "holds" : "fails"}  ${String(r.states).padStart(8)} states  ${((performance.now() - t) / 1000).toFixed(1)} s  ${name}`);
    if (!r.holds) console.log(r.trace.map((x, i) => `      ${i + 1}. ${x}`).join("\n"));
  }
  writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(rows, null, 1) + "\n");
  process.exitCode = wrong ? 1 : 0;
}
