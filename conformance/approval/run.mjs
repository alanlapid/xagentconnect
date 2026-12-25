#!/usr/bin/env node
// Runs the approval battery against a provider on this machine. Node 20 or later, no dependencies. See README.md.
import { realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CASES, runBattery } from "./battery.mjs";

const USAGE = `xAgentConnect v0.1 approval battery, for a provider on this machine

  run.mjs --adapter <file.mjs> [--listen PORT] [--json] [--report <file>]

--adapter   a module of yours that starts your provider and plays its owner. README.md describes it.
            It is code, and it runs with your rights: use only one that you trust.
--listen    a fixed port for the test site. Without it, any free one.
--json      prints the report as JSON, and nothing else, on standard output.
--report    also writes the JSON report to a file.

Exit status: 0 pass, 1 at least one FAIL, 2 bad usage, 3 incomplete.`;

export async function main(argv) {
  let adapter, listen = 0, asJson = false, file, start;
  try {
    for (let i = 0; i < argv.length; i++) {
      const name = argv[i], value = () => { if (argv[i + 1] === undefined) throw new Error(`${name} needs a value`); return argv[++i]; };
      if (name === "--help" || name === "-h") { console.log(USAGE); return 0; }
      if (name === "--adapter") adapter = value();
      else if (name === "--listen") { listen = Number(value()); if (!Number.isInteger(listen) || listen < 1 || listen > 65535) throw new Error("--listen needs a port"); }
      else if (name === "--json") asJson = true;
      else if (name === "--report") file = value();
      else throw new Error(`unknown option ${name}`);
    }
    if (!adapter) { console.error(USAGE); return 2; }
    ({ start } = await import(pathToFileURL(resolve(adapter)))); if (typeof start !== "function") throw new Error("the adapter must export a function named start");
  } catch (e) { console.error(e.message); return 2; }
  let part; const r = await runBattery(start, { listen, onResult: x => { if (asJson) return; if (x.case !== part) console.log(`${part ? "\n" : ""}${CASES[part = x.case]}`); console.log(`  ${x.status.padEnd(5)} ${x.section.padEnd(4)} ${x.name}${x.detail ? `\n             ${x.detail}` : ""}`); } });
  if (file) writeFileSync(file, JSON.stringify(r, null, 2) + "\n");
  if (asJson) console.log(JSON.stringify(r, null, 2));
  else {
    const c = r.counts; console.log(`\n${c.pass} passed, ${c.fail} failed, ${c.warn} warnings, ${c.skip} skipped, ${c.error} did not finish\n\nResult: ${r.verdict.toUpperCase()} (local). ${r.statement}\n\nNOT CHECKED:`);
    for (const n of r.notChecked) console.log(`  - ${n}`);
  }
  return { pass: 0, fail: 1, incomplete: 3 }[r.verdict];
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
