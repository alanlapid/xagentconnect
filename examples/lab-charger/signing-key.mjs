// The signing key of the site. Nobody makes it, copies it or sees it: the first start that finds none makes one inside the
// server and writes it into the private store, on the condition that nothing is there. The storage decides that condition, so
// of any number of first starts at once one key stays, and every instance uses the one that it reads back, never the one it made.
import { newKey, publicPart, signJwt, verifiedBy } from "../../site-kit/src/jose.mjs";

/** Outside of r/ and due/ (blob-store.mjs), so that nothing that deletes old records comes across it. */
export const KEY_PATH = "key/signing.json";

/** The keys for createSiteKit: [private JWK]. bucket: see blob-store.mjs. No message of an error here holds anything of what was read. */
export async function siteKeys(bucket) {
  let held = await bucket.read(KEY_PATH);
  if (!held) {
    let failed; try { await bucket.write(KEY_PATH, JSON.stringify({ keys: [newKey()] })); } catch (e) { failed = e; }
    // Also when the write failed: it may have been made, and only its answer lost.
    held = await bucket.read(KEY_PATH); if (!held) throw failed ?? new Error("the signing key was written and is not there");
  }
  // One that cannot be used is never replaced: each provider knows this site by its key.
  let keys, good = false; try { ({ keys } = JSON.parse(held.text)); good = keys.length > 0 && keys.every(k => verifiedBy(signJwt(k, "check", {}), [publicPart(k)])); } catch { /* the message would quote it */ }
  if (!good) throw new Error("the signing key in the store cannot be used");
  return keys;
}

/** A listener that is made with the first request, once for all that wait. If making it fails, those get a 503 and the next request tries again. */
export function whenReady(make, onError = e => console.error(`[lab] start: ${e.message}`)) {
  let ready;
  return async (req, res) => {
    const asked = ready ??= make(); let listener; try { listener = await asked; }
    catch (e) { if (ready === asked) { ready = undefined; onError(e); } return res.writeHead(503, { "content-type": "text/plain", "retry-after": "10", "cache-control": "no-store" }).end("Something went wrong. Try again in a moment."); }
    return listener(req, res);
  };
}
