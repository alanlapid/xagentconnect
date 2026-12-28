// Is a recovery delay running for this account? Two modules of 0.3 stop then (proposal 0016, 8.3; 0014, 8).
import { startOf } from "./passkey.mjs";

/**
 * auth.recovering(ownerId) says it exactly, if your product has it. Without it, a passkey of the account that may not approve
 * yet counts as one: the kit cannot tell a recovery from a passkey that was only added, and in doubt it stops.
 */
export const recoveringOf = ({ auth, now }) => async ownerId => {
  if (auth.recovering) return await auth.recovering(ownerId) !== false;
  return (await auth.passkeys(ownerId)).some(p => { try { return startOf(p.usableFrom) > now(); } catch { return true; } });
};
/** 8 characters that nobody mixes up when reading them aloud (0016, 7.1; 0014, 5.2). */
export const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
