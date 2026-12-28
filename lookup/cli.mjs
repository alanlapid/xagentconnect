#!/usr/bin/env node
// What public sources say about a domain: node lookup/cli.mjs <domain> [--json]
import { lookup } from "./lib/lookup.mjs";

const args = process.argv.slice(2), input = args.find((a) => !a.startsWith("--"));
if (!input) { console.error("usage: node lookup/cli.mjs <domain> [--json]"); process.exit(2); }
let result;
try { result = await lookup(input); } catch (e) { console.error(e.message); process.exit(2); }
if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`${result.domain}, checked ${result.checked_at}\n`);
  for (const s of result.sources) {
    console.log(`${s.status.toUpperCase().padEnd(8)}${s.name}`);
    if (s.facts) console.log(`        ${JSON.stringify(s.facts)}`);
    if (s.why) console.log(`        ${s.why}`);
    console.log(`        ${s.url}\n        ${s.terms}`);
  }
  console.log("\nNo score and no verdict. NONE is not a bad sign; UNKNOWN is not NONE.");
}
