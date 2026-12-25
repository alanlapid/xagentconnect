// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. A pretend host that publishes signed stay offers. The property is invented.
// The key is made at start and lost at the end. Dates and guests are not validated beyond their form.
import { generateKeyPairSync, sign } from "node:crypto";

const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");

export function createHost({ domain, now = () => Date.now(), lifetime = 600 }) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519"), kid = `${domain}-demo-01`, origin = `https://${domain}`;
  const state = { nightly: 14_500, available: true }; // cents
  const discovery = { protocol: "vacation-rental-protocol", protocol_version: "0.1", canonical_domain: domain, node_id: domain,
    jwks_url: `${origin}/.well-known/jwks.json`, verified_stay_offer_endpoint: `${origin}/api/verified-stay-offer` };
  const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "EdDSA", key_ops: ["verify"] }] };

  function offer({ check_in, check_out, guests }) {
    const total = state.available ? state.nightly * Math.round((Date.parse(check_out) - Date.parse(check_in)) / 86_400_000) : null;
    const payload = { kind: "verified_stay_offer", protocol_version: "0.1", canonical_domain: domain, node_id: domain,
      generated_at: new Date(now()).toISOString(), valid_until: new Date(now() + lifetime * 1000).toISOString(),
      request: { check_in, check_out, guests }, property: { property_id: "demo", name: "Demo Cottage (invented)" },
      availability: { available: state.available, source: "official_host_domain" },
      price: { currency: "EUR", public_total: total, agent_total: total, minor_unit: true, exact: state.available },
      booking: { direct_booking_url: `${origin}/book?${new URLSearchParams({ checkIn: check_in, checkOut: check_out, guests })}` },
      agent_permission: { may_quote_as_official_direct_offer: state.available } };
    const input = `${b64({ alg: "EdDSA", typ: "JWT", kid })}.${b64(payload)}`;
    return { kind: "signed_verified_stay_offer", protocol_version: "0.1", offer: payload,
      signature: { format: "jws_compact", alg: "EdDSA", kid, jws: `${input}.${sign(null, Buffer.from(input), privateKey).toString("base64url")}` } };
  }

  /** Answers the host's three public documents. Returns false for any other request. */
  function handle(req, res) {
    const url = new URL(req.url, origin), q = url.searchParams;
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); return true; };
    if (req.method !== "GET") return false;
    if (url.pathname === "/.well-known/vacation-rental.json") return send(200, discovery);
    if (url.pathname === "/.well-known/jwks.json") return send(200, jwks);
    if (url.pathname !== "/api/verified-stay-offer") return false;
    const stay = { check_in: q.get("check_in"), check_out: q.get("check_out"), guests: Number(q.get("guests")) };
    if (![stay.check_in, stay.check_out].every(d => /^\d{4}-\d\d-\d\d$/.test(d ?? "") && !Number.isNaN(Date.parse(d))) || !(Number.isInteger(stay.guests) && stay.guests > 0)) return send(400, { error: "invalid_request" });
    return send(200, offer(stay));
  }
  return { handle, state };
}
