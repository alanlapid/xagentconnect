// Reads the record of one action ("Download the record") as somebody would who trusts neither side: a support desk, a
// mediator, the owner. A prototype for proposals 0001 and 0004. Only what a signature covers counts as a finding. The
// rest of the file is what whoever handed it over wrote, and anyone can edit it.
import { createHash, createPublicKey, verify } from "node:crypto";
import { decodeJwt, sha256, signingKeys, thumbprint, verifiedBy } from "./jose.mjs";
import { plain } from "./field-rules.mjs";
import { leaves, wellFormed } from "./receipts.mjs";
import { parseStrict, same } from "./schema.mjs";
import { check as checkTime, stamped } from "./timestamp.mjs";

export { plain };
const SKEW = 30;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
/** A time in seconds that can be written out, or null. */
const when = s => Number.isSafeInteger(s) && s > 0 && s < 1e11 ? new Date(s * 1000).toISOString() : null;

/** The owner's half: did the passkey in the file sign this statement? Null: there is no signature. */
function approval(record) {
  const { proof, key } = record.approved ?? {};
  if (!proof) return null;
  try {
    const [bytes, auth, clientData, signature] = ["statement", "authenticatorData", "clientDataJSON", "signature"].map(m => Buffer.from(proof[m], "base64url"));
    const s = parseStrict(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), c = parseStrict(clientData.toString("utf8"));
    const holds = c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true && c.challenge === digest("xac-approval-v1\0", bytes).toString("base64url") &&
      auth.length >= 37 && auth.subarray(0, 32).equals(digest(key.rp_id)) && (auth[32] & 0x05) === 0x05 &&
      verify("sha256", Buffer.concat([auth, digest(clientData)]), createPublicKey({ key: key.jwk, format: "jwk" }), signature);
    if (!holds || s.type !== "urn:agent-handle:approval:1" || !isObject(s.tool) || typeof s.tool.name !== "string" || !isObject(s.arguments) || inexact(s) ||
      !when(s.iat) || !when(s.exp) || s.exp <= s.iat || s.exp - s.iat > 900) return { holds: false };
    return { holds: true, statement: s, hash: sha256(bytes), keyHash: thumbprint(key.jwk) };
  } catch { return { holds: false }; }
}

/** The dates of a receipt that cannot be right. All of them are only what the site wrote. */
function dateProblems(c, s, now) {
  const { iat, executed: { at } } = c, list = [], late = iat > now / 1000 + SKEW;
  if (late) list.push("WARNING: the receipt says that it was signed in the future.");
  if (s && iat < s.iat - SKEW) list.push("WARNING: the receipt says that it was signed before the owner's signature.");
  if (!when(at)) list.push("WARNING: the receipt does not say in a usable way when it ran.");
  else if (at > iat + SKEW || (s && at < s.iat - SKEW) || (!late && at > now / 1000 + SKEW)) list.push("WARNING: the time at which it says that it ran does not fit the other dates.");
  return list;
}

/**
 * The site's half. siteKeys: what the site publishes NOW, fetched by whoever checks, never taken from the file; null if
 * they could not be fetched. retiredKeys: what it publishes as retired (0004, 6.1), [{ key, from, until }], fetched the
 * same way. A retired key counts only for a receipt whose own date is from the time when it signed. The key saved in the
 * file proves nothing about the site: it only tells apart a receipt that cannot be confirmed from one whose signature fits no key at all.
 */
function receipt(record, siteKeys, retiredKeys) {
  const jws = record.receipt?.jws;
  if (!jws) return null;
  try {
    const { header, claims } = decodeJwt(jws);
    if (header.typ !== "agent-receipt+jwt" || !wellFormed(claims) || !when(claims.iat)) return { state: "broken" };
    const named = signingKeys(siteKeys).filter(k => k.kid === header.kid), saved = record.receipt.site_key;
    if (named.length && verifiedBy(jws, named)) return { state: "site", claims };
    const before = (Array.isArray(retiredKeys) ? retiredKeys : []).find(r => { const [k] = signingKeys([r?.key]); return k?.kid === header.kid && verifiedBy(jws, [k]); });
    if (before) return claims.iat >= before.from && claims.iat <= before.until ? { state: "site", claims, retired: true } : { state: "unconfirmed", why: "window", claims };
    const fits = !!saved && verifiedBy(jws, [saved]);
    if (siteKeys === null) return { state: "unconfirmed", why: "nokeys", claims };
    if (!named.length) return { state: "unconfirmed", why: "gone", claims };
    return fits ? { state: "unconfirmed", why: "replaced", claims } : { state: "broken" };
  } catch { return { state: "broken" }; }
}

