// Runs verify.mjs against the vectors in vectors/ and prints one line for each. No network.
//   node examples/vrp-demo/vectors.mjs
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { createHash, createPrivateKey, sign } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { verifySignature, isFresh, checkHostOwned, checkNodeUrl, checkRedirects, checkBinding, checkRules, evaluate } from "./verify.mjs";

const read = p => JSON.parse(readFileSync(new URL(`vectors/${p}`, import.meta.url), "utf8"));
const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");

/** The vectors' own throwaway key, derived from the public label their README gives. It only signs test offers. */
function resign(envelope, overrides) {
  const seed = createHash("sha256").update("VRP v0.1 conformance test vector key - DO NOT USE").digest();
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const offer = { ...envelope.offer, ...overrides }, input = `${envelope.signature.jws.split(".")[0]}.${b64(offer)}`;
  return { ...envelope, offer, signature: { ...envelope.signature, jws: `${input}.${sign(null, Buffer.from(input), key).toString("base64url")}` } };
}

export function runVectors() {
  const results = [], add = (group, name, got, want) => results.push({ group, name, got, want, pass: isDeepStrictEqual(got, want) });

  for (const file of readdirSync(new URL("vectors/offer/", import.meta.url)).sort()) {
    const v = read(`offer/${file}`), { verified, reason } = verifySignature(v.input, v.jwks);
    add("offer", v.name, { verified, reason, fresh: verified ? isFresh(v.input.offer, Date.parse(v.clock)) : null }, v.expected);
  }
  const signed = read("verified-stay-offer.signed.v0.1.json"), jwks = read("jwks.v0.1.json");
  add("signed-offer", "verified-stay-offer.signed.v0.1", verifySignature(signed, jwks).verified, true);

  const h = read("host-domain/vectors.v0.1.json"), lists = { icann: h.psl_icann_rules, closed: [...h.icann_specification13_tlds, ...h.closed_tlds] };
  for (const g of ["host_owned", "real_world"]) for (const v of h[g]) add(`host-domain/${g}`, v.canonical_domain, checkHostOwned(v.canonical_domain, lists), v.expected.reason);
  for (const v of h.offer_binding) {
    const { signature_valid, reason } = checkBinding(v.fetched_domain, v.discovery, v.input, v.jwks);
    add("host-domain/offer_binding", v.name, { signature_valid, reason }, v.expected);
  }
  for (const v of h.node_url) add("host-domain/node_url", `${v.field} ${v.url}`, checkNodeUrl(v.url, v.canonical_domain), v.expected.reason);
  for (const v of h.redirects) add("host-domain/redirects", v.name, checkRedirects(v.chain, v.canonical_domain), v.expected.reason);

  const o = read("offer-rules/vectors.v0.1.json");
  for (const v of o.vectors) add("offer-rules", v.name, checkRules(v.offer, v.asked, Date.parse(o.now)), v.expected.reasons);

  const domain = signed.offer.canonical_domain;
  const discovery = { protocol: "vacation-rental-protocol", protocol_version: "0.1", canonical_domain: domain,
    jwks_url: `https://${domain}/.well-known/jwks.json`, verified_stay_offer_endpoint: `https://${domain}/api/verified-stay-offer` };
  for (const f of read("three-state-verification.v0.1.json").fixtures) {
    let envelope = signed;
    if (f.input.offer_overrides) envelope = resign(signed, f.input.offer_overrides);
    if (f.input.mutation) { // the payload changes, the signature does not
      const [head, , sig] = signed.signature.jws.split("."), offer = { ...signed.offer, price: { ...signed.offer.price, agent_total: 1 } };
      envelope = { ...signed, offer, signature: { ...signed.signature, jws: `${head}.${b64(offer)}.${sig}` } };
    }
    const r = evaluate({ domain, discovery: f.input.kind === "discovery_timeout" ? undefined : discovery, jwks, envelope,
      asked: signed.offer.request, now: Date.parse(f.evaluation_time), lists });
    const facts = Object.fromEntries(Object.keys(f.expected.facts).map(k => [k, r.facts[k === "availability.available" ? "availability" : k]]));
    add("three-state", f.id, { facts, safe_to_quote_official_direct_offer: r.quotable, safe_to_cite_verified_unavailable: r.citeUnavailable, must_fetch_fresh_offer: r.fetchFresh }, f.expected);
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const results = runVectors(), failed = results.filter(r => !r.pass);
  for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.group}  ${JSON.stringify(r.name)}${r.pass ? "" : `\n      got  ${JSON.stringify(r.got)}\n      want ${JSON.stringify(r.want)}`}`);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}
