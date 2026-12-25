// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. Checks a signed stay offer of the Vacation Rental Protocol (VRP) v0.1.
// Written from draft-abbas-vrp-offer-verification-00. It shares no code with any VRP implementation.
// Pure functions: nothing here reads the network or the clock. Whatever cannot be checked is "unknown" (6.4).
import { createPublicKey, verify } from "node:crypto";
import { domainToASCII } from "node:url";
import { isDeepStrictEqual } from "node:util";

const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);

// --- Host-owned domain (3.2) -----------------------------------------------------------------------
/** lists: { icann, closed }. icann: the rules of the ICANN section of the Public Suffix List. closed: brand and
 *  closed top-level domains. Without both lists the answer is unknown, never yes. Returns a reason, or null if fine. */
export function checkHostOwned(domain, lists) {
  if (!Array.isArray(lists?.icann) || !Array.isArray(lists?.closed)) return "lists_unavailable";
  if (typeof domain !== "string" || domain.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(domain)) return "malformed_domain";
  const labels = domain.split(".");
  let suffix = 1, exception = 0; // the default rule is *
  for (const raw of lists.icann) {
    const not = raw.startsWith("!"), rule = raw.replace(/^!/, "").split(".").map(l => l === "*" ? l : domainToASCII(l));
    if (rule.length > labels.length || !rule.every((l, i) => l === "*" || l === labels[labels.length - rule.length + i])) continue;
    if (not) exception = rule.length - 1; else suffix = Math.max(suffix, rule.length);
  }
  if (exception) suffix = exception;
  if (labels.length <= suffix) return "public_suffix";
  if (labels.length > suffix + 1) return "not_host_owned";
  return lists.closed.includes(labels.at(-1)) ? "closed_tld" : null;
}

// --- Node URLs and redirects (3.3, 3.4) ------------------------------------------------------------
export function checkNodeUrl(url, domain) {
  let u; try { u = new URL(url); } catch { return "url_invalid"; }
  if (typeof url !== "string") return "url_invalid";
  if (u.protocol !== "https:") return "url_not_https";
  if (u.username || u.password) return "url_userinfo";
  if (u.hostname !== domain && u.hostname !== `www.${domain}`) return "url_host_mismatch";
  return u.port ? "url_port" : null;
}
export function checkRedirects(chain, domain) {
  for (const hop of chain) {
    const reason = checkNodeUrl(hop, domain);
    if (reason) return reason === "url_not_https" ? "redirect_not_https" : "redirect_off_node";
  }
  return null;
}

// --- Signature (4, 5.2) ----------------------------------------------------------------------------
/** Strict base64url: one spelling per value, so a changed last character is never ignored. */
function unb64(s) {
  const b = Buffer.from(s, "base64url");
  if (b.toString("base64url") !== s) throw new Error("base64url");
  return b;
}
const json = b => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b));

/** { verified, reason, payload }. The payload is returned only when the signature verifies and the readable copy matches it. */
export function verifySignature(envelope, jwks) {
  const no = reason => ({ verified: false, reason });
  if (!isObject(envelope) || envelope.kind !== "signed_verified_stay_offer" || envelope.protocol_version !== "0.1") return no("malformed_envelope");
  const parts = typeof envelope.signature?.jws === "string" ? envelope.signature.jws.split(".") : [];
  if (parts.length !== 3) return no("malformed_jws");
  let header; try { header = json(unb64(parts[0])); } catch { return no("malformed_jws"); }
  if (!isObject(header) || header.alg !== "EdDSA" || header.crit !== undefined || typeof header.kid !== "string") return no("unsupported_jws_header");
  const keys = (Array.isArray(jwks?.keys) ? jwks.keys : []).filter(k => k?.kid === header.kid);
  if (!keys.length) return no("kid_not_in_jwks");
  const [k] = keys;
  if (keys.length > 1 || k.kty !== "OKP" || k.crv !== "Ed25519" || k.alg !== "EdDSA" || k.d !== undefined || (k.use !== undefined && k.use !== "sig")) return no("unusable_key");
  let ok = false;
  try { ok = verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: "jwk" }), unb64(parts[2])); } catch { /* not verified */ }
  if (!ok) return no("signature_mismatch");
  let payload; try { payload = json(unb64(parts[1])); } catch { return no("malformed_payload"); }
  if (!isObject(payload) || payload.kind !== "verified_stay_offer" || payload.protocol_version !== "0.1") return no("malformed_payload");
  if (!isDeepStrictEqual(payload, envelope.offer)) return no("payload_does_not_match_offer");
  return { verified: true, reason: null, payload };
}

// --- Lifetime, dates and the stay asked for (5.2, 6.1, 6.2) ------------------------------------------
const DAY = 86_400_000, UNIT = 10n ** 30n; // instants are compared as written, fractions included
function calendarDay(s) {
  const m = typeof s === "string" && /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (!m || s.length !== 10) return null;
  const d = new Date(0); d.setUTCFullYear(+m[1], m[2] - 1, +m[3]);
  return d.toISOString().slice(0, 10) === s ? d.getTime() : null;
}
function instant(s) {
  const m = typeof s === "string" && /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,30}))?Z$/.exec(s);
  const day = m && s.endsWith("Z") ? calendarDay(m[1]) : null;
  return day === null ? null : BigInt(day / 1000 + m[2] * 3600 + m[3] * 60 + +m[4]) * UNIT + BigInt((m[5] ?? "").padEnd(30, "0"));
}
export const isFresh = (offer, now) => { const until = instant(offer?.valid_until); return until !== null && until > BigInt(now) * (UNIT / 1000n); };