/**
 * Answers { approval, execution, match, recipients, dates, lines }. dates: warnings about the dates of the receipt, which
 * are only what the site wrote. approval: "confirmed" (the site signed that it checked
 * this signature with this key), "signed" (a signature holds, and the site has not signed for it), "word" (no
 * signature), "broken". execution: the status the site signed, or "unconfirmed", "none", "broken". match: true or false
 * only if the site signed that it checked this very statement and that the action was done; else null. time: when the
 * signature and the receipt existed at the latest, only from a token that leads to one of tsaRoots; else null.
 */
export function readClaim(record, { siteKeys = null, retiredKeys = [], tsaRoots = [], now = Date.now() } = {}) {
  if (!isObject(record) || typeof record.site !== "string" || typeof record.provider !== "string") throw new Error("this is not the record of an action");
  const a = approval(record), r = receipt(record, siteKeys, retiredKeys), s = a?.holds ? a.statement : null, c = r?.claims;
  // Both halves must be about one action, between the site and the provider that the file names.
  const aboutStatement = !s || (s.iss === record.provider && s.aud === record.site && s.approval_id === record.approval_id);
  const aboutReceipt = !c || (c.iss === record.site && c.aud === record.provider && c.approval_id === record.approval_id && (!s || c.sub === s.sub));
  const execution = !r ? "none" : r.state === "broken" || !aboutReceipt ? "broken" : r.state === "unconfirmed" ? "unconfirmed" : c.executed.status;
  const bySite = !["none", "broken", "unconfirmed"].includes(execution);
  const checked = bySite && c.approved.evidence === "webauthn-1"; // the site says it checked an owner signature
  const sameStatement = checked && !!s && c.approved.statement_sha256 === a.hash && (c.approved.key_sha256 === undefined || c.approved.key_sha256 === a.keyHash);
  const approvalState = !a ? "word" : !s || !aboutStatement || (checked && !sameStatement) ? "broken" : sameStatement && c.approved.key_sha256 === a.keyHash ? "confirmed" : "signed";
  const signed = s && approvalState !== "broken" ? { tool: s.tool.name, args: s.arguments } : null;
  const bound = sameStatement && approvalState !== "broken";
  const match = bound && execution === "done" ? c.executed.tool === signed.tool && same(c.executed.arguments, signed.args) : null;
  const values = bound ? new Set(leaves(signed.args)) : null;
  const recipients = bySite ? c.recipients.map(x => ({ kind: x.kind, value: x.value, approved: values ? values.has(x.value) : null })) : [];

  const dates = bySite ? dateProblems(c, s, now) : [];
  // The token is over the signature and the receipt as they are in this file.
  const stamp = record.timestamp?.token, found = stamp === undefined ? null : typeof stamp === "string" && typeof record.receipt?.jws === "string" ? checkTime(stamp, stamped(record.approved ?? {}, record.receipt.jws), { roots: tsaRoots }) : { holds: false };
  const proven = found?.holds && found.trusted && execution !== "broken" && approvalState !== "broken";
  const time = proven ? new Date(found.time).toISOString() : null;
  const early = proven && bySite && c.iat > found.time / 1000 + SKEW;
  const timestamp = !found ? "none" : !found.holds ? "broken" : found.trusted ? "trusted" : "untrusted";
  const lines = [`Site: ${plain(URL.canParse(record.site) ? new URL(record.site).href : record.site, 500)}`, `Provider: ${plain(record.provider, 200)}`, `Approval: ${plain(record.approval_id ?? "none", 100)}`, "", "WAS IT SIGNED WITH THE OWNER'S PASSKEY FOR THIS SITE?"];
  lines.push(
    approvalState === "confirmed" ? "The site signed that it checked this statement with this key. The site got that key from the provider." :
    approvalState === "word" ? (checked ? "The site signed that it checked an owner signature. That signature is not in this file." : "No signature. There is only the provider's word.") :
    approvalState === "broken" ? "The signature in this file does not hold for this action, or is not the one the site says it checked. Do not rely on it." :
    sameStatement ? "The site signed that it checked this statement. It did not say with which key." :
    bySite && !checked ? "The site did NOT check any signature of the owner. The one in this file is only the file's word: it may have been made afterwards." :
    "A signature holds, and the site has not signed for it: only this file says who made it, and when.");
  if (signed) lines.push(`Signed action: ${plain(signed.tool, 80)} ${plain(signed.args)}`, `Signed at (the provider's clock): ${when(s.iat)}`);
  lines.push("", "WHAT DOES THE SITE SAY IT DID?");
  if (bySite) lines.push(`The site signed: ${execution}: ${plain(c.executed.tool, 80)} ${plain(c.executed.arguments)}`, ...(c.executed.reference ? [`Its reference: ${plain(c.executed.reference, 200)}`] : []),
    `Signed at (the site's clock): ${when(c.iat)}`, ...(when(c.executed.at) ? [`Ran at (the site's clock): ${when(c.executed.at)}`] : []), ...dates,
    ...(r.retired ? ["Signed with a key that the site says it has retired since. The site published that key, and from when to when it signed."] : []),
    ...recipients.map(x => `For: ${plain(x.kind, 40)} ${plain(x.value, 500)}${x.approved === false ? "  <- not one of the approved values" : ""}`));
  else lines.push(execution === "none" ? "Nothing. There is no receipt, so this file does not show that the site got or did anything." :
    execution === "broken" ? "The receipt in this file does not hold for this action. Do not rely on it." :
    { nokeys: "Cannot be checked: the site's keys were not obtained.", window: "Cannot be confirmed: the site has retired this key, and the receipt has a date from outside the time when it signed.", gone: "Cannot be confirmed: the site does not publish the key of this receipt now.",
      replaced: "Cannot be confirmed: the site now publishes another key under this name. The file brings a copy that fits, which anyone could have made." }[r.why]);
  lines.push("", "IS IT WHAT WAS SIGNED?",
    match === true ? "Yes: same action, same values." : match === false ? "NO: what the site says it ran is not what was signed." :
    bySite && execution === "not_done" ? "The site says nothing took effect." :
    bySite && execution !== "done" ? "Not settled: the site does not say that it is done." :
    "Cannot be compared: the site has to sign that it did it, and that it checked this very signature.");
  lines.push("", "WHEN DID THIS EXIST?");
  lines.push(!found ? "No independent time-stamp: only the clocks of both sides." :
    !found.holds ? "The time-stamp in this file does not hold for this signature and receipt. Do not rely on it." :
    !found.trusted ? `There is a time-stamp that calls itself ${plain(found.authority, 300)}, and it does not lead to a root you gave. Anyone can make one, so its time is not counted.` :
    !proven ? "There is a time-stamp, but it is on something in this file that does not hold." :
    `${a ? "The signature and the receipt in this file" : "The receipt in this file (there is no signature in it)"} existed no later than ${time}, says ${plain(found.authority, 300)}. Whether its certificate was revoked was not checked.`,
    ...(early ? ["WARNING: the receipt says that it was signed after the time-stamp on it. One of the two clocks is wrong."] : []));
  lines.push("", "WHAT THIS DOES NOT SHOW", "- that the site's statement is true", "- that the key is the owner's, or lives in a real passkey: the provider supplied it", "- that provider and site did not act together",
    "- what the screen showed, or that anybody read it", time ? "- when the action ran, or that any of this did not exist before the time-stamp" : "- the time: no independent time-stamp that you trust", "- anything in a legal sense");
  return { approval: approvalState, execution, match, recipients, dates, time, timestamp, lines };
}
