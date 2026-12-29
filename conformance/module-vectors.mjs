#!/usr/bin/env node
// Runs the vectors of the modules of the draft of version 0.2 against your own code, in any language:
//   node conformance/module-vectors.mjs --module 0009 [--kind ring] [--vectors file.json] -- python3 my-reader.py
// Modules: 0002, 0003, 0007, 0009 and 0013, and 0015 of the draft for 0.3. Each case has a kind, and a side needs only the kinds that it does: a site
// that takes rings runs `--module 0009 --kind ring`. Your program starts once for each case. It gets { module, kind, given,
// input } as JSON on standard input and writes the members of `expected` as JSON on standard output. What each kind means
// is in drafts/v0.2/vectors/README.md, and for 0015 in drafts/v0.3/vectors/README.md. It is not told what is expected.
// Exit code: 0 if all agree, 1 if one does not, 2 if nothing could be run. It is not a certification: a module has cases
// that no vector can hold, listed in drafts/v0.2/COVERAGE.md.
import { readVectors, runProgram, stop } from "./lib/run-program.mjs";

const FILES = { "0002": "standing", "0003": "revocation", "0007": "playbook", "0009": "bell", "0013": "version", "0015": "people" }, FOLDER = { "0015": "v0.3" };
const args = process.argv.slice(2), cut = args.indexOf("--"), command = cut < 0 ? [] : args.slice(cut + 1), own = cut < 0 ? args : args.slice(0, cut), options = {};
const usage = `usage: module-vectors.mjs --module <${Object.keys(FILES).join(" | ")}> [--kind name] [--vectors file.json] -- <your program> [its arguments]`;
for (let i = 0; i < own.length; i += 2) { if (!["--module", "--kind", "--vectors"].includes(own[i]) || own[i + 1] === undefined) stop(usage); options[own[i].slice(2)] = own[i + 1]; }
if (!command.length || !Object.hasOwn(FILES, options.module ?? "")) stop(usage);

const v = readVectors(options.vectors ?? new URL(`../drafts/${FOLDER[options.module] ?? "v0.2"}/vectors/${FILES[options.module]}-cases.json`, import.meta.url));
if (v.module !== options.module) stop(`these are not the vectors of ${options.module}`);
const kinds = [...new Set(v.cases.map(c => c.kind))]; if (options.kind !== undefined && !kinds.includes(options.kind)) stop(`the kinds of ${options.module} are ${kinds.join(", ")}`);
process.exitCode = runProgram(command, v.cases.filter(c => options.kind === undefined || c.kind === options.kind)
  .map(({ id, kind, name, input, expected }) => ({ id, name: `${kind}: ${name}`, expected, input: { module: v.module, kind, given: v.given, input } })));
