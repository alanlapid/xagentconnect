// A change of provider (proposal 0017, a draft for a later version; experimental.providerChange). A person moved their
// agent to another provider and connects it here again. The provider before signed a statement about it, and the new one
// hands it on. All that a good statement does is tell this site that the new connection takes the place of the one this
// account had. It opens no session, finds no account and carries no permission: without the statement the same person,
// signed in to the same account, could have connected the new agent just as well.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { connectionId } from "./connections.mjs";

/** Said in the metadata of both sides, the type of the statement, and the claim of the ID token that carries it. */
export const CHANGE = "change-1", TYP = "agent-provider-change+jwt", CLAIM = "agent_provider_change";
/** No statement counts for longer than this, whatever it says. */
export const LIFE = 7 * 24 * 3600, SKEW = 30;

const text = v => typeof v === "string" && v !== "";
const origin = v => { try { const u = new URL(v); return text(v) && u.protocol === "https:" && u.origin === v; } catch { return false; } };

/**
 * What is wrong with the form of a statement, in one closed word, or null. clientId: this site. issuer and handle: of the
 * connection being made now, already checked (v0.1, 6.4). now: in milliseconds. It looks at no key and at no record.
 */
export function statementProblem(jws, { clientId, issuer, handle, now }) {
  if (!text(jws) || jws.length > 4096) return "form";
  let t; try { t = decodeJwt(jws); } catch { return "form"; }
  const { header: h, claims: c } = t, s = now / 1000;
  if (h.typ !== TYP || h.alg !== "ES256" || !text(h.kid) || h.crit !== undefined) return "type";
  if (!origin(c.iss) || !text(c.sub) || c.sub.length > 255 || !text(c.jti) || c.jti.length > 255) return "form";
  if (c.aud !== clientId) return "audience";
  if (c.iss === issuer) return "same_provider";
  if (c.to !== handle) return "address";
  if (!Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp) || c.exp <= c.iat || c.exp - c.iat > LIFE || c.iat > s + SKEW) return "time";
  if (c.exp <= s) return "expired";
  return null;
}

export function createChange({ store, connections, now, clientId }) {
  /**
   * jws: what the new provider handed on. issuer, handle: of the connection being made. account: who is signed in here.
   * Answers { from, id } when the new connection takes the place of the connection `id` of the provider `from`, and
   * { refused } with one closed word when it does not. A refusal never fails the connection: it is then a new one.
   */
  async function accept(jws, { issuer, handle, account }) {
    const problem = statementProblem(jws, { clientId, issuer, handle, now: now() });
    if (problem) return { refused: problem };
    const { claims: c } = decodeJwt(jws), id = connectionId(c.iss, c.sub), old = await connections.ofAccount(account);
    // The connection that this account has now, and no other: one of another account, one that was replaced, one that
    // the person ended here. One answer for all of them, so that a statement finds out nothing about other accounts.
    if (old?.id !== id) return { refused: "connection" };
    // Made again after the statement was signed: the statement is about a grant that is over.
    if (c.iat * 1000 < old.value.connectedAt - SKEW * 1000) return { refused: "connection" };
    // The keys pinned for that connection, as they are (v0.1, 8.3). The provider before may be gone, so it is not asked.
    if (!verifiedBy(jws, old.value.pinned ?? [])) return { refused: "signature" };
    // Once. The mark outlives the statement.
    if (!await store.create("change", sha256(JSON.stringify([c.iss, c.jti])), {}, { expiresAt: (c.exp + SKEW) * 1000 })) return { refused: "used" };
    return { from: c.iss, id };
  }
  return { accept };
}
