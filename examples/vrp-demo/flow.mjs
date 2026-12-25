// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. A sketch: a guest's agent, connected to a host's site with xAgentConnect,
// checks the host's signed stay offer, the guest approves it, and the guest is sent to the host's own page to pay.
// Nothing is booked and nothing is paid. No request leaves this machine.
//   node examples/vrp-demo/flow.mjs
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startDemo } from "../demo/run.mjs";
import { SITE } from "../demo/site.mjs";
import { visible } from "../demo/web.mjs";
import { authenticator, browser, field, options } from "../demo/test/helpers.mjs";
import { createHost } from "./host.mjs";
import { checkDiscovery, evaluate } from "./verify.mjs";

export const DOMAIN = new URL(SITE).hostname;
// A few entries only, from the vectors. A real verifier needs the full ICANN section of the Public Suffix List and
// ICANN's list of top-level domains.
const h = JSON.parse(readFileSync(new URL("vectors/host-domain/vectors.v0.1.json", import.meta.url), "utf8"));
const LISTS = { icann: h.psl_icann_rules, closed: [...h.icann_specification13_tlds, ...h.closed_tlds] };

/** Fetch from the host's own domain and decide. Keys are fetched every time, so a removed key stops working at once.
 *  Every failure, a redirect included, ends as "not quotable". */
export async function getOffer({ fetch, domain, asked, now, lists = LISTS }) {
  const get = async url => { const r = await fetch(url); if (r.status !== 200 || !r.json) throw new Error("unavailable"); return r.json; };
  let discovery, jwks, envelope;
  try {
    discovery = await get(`https://${domain}/.well-known/vacation-rental.json`);
    if (!checkDiscovery(domain, discovery, lists).length) { // no request goes to a URL that is not the host's
      jwks = await get(discovery.jwks_url);
      const url = new URL(discovery.verified_stay_offer_endpoint);
      for (const [k, v] of Object.entries(asked)) url.searchParams.set(k, v);
      envelope = await get(url.href);
    }
  } catch { /* what is missing stays unknown */ }
  return { ...evaluate({ domain, discovery, jwks, envelope, asked, now: now(), lists }), jws: envelope?.signature?.jws };
}

const money = p => new Intl.NumberFormat("en", { style: "currency", currency: p.currency, currencyDisplay: "code" })
  .format(p.minor_unit ? p.agent_total / 10 ** new Intl.NumberFormat("en", { style: "currency", currency: p.currency }).resolvedOptions().maximumFractionDigits : p.agent_total).replace(/\u00a0/g, " ");

/** What the guest reads and approves. The passkey is bound to this exact text, so to this exact offer. */
export const approvalText = ({ offer: o, jws }) => visible(`I accept this offer from ${o.canonical_domain}: ${o.property?.name ?? "stay"}, ${o.request.check_in} to ${o.request.check_out}, ` +
  `${o.request.guests} guests, total ${money(o.price)}. Valid until ${o.valid_until}. Offer sha256 ${createHash("sha256").update(jws).digest("base64url")}. I will book and pay on your own page.`);

