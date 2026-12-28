#!/usr/bin/env node
// The next version of the rules file of your site (proposal 0010, a draft). It writes rules-<n>.json and never changes one.
//   node bin/rules.mjs https://shop.example draft.json <folder>
// draft.json has rules, exit_tools and exit_url, and arbiter, signers or valid_from if you use them. The folder holds every
// version so far. Give the text of each file to the option field.rules, without changing a byte.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rulesFile } from "../src/field.mjs";

const [origin, draft, folder] = process.argv.slice(2);
try {
  if (!folder) throw new Error("usage: rules.mjs <origin> <draft.json> <folder>");
  const earlier = (existsSync(folder) ? readdirSync(folder) : []).filter(f => /^rules-\d+\.json$/.test(f)).map(f => readFileSync(join(folder, f), "utf8"));
  const text = rulesFile({ origin, draft: JSON.parse(readFileSync(draft, "utf8")), earlier }), { rules_version: n, valid_from: from } = JSON.parse(text), file = join(folder, `rules-${n}.json`);
  mkdirSync(folder, { recursive: true }); writeFileSync(file, text, { flag: "wx" });
  console.log(`${file}  counts from ${from}`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
