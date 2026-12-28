// What a site signs about a message it wrote (proposal 0011; only with experimental.messageProofs). Nothing here looks at
// what the owner allows, so an answer that comes from here says nothing about the owner.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { MAX_PROOF, MESSAGE_PROOF, MESSAGE_TYPE, messageContent, parseIJson } from "./i-json.mjs";

const OLD = 5 * 60, AHEAD = 30;
/** The proof of a message, whatever it is, or undefined. */
export const proofOf = message => message.metadata !== null && typeof message.metadata === "object" ? message.metadata[MESSAGE_PROOF] : undefined;
/** The hash of what a message says, or undefined for one that no two readers need read alike. */
export function contentOf(message, body) { try { parseIJson(body); const text = messageContent(message); return { text, sha256: sha256(text) }; } catch { return undefined; } }

/** All but the signature (section 5). Throws in words for the site. Answers { jws, kid }. */
export function readProof(message, content, { clientId, issuer, sub, now }) {
  const jws = proofOf(message), need = (ok, what) => { if (!ok) throw new Error(`${MESSAGE_PROOF}: ${what}`); }; let t;
  need(typeof jws === "string" && jws.length <= MAX_PROOF && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(jws), "a compact JWS of at most 4 KB");
  need(content, "the message is not I-JSON");
  try { t = decodeJwt(jws); } catch { need(false, "it cannot be read"); }
  const { header: h, claims: c } = t, s = Math.floor(now / 1000);
  need(h.typ === MESSAGE_TYPE && h.alg === "ES256" && h.crit === undefined && typeof h.kid === "string" && h.kid, "its header is not the one of a message proof");
  need(c.iss === clientId && c.aud === issuer && c.sub === sub, "it is for another connection");
  need(c.message_id === message.messageId, "it is for another message");
  need(c.content_sha256 === content.sha256, "it is for another content");
  need(Number.isSafeInteger(c.iat) && c.iat >= s - OLD && c.iat <= s + AHEAD, "iat is too old or in the future");
  return { jws, kid: h.kid };
}
/** The key of the site that signed it, or undefined. */
export const signerOf = ({ jws, kid }, keys) => keys.find(k => k.kid === kid && verifiedBy(jws, [k]));
