/** A public domain in its one spelling, or null. No file is read here, so that it works inside the site's one bundled function. */
import { normalizeHandle } from "../../conformance/lib/handle.mjs";
import { publicUrl } from "../../demo-app/src/setup/verify.mjs";

export function cleanDomain(text) {
  if (typeof text !== "string" || text.length > 300) return null;
  try {
    const { handle, host } = normalizeHandle(text.trim().replace(/^https:\/\//i, "").replace(/\/$/, ""));
    return handle === host && publicUrl(`https://${host}`) ? host : null;
  } catch { return null; }
}
export const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);
