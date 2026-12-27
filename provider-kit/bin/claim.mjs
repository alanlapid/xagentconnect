#!/usr/bin/env node
// (In the npm package: npx xac-claim action-record.json)
// Checks the record of one action. The site's keys are fetched from the site, never taken from the file. The file says
// which site that is, and this computer makes a request to it: --site says which one you expect.
// (In the npm package: npx xac-claim action-record.json)
//   node provider-kit/bin/claim.mjs action-record.json [--site shop.example] [--keys site-jwks.json]
// Ends with 1 if something in the file does not hold, or the site ran something else than was signed, and 2 if the file
// cannot be read. 0 does not mean verified: read what it says.
import { readFileSync } from "node:fs";
import { plain, readClaim } from "../src/claim.mjs";
import { safeFetch } from "../src/safe-fetch.mjs";
import { allowedClientId, metadataProblem } from "../src/sites.mjs";

const [file, ...rest] = process.argv.slice(2), options = {};
for (let i = 0; i < rest.length; i += 2) if (["--keys", "--site"].includes(rest[i]) && rest[i + 1]) options[rest[i].slice(2)] = rest[i + 1]; else options.wrong = true;
if (!file || options.wrong) { console.error("usage: claim.mjs <record.json> [--site <host>] [--keys <jwks.json>]"); process.exit(2); }

async function published(site) {
  if (!allowedClientId(site)) throw new Error("the file names an address that cannot be a site's client_id");
  const r = await safeFetch(site, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } }), problem = metadataProblem(site, r);
  if (problem) throw new Error(`the site's description is not usable: ${problem}`);
  if (r.json.jwks_uri === undefined) return r.json.jwks?.keys ?? [];
  const k = await safeFetch(r.json.jwks_uri, { timeout: 5000, limit: 64 * 1024 });
  if (k.status !== 200 || !Array.isArray(k.json?.keys)) throw new Error("the site's keys could not be read");
  return k.json.keys;
}

try {
  const record = JSON.parse(readFileSync(file, "utf8")), host = new URL(record.site).host; // of a name in another alphabet, the xn-- form
  if (options.site && options.site !== host) throw new Error(`the file is about ${host}, not ${options.site}`);
  let siteKeys = null, source;
  if (options.keys) { siteKeys = JSON.parse(readFileSync(options.keys, "utf8")).keys; source = `Site keys: from ${plain(options.keys)}. You have to know where that file came from.`; }
  else try { siteKeys = await published(record.site); source = "Site keys: fetched from the site just now."; }
  catch (e) { source = `Site keys: could not be fetched (${plain(e.message, 200)}).`; }
  const result = readClaim(record, { siteKeys });
  console.log([`Site host: ${plain(host, 260)}. Check that this is the site you mean: the file chose it.`, source, ...result.lines].join("\n"));
  process.exitCode = result.approval === "broken" || result.execution === "broken" || result.match === false ? 1 : 0;
} catch (e) { console.error(plain(e.message, 300)); process.exit(2); }
