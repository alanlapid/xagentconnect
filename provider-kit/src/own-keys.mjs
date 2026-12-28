// A key that signs for a mandate or a delegation is one of its own (proposal 0016, 6.1; 0014, 5.1): not the owner's, not one
// of this provider or of the site, and never one that another mandate or delegation had here.
import { thumbprint } from "./jose.mjs";

export function createOwnKeys({ store, now, keys, sites }) {
  /** The thumbprints that nobody may bring for a connection. */
  async function othersOf(c) {
    const s = await sites.site(c.clientId), theirs = await sites.keys(s, s.held.keys?.[0]?.kid);
    return [...keys.jwks(), ...(keys.retired?.() ?? []).map(r => r.key ?? r), ...theirs, ...(c.proofKey ? [c.proofKey.jwk] : [])].flatMap(k => { try { return [thumbprint(k)]; } catch { return []; } });
  }
  /** Takes it for one mandate or delegation, for ever. False: it was somebody's already. */
  const claim = async (c, jwk) => !(await othersOf(c)).includes(thumbprint(jwk)) && await store.create("holder-key", thumbprint(jwk), { at: now() });
  return { othersOf, claim };
}
