#!/usr/bin/env node
// Checks the record of one action. The site's keys are fetched from the site, never taken from the file. The file says
// which site that is, and this computer makes a request to it: --site says which one you expect.
// (In the npm package: npx xac-claim action-record.json)
//   node provider-kit/bin/claim.mjs action-record.json [--site shop.example] [--keys site-jwks.json] [--tsa-roots roots.pem]
// --tsa-roots: the root certificates of the time-stamp authorities you trust. Without it no time in the file counts.
// Ends with 1 if something in the file does not hold, or the site ran something else than was signed, and 2 if the file
// cannot be read. 0 does not mean verified: read what it says.
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { plain, readClaim } from "../src/claim.mjs";
import { safeFetch } from "../src/safe-fetch.mjs";
import { allowedClientId, metadataProblem, ownAddress } from "../src/sites.mjs";

const [file, ...rest] = process.argv.slice(2), options = {};
for (let i = 0; i < rest.length; i += 2) if (["--keys", "--site", "--tsa-roots"].includes(rest[i]) && rest[i + 1]) options[rest[i].slice(2)] = rest[i + 1]; else options.wrong = true;
if (!file || options.wrong) { console.error("usage: claim.mjs <record.json> [--site <host>] [--keys <jwks.json>] [--tsa-roots <roots.pem>]"); process.exit(2); }

async function published(site) {
  if (!allowedClientId(site)) throw new Error("the file names an address that cannot be a site's client_id");
  const r = await safeFetch(site, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } }), problem = metadataProblem(site, r);
  if (problem) throw new Error(`the site's description is not usable: ${problem}`);
  // Keys that no longer sign have a document of their own. Without it, only what they signed cannot be confirmed.
  let retired = []; const at = ownAddress(new URL(site), r.json.agent_retired_keys_url);
  if (at) try { const d = await safeFetch(at, { timeout: 5000, limit: 64 * 1024 }); if (d.status === 200 && d.json?.client_id === site && Array.isArray(d.json.retired_keys)) retired = d.json.retired_keys.slice(0, 50); } catch { /* the same as none */ }
  if (r.json.jwks_uri === undefined) return { keys: r.json.jwks?.keys ?? [], retired };
  const k = await safeFetch(r.json.jwks_uri, { timeout: 5000, limit: 64 * 1024 });
  if (k.status !== 200 || !Array.isArray(k.json?.keys)) throw new Error("the site's keys could not be read");
  return { keys: k.json.keys, retired };
}

try {
  const record = JSON.parse(readFileSync(file, "utf8")), host = new URL(record.site).host; // of a name in another alphabet, the xn-- form
  if (options.site && options.site !== host) throw new Error(`the file is about ${host}, not ${options.site}`);
  let siteKeys = null, retiredKeys = [], source;
  if (options.keys) { siteKeys = JSON.parse(readFileSync(options.keys, "utf8")).keys; source = `Site keys: from ${plain(options.keys)}. You have to know where that file came from.`; }
  else try { ({ keys: siteKeys, retired: retiredKeys } = await published(record.site)); source = "Site keys: fetched from the site just now."; }
  catch (e) { source = `Site keys: could not be fetched (${plain(e.message, 200)}).`; }
  const tsaRoots = options["tsa-roots"] ? readFileSync(options["tsa-roots"], "utf8").match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [] : [];
  if (options["tsa-roots"] && !tsaRoots.length) throw new Error("--tsa-roots: there is no certificate in PEM form in that file");
  tsaRoots.forEach((pem, i) => { try { new X509Certificate(pem); } catch { throw new Error(`--tsa-roots: certificate ${i + 1} cannot be read`); } });
  const result = readClaim(record, { siteKeys, retiredKeys, tsaRoots });
  console.log([`Site host: ${plain(host, 260)}. Check that this is the site you mean: the file chose it.`, source, ...result.lines].join("\n"));
  process.exitCode = result.approval === "broken" || result.execution === "broken" || result.match === false || result.timestamp === "broken" ? 1 : 0;
} catch (e) { console.error(plain(e.message, 300)); process.exit(2); }