export async function start({ now = () => Date.now() } = {}) {
  const demo = await startDemo({ providerPort: 0, sitePort: 0, now }), { provider: P, site: S } = demo.urls;
  // The pretend shop also publishes the host's documents, on the same domain. The shop's code is not changed.
  const host = createHost({ domain: DOMAIN, now }), [shop] = demo.site.server.listeners("request");
  demo.site.server.removeAllListeners("request").on("request", (req, res) => host.handle(req, res) || shop(req, res));

  const user = browser(), passkey = authenticator(), post = (url, form) => user(url, { form });
  const ok = (r, want) => { if (r.status !== 200 || !want.test(r.text)) throw new Error(`the demo pages answered ${r.status}`); return r; };
  return {
    host, close: demo.close, fetch: demo.transport.fetch,
    /** 1. The guest types their handle at the host's site and allows it with a passkey. */
    async connect() {
      const setup = await user(demo.setupUrl);
      await post(`${P}/setup`, { t: field(setup.text, "t"), assertion: passkey.create(options(setup.text), P) });
      const consent = await post(`${S}/connect`, { csrf: field((await user(`${S}/`)).text, "csrf"), handle: "alan@provider.test" });
      ok(await post(`${P}/consent`, { tx: field(consent.text, "tx"), decision: "approve", assertion: passkey.get(options(consent.text), P) }), /Connected to/);
    },
    /** 2. The host's site writes to the guest's agent. The text is not trusted and no price is read from it. */
    async hostWrites(text) { ok(await post(`${S}/message`, { csrf: field((await user(`${S}/`)).text, "csrf"), text }), /No reply yet/); },
    /** 3. The agent gets the offer from the domain of the connected site, for the stay the guest asked for. */
    offer: asked => getOffer({ fetch: demo.transport.fetch, domain: DOMAIN, asked, now }),
    /** 4. The guest reads the terms and approves them with a passkey. The offer is checked again after that: it lives for
     *  minutes, and a guest may take longer. Returns the host's booking URL, or why there is none. */
    async approve(asked, shown, { whileReading } = {}) {
      if (!shown.quotable) return { approved: false, reasons: shown.reasons };
      const inbox = await user(`${P}/`), text = approvalText(shown);
      const review = ok(await post(`${P}/reply/review`, { csrf: field(inbox.text, "csrf"), task: field(inbox.text, "task"), text }), /Send with passkey/);
      const assertion = passkey.get(options(review.text), P);
      await whileReading?.();
      // The same signed offer against the keys of this moment. A new offer, at any price, needs a new approval.
      const again = await recheck(demo.transport.fetch, asked, shown, now);
      if (!again.quotable) return { approved: false, reasons: again.reasons };
      ok(await post(`${P}/reply/send`, { task: field(review.text, "task"), text: field(review.text, "text"), assertion }), /./);
      // 5. The only booking step: open the signed URL on the host's own domain. Payment happens there, and is not part of this.
      return { approved: true, text, bookingUrl: again.offer.booking.direct_booking_url };
    },
    async hostReads() { return (await post(`${S}/poll`, { csrf: field((await user(`${S}/`)).text, "csrf") })).text; },
  };
}

async function recheck(fetch, asked, shown, now) {
  let discovery, jwks;
  try {
    discovery = (await fetch(`https://${DOMAIN}/.well-known/vacation-rental.json`)).json;
    if (!checkDiscovery(DOMAIN, discovery, LISTS).length) jwks = (await fetch(discovery.jwks_url)).json;
  } catch { /* unknown */ }
  const envelope = { kind: "signed_verified_stay_offer", protocol_version: "0.1", offer: shown.offer, signature: { jws: shown.jws } };
  return evaluate({ domain: DOMAIN, discovery, jwks, envelope, asked, now: now(), lists: LISTS });
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let clock = 0;
  const now = () => Date.now() + clock, day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const asked = { check_in: day(60), check_out: day(63), guests: 2 }, demo = await start({ now });
  try {
    console.log("DEMONSTRATION. Invented host and property, software passkey, nothing booked, nothing paid.\n");
    await demo.connect();
    console.log(`1. Connected: alan@provider.test allowed ${DOMAIN} with a passkey.`);
    await demo.hostWrites("Your dates are free. Ask us for the signed offer.");
    console.log("2. The host's site wrote to the guest's agent.");
    let shown = await demo.offer(asked);
    console.log(`3. Signed offer checked against the keys of ${DOMAIN}. Valid until ${shown.offer.valid_until}.`);
    let r = await demo.approve(asked, shown, { whileReading: () => { clock += 11 * 60_000; } });
    console.log(`4. The guest took 11 minutes: ${r.approved ? "approved" : `refused (${r.reasons}). Nothing was sent`}.`);
    shown = await demo.offer(asked);
    r = await demo.approve(asked, shown);
    console.log(`5. New offer, new approval, sent to the host:\n   "${r.text}"`);
    console.log(`6. The guest continues on the host's own page: ${r.bookingUrl}\n   Payment is the host's. This demo stops here.`);
  } finally { await demo.close(); }
}
