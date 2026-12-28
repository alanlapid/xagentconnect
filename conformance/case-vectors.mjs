#!/usr/bin/env node
// Runs the vectors of a case (proposal 0010, section 8.2, a draft for v0.2) against your own reader, in any language:
//   node conformance/case-vectors.mjs [--vectors file.json] -- python3 my-reader.py
// Your program starts once for each case. It gets the case as JSON on standard input: { arbiter, now, rules_file,
// rules_valid_until, site: { client_id, keys, retired_keys }, provider: { issuer, keys, retired_keys }, files }. It writes its
// answer as JSON on standard output, with the members of `expected`, which are in drafts/v0.2/vectors/README.md. It is not
// given what is expected. Exit code: 0 if all agree, 1 if one does not, 2 if nothing could be run.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { printable } from "./lib/context.mjs";

const args = process.argv.slice(2), cut = args.indexOf("--"), command = cut < 0 ? [] : args.slice(cut + 1), own = cut < 0 ? args : args.slice(0, cut), stop = why => { console.error(why); process.exit(2); };
if (!command.length || (own.length && (own.length !== 2 || own[0] !== "--vectors"))) stop("usage: case-vectors.mjs [--vectors file.json] -- <your program> [its arguments]");
let v; try { v = JSON.parse(readFileSync(own[1] ?? new URL("../drafts/v0.2/vectors/case-cases.json", import.meta.url), "utf8")); } catch (e) { stop(`the vectors cannot be read: ${e.message}`); }

let failed = 0;
for (const { id, name, files, expected, rules_file = v.rules_file, rules_valid_until = null } of v.cases) {
  const run = spawnSync(command[0], command.slice(1), { input: JSON.stringify({ arbiter: v.arbiter, now: v.now, rules_file, rules_valid_until, site: v.site, provider: v.provider, files }), encoding: "utf8", timeout: 30_000, maxBuffer: 1024 * 1024 });
  if (run.error?.code === "ENOENT") stop(`there is no program ${command[0]}`);
  let said, why; try { said = JSON.parse(run.stdout); } catch { why = `it did not answer with JSON${run.stderr ? `: ${run.stderr.trim().split("\n").at(-1)}` : ""}`; }
  if (said) { const other = Object.keys(expected).filter(k => !isDeepStrictEqual(said[k], expected[k])); if (other.length) why = other.map(k => `${k} is ${JSON.stringify(said[k])}, expected ${JSON.stringify(expected[k])}`).join("; "); }
  if (why) failed++; console.log(`${why ? "FAIL" : "PASS"} ${id} ${printable(name)}${why ? `\n     ${printable(why)}` : ""}`);
}
console.log(`\n${v.cases.length - failed} of ${v.cases.length} cases agree.`); process.exitCode = failed ? 1 : 0;
