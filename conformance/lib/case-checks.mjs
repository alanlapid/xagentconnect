// What a run can see of a case from outside (proposal 0010, sections 7.2 and 8.1, a draft for v0.2): where a side lists the
// keys that it signed with before, and how it answers a decision that no arbiter of its rules signed. No case is made.
import { generateKeyPairSync } from "node:crypto";
import { randomName, randomToken, signJwt } from "./jwt.mjs";
import { noPrivate } from "./keys.mjs";

/** An address of this origin, as it is written: without query, fragment or credentials. */
export const ownAddress = (at, u) => typeof at === "string" && !/[?#]/.test(at) && URL.canParse(at) && new URL(at).href === at && new URL(at).origin === u.origin && u.protocol === "https:" && !new URL(at).username && !new URL(at).password;
const bytes = v => typeof v === "string" ? Buffer.from(v, "base64url").toString("base64url") : v, point = k => `${bytes(k?.x)}.${bytes(k?.y)}`; // base64url can write the same 32 bytes in four ways
/** Do two lists of keys have one in common? */
export const sameKey = (a, b) => (Array.isArray(a) ? a : []).some(k => (Array.isArray(b) ? b : []).map(point).includes(point(k)));

/** agent_retired_keys_url. of: the member of the document that names its owner, and the owner. live: the keys that sign now. */
export async function checkRetired(c, at, { u, of: [member, owner], live }) {
  if (at === undefined) return;
  if (!c.ok("0010", "agent_retired_keys_url is an address of its own origin, without query, fragment or credentials", ownAddress(at, u), String(at))) return;
  const doc = await c.document("0010", "list of retired keys", at); if (!doc) return;
  // First, and by itself: a private key in public is worse than a wrong shape, and the shape would hide it.
  // It is looked for in each key, and beside it, in its entry and in the document.
  const listed = [doc.json, ...(Array.isArray(doc.json.retired_keys) ? doc.json.retired_keys.flatMap(r => [r, r?.key]) : [])].filter(k => k && typeof k === "object");
  if (!c.ok("0010", "no retired key has a private member", noPrivate(listed), "a private member is there")) return;
  if (!c.shape("0010", "list of retired keys has the shape of the draft schema", "../drafts/v0.2/schemas/retired-keys", doc.json)) return;
  const keys = doc.json.retired_keys.map(r => r.key);
  c.ok("0010", "the list of retired keys names whose they are", doc.json[member] === owner, `${member}: ${doc.json[member]}`);
  c.ok("0010", "no retired key is among those that sign now", !sameKey(keys, live), "one is in both lists");
}

/** A decision about a case that does not exist, signed with a key that nobody knows, in the form of section 7.1. */
function strangers() {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }), t = Math.floor(Date.now() / 1000), who = `https://${randomName()}.example`;
  return signJwt({ typ: "agent-hold-decision+jwt", alg: "ES256", kid: randomToken(8) }, { iss: who, aud: who, sub: randomToken(16), iat: t, jti: randomToken(16), case_id: `c-${randomToken(18)}`, outcome: "lifted", reason: "A test of the conformance checker.", decided_by: "person", until: t + 86400 }, jwk);
}
/** Where a side takes the decision of an arbiter: one answer for all that does not count, and it takes nothing on trust.
 *  503 and 429 say "not now": then this run has seen nothing. */
export async function checkDecisions(c, name, at) {
  const say = `${name} answers a decision that nobody knows with 400 and invalid_request`;
  try { const r = await c.request(at, { method: "POST", headers: { "content-type": "application/jwt" }, body: strangers() }); c.ok("0010", say, r.status === 400 && r.json?.error === "invalid_request", `status ${r.status}`, [429, 503].includes(r.status) ? "WARN" : "FAIL"); }
  catch (e) { c.broke("0010", say, e); }
}
