#!/usr/bin/env node
// Runs the vectors of a case (proposal 0010, section 8.2, a draft for v0.2) against your own reader, in any language:
//   node conformance/case-vectors.mjs [--vectors file.json] -- python3 my-reader.py
// Your program starts once for each case. It gets the case as JSON on standard input: { arbiter, now, rules_file,
// rules_valid_until, site: { client_id, keys, retired_keys }, provider: { issuer, keys, retired_keys }, files }. It writes its
// answer as JSON on standard output, with the members of `expected`, which are in drafts/v0.2/vectors/README.md. It is not
// given what is expected. Exit code: 0 if all agree, 1 if one does not, 2 if nothing could be run.
import { readFileSync } from "node:fs";
import { runProgram, stop } from "./lib/run-program.mjs";

const args = process.argv.slice(2), cut = args.indexOf("--"), command = cut < 0 ? [] : args.slice(cut + 1), own = cut < 0 ? args : args.slice(0, cut);
if (!command.length || (own.length && (own.length !== 2 || own[0] !== "--vectors"))) stop("usage: case-vectors.mjs [--vectors file.json] -- <your program> [its arguments]");
let v; try { v = JSON.parse(readFileSync(own[1] ?? new URL("../drafts/v0.2/vectors/case-cases.json", import.meta.url), "utf8")); } catch (e) { stop(`the vectors cannot be read: ${e.message}`); }

process.exitCode = runProgram(command, v.cases.map(({ id, name, files, expected, rules_file = v.rules_file, rules_valid_until = null }) =>
  ({ id, name, expected, input: { arbiter: v.arbiter, now: v.now, rules_file, rules_valid_until, site: v.site, provider: v.provider, files } })));
