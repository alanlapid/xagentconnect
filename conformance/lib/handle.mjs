/** Handle normalization, spec 3.2. ../vectors/handles.json holds the test vectors. Throws if it is not a handle. */
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeHandle(input) {
  const typed = String(input).trim().replace(/^@/, "").replace(/[A-Z]/g, c => c.toLowerCase());
  const at = typed.split("@");
  if (at.length > 2 || /[/\\?#:\s[\]%]/.test(typed)) throw new Error("not a handle");
  if (at.length === 2 && !/^[a-z0-9._-]{1,64}$/.test(at[0])) throw new Error("local part is not allowed");
  // The URL parser applies non-transitional UTS #46, with CheckBidi and CheckJoiners, and yields A-labels.
  // It is laxer than the profile about "_" and other ASCII, so the labels are checked again here.
  const host = new URL(`https://${at.at(-1)}`).hostname;
  const labels = host.split(".");
  if (labels.length < 2 || host.length > 253 || !labels.every(l => LABEL.test(l)) || !/^[a-z]/.test(labels.at(-1))) throw new Error("not a public domain name");
  const handle = at.length === 2 ? `${at[0]}@${host}` : host;
  return { handle, host, resource: at.length === 2 ? `acct:${handle}` : `https://${handle}` };
}
