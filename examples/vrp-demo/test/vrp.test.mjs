import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { runVectors } from "../vectors.mjs";
import { start, getOffer, DOMAIN } from "../flow.mjs";

for (const r of runVectors()) test(`${r.group}: ${r.name}`, () => assert.deepEqual(r.got, r.want));

let demo, clock = 0;
const now = () => Date.now() + clock, day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const asked = { check_in: day(60), check_out: day(63), guests: 2 };
before(async () => { demo = await start({ now }); await demo.connect(); await demo.hostWrites("Your dates are free."); });
after(() => demo.close());
/** The demo's network, with one answer replaced. */
const altered = (path, change) => async url => {
  const r = await demo.fetch(url);
  return new URL(url).pathname === path ? change(structuredClone({ status: r.status, json: r.json })) : r;
};
const via = fetch => getOffer({ fetch, domain: DOMAIN, asked, now });
const OFFER = "/api/verified-stay-offer", DISCOVERY = "/.well-known/vacation-rental.json", KEYS = "/.well-known/jwks.json";

test("an offer that expires while the guest reads is not approved, and nothing is sent", async () => {
  const r = await demo.approve(asked, await demo.offer(asked), { whileReading: () => { clock += 11 * 60_000; } });
  assert.deepEqual(r, { approved: false, reasons: ["expired"] });
  assert.match(await demo.hostReads(), /No reply yet/);
  clock += 60_000; // the shop polls at most every 30 seconds
});

test("a fresh offer is approved with a passkey and leads to the host's own page", async () => {
  const shown = await demo.offer(asked);
  assert.equal(shown.quotable, true);
  const r = await demo.approve(asked, shown);
  assert.match(r.text, /total EUR 435\.00\./);
  assert.equal(new URL(r.bookingUrl).origin, `https://${DOMAIN}`);
  assert.match(await demo.hostReads(), /I accept this offer from shop\.test/);
});

test("a changed price, another stay or a removed key is not shown as the host's offer", async () => {
  const price = await via(altered(OFFER, r => { r.json.offer.price.agent_total = 100; return r; }));
  assert.deepEqual([price.quotable, price.offer, price.reasons], [false, undefined, ["payload_does_not_match_offer"]]);
  const other = await via(url => demo.fetch(url.replace("guests=2", "guests=4")));
  assert.deepEqual(other.reasons, ["request_mismatch"]);
  assert.deepEqual((await via(altered(KEYS, r => ({ ...r, json: { keys: [] } })))).reasons, ["kid_not_in_jwks"]);
});

test("a redirect, an unreachable host and keys on another domain fail closed", async () => {
  assert.deepEqual((await via(altered(DISCOVERY, r => ({ ...r, status: 302 })))).reasons, ["discovery_unavailable"]);
  assert.deepEqual((await via(async () => { throw new Error("timeout"); })).reasons, ["discovery_unavailable"]);
  const asks = [], swap = altered(DISCOVERY, r => { r.json.jwks_url = "https://other.test/jwks.json"; return r; });
  const r = await via(url => { asks.push(url); return swap(url); });
  assert.deepEqual([r.reasons, asks.length], [["jwks_url:url_host_mismatch"], 1], "the other domain is never asked");
});

test("without the domain lists nothing is quotable", async () => {
  assert.deepEqual((await getOffer({ fetch: demo.fetch, domain: DOMAIN, asked, now, lists: null })).reasons, ["lists_unavailable"]);
});

test("an unavailable stay is a verified no, and cannot be approved", async () => {
  demo.host.state.available = false;
  const shown = await demo.offer(asked);
  demo.host.state.available = true;
  assert.deepEqual([shown.quotable, shown.citeUnavailable], [false, true]);
  assert.equal((await demo.approve(asked, shown)).approved, false);
});
