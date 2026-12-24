// Handles, section 3.2. npm test runs this over conformance/vectors/handles.json.
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** { handle, host, resource } of what a person typed. Throws if it is not a handle. */
export function normalizeHandle(input) {
  const typed = String(input).trim().replace(/^@/, "").replace(/[A-Z]/g, c => c.toLowerCase());
  const parts = typed.split("@");
  if (parts.length > 2 || /[/\\?#:\s[\]%]/.test(typed)) throw new Error("not a handle");
  if (parts.length === 2 && !/^[a-z0-9._-]{1,64}$/.test(parts[0])) throw new Error("not a handle: the name is not allowed");
  const host = new URL(`https://${parts.at(-1)}`).hostname; // UTS #46 to A-labels; laxer than the profile, so checked again
  const labels = host.split(".");
  if (labels.length < 2 || host.length > 253 || !labels.every(l => LABEL.test(l)) || !/^[a-z]/.test(labels.at(-1))) throw new Error("not a handle: the domain is not allowed");
  const handle = parts.length === 2 ? `${parts[0]}@${host}` : host;
  return { handle, host, resource: parts.length === 2 ? `acct:${handle}` : `https://${handle}` };
}

/** Is this string already a normalized handle? */
export const isHandle = v => { try { return typeof v === "string" && normalizeHandle(v).handle === v; } catch { return false; } };