/** The reasons an offer may not be quoted at `now` (milliseconds), apart from its signature and its domain. */
export function checkRules(offer, asked, now) {
  const reasons = [], at = BigInt(now) * (UNIT / 1000n);
  const from = instant(offer?.generated_at), until = instant(offer?.valid_until);
  if (from === null) reasons.push("malformed_generated_at");
  else if (from > at + 60n * UNIT) reasons.push("generated_at_in_future");
  if (until === null) reasons.push("malformed_valid_until");
  else if (until <= at) reasons.push("expired");
  if (from !== null && until !== null) {
    if (until <= from) reasons.push("lifetime_not_positive");
    else if (until - from > 900n * UNIT) reasons.push("lifetime_too_long");
  }
  const r = offer?.request;
  if (!isObject(r)) return [...reasons, "request_missing"];
  const arrive = calendarDay(r.check_in), leave = calendarDay(r.check_out);
  if (arrive === null) reasons.push("invalid_check_in");
  if (leave === null) reasons.push("invalid_check_out");
  if (arrive !== null && leave !== null && leave <= arrive) reasons.push("check_out_not_after_check_in");
  if (arrive !== null && arrive < Math.floor(now / DAY) * DAY - DAY) reasons.push("check_in_in_past");
  if (!Number.isInteger(r.guests) || r.guests < 1) reasons.push("invalid_guests");
  if (r.language !== undefined && !(typeof r.language === "string" && !r.language.includes("\n") && /^[A-Za-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?$/.test(r.language))) reasons.push("invalid_language");
  if (!isObject(asked)) reasons.push("asked_stay_unknown");
  else if (["check_in", "check_out", "guests"].some(k => r[k] !== asked[k])) reasons.push("request_mismatch");
  return reasons;
}

// --- The whole decision (6.2 to 6.4) -----------------------------------------------------------------
/** The domain asked for, the domain the discovery document names, and the domain the offer names are one (6.2). */
export function checkBinding(domain, discovery, envelope, jwks) {
  if (discovery?.canonical_domain !== domain) return { signature_valid: null, reason: "discovery_domain_mismatch" };
  const s = verifySignature(envelope, jwks);
  return { signature_valid: s.verified, reason: !s.verified ? s.reason : s.payload.canonical_domain !== domain ? "offer_domain_mismatch" : null, payload: s.payload };
}

export function checkDiscovery(domain, discovery, lists) {
  const reasons = [];
  if (!isObject(discovery)) return ["discovery_unavailable"];
  const owned = checkHostOwned(domain, lists);
  if (owned) reasons.push(owned);
  if (discovery.canonical_domain !== domain) reasons.push("discovery_domain_mismatch");
  if (discovery.protocol !== "vacation-rental-protocol") reasons.push("discovery_protocol");
  if (discovery.protocol_version !== "0.1") reasons.push("discovery_version");
  for (const k of ["jwks_url", "verified_stay_offer_endpoint"]) { const r = checkNodeUrl(discovery[k], domain); if (r) reasons.push(`${k}:${r}`); }
  return reasons;
}

/** { quotable, reasons, facts, offer }. offer is present only when it may be shown to the guest as the host's own. */
export function evaluate({ domain, discovery, jwks, envelope, asked, now, lists }) {
  const facts = Object.fromEntries(["canonical_domain", "verified_stay_offer_endpoint", "signature", "offer_freshness",
    "availability", "price", "direct_booking_url", "agent_permission"].map(k => [k, "unknown"]));
  const reasons = checkDiscovery(domain, discovery, lists);
  const done = offer => ({ quotable: !reasons.length, reasons, facts, ...(reasons.length ? {} : { offer }),
    citeUnavailable: facts.availability === "negated", fetchFresh: facts.availability === "unknown" });
  if (reasons.length) return done();
  facts.canonical_domain = facts.verified_stay_offer_endpoint = "affirmed";
  const bound = checkBinding(domain, discovery, envelope, jwks);
  // Only a failed cryptographic check is a "no". A missing key or an unreadable offer leaves the question open.
  facts.signature = bound.signature_valid ? "affirmed" : bound.reason === "signature_mismatch" ? "negated" : "unknown";
  if (bound.reason) { reasons.push(bound.reason); return done(); }
  const offer = bound.payload, rules = checkRules(offer, asked, now);
  facts.offer_freshness = rules.includes("expired") ? "negated" : rules.some(r => /generated_at|valid_until|lifetime/.test(r)) ? "unknown" : "affirmed";
  reasons.push(...rules);
  if (rules.length) return done(); // nothing in a stale or mismatched offer may be cited, not even a "no"
  const say = v => v === true ? "affirmed" : v === false ? "negated" : "unknown";
  facts.availability = say(offer.availability?.available);
  facts.agent_permission = say(offer.agent_permission?.may_quote_as_official_direct_offer);
  const p = offer.price, url = checkNodeUrl(offer.booking?.direct_booking_url, domain);
  const priced = p?.exact === true && typeof p.minor_unit === "boolean" && /^[A-Z]{3}$/.test(p.currency) && Number.isSafeInteger(p.agent_total) && p.agent_total >= 0;
  if (facts.availability !== "affirmed") reasons.push("not_available");
  if (!priced) reasons.push("no_exact_price");
  if (url) reasons.push(`direct_booking_url:${url}`);
  if (facts.agent_permission !== "affirmed") reasons.push("quoting_not_permitted");
  if (facts.availability === "affirmed") { if (priced) facts.price = "affirmed"; if (!url) facts.direct_booking_url = "affirmed"; }
  return done(offer);
}
