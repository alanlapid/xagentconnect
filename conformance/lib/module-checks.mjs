// What a run can see from outside of the modules of the draft of version 0.2: the form of the members that a side
// publishes, and how a site answers an event that nobody it knows has signed.
import { generateKeyPairSync } from "node:crypto";
import { randomName, randomToken, signJwt } from "./jwt.mjs";
import { schema } from "./context.mjs";
import { validate } from "./validate.mjs";

export const RING = "urn:agent-handle:event:task-updated", ENDED = "urn:agent-handle:event:connection-revoked", STANDING = "urn:agent-handle:event:standing-permission-terminated";

/** Those of these members that are there, against the draft schema. Every one is optional. The others have checks of their own. */
export function drafts(c, m, name, members) {
  const { properties } = schema(`../drafts/v0.2/schemas/${name}`), there = members.filter(k => m[k] !== undefined), wrong = there.filter(k => validate(properties[k], m[k]).length);
  if (there.length) c.ok("0013", "the members that 0.2 adds to the metadata have the form of the draft", !wrong.length, wrong.map(k => `${k}: ${JSON.stringify(m[k])}`).join("; "));
}

/** An event in good form about nobody, of a provider that does not exist, signed with a key that nobody knows. */
function strangers(kind, clientId) {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }), t = Math.floor(Date.now() / 1000), what = { [RING]: { task: randomToken(16) }, [STANDING]: { s256: randomToken(32), termination_reason: "expired" },
    [ENDED]: { connection: randomToken(16), revocation_id: randomToken(16), revoked_at: t, approvals: [] } };
  return signJwt({ typ: "secevent+jwt", alg: "ES256", kid: randomToken(8) }, { iss: `https://${randomName()}.invalid`, aud: clientId, sub: randomToken(16), iat: t, jti: randomToken(16), events: { [kind]: what[kind] } }, jwk);
}
/**
 * 400 with an error object of RFC 8935. For a ring there is one answer for every reason (0009, section 4). 0003 leaves the
 * code open. 503 and 429 say "not now": a site may give them, and then this run has seen nothing.
 */
export async function checkStranger(c, member, at, kind, clientId) {
  const ring = kind === RING, section = ring ? "0009" : kind === ENDED ? "0003" : "0002", name = `${member} answers an event that nobody known signed with 400 and ${ring ? "invalid_request" : "an error"}`;
  try {
    const r = await c.request(at, { method: "POST", headers: { "content-type": "application/secevent+jwt" }, body: strangers(kind, clientId) }), err = r.json?.err;
    c.ok(section, name, r.status === 400 && (ring ? err === "invalid_request" : typeof err === "string" && err !== ""), `status ${r.status}, err ${JSON.stringify(err)}`, [429, 503].includes(r.status) ? "WARN" : "FAIL");
  } catch (e) { c.broke(section, name, e); }
}
