// The keys this site signed with before (proposal 0004, section 6.1). They have a document of their own, because every key in
// the site's JWK Set still signs for it: in v0.1 a call, an assertion or a receipt made with one of them is accepted.
import { publicPart, signingKeys, thumbprint } from "./jose.mjs";

export const RETIRED_PATH = "/.well-known/agent-client/retired-keys.json";
const isTime = v => Number.isSafeInteger(v) && v > 0 && v < 1e11;

/** retired: the option retiredKeys, [{ key, from, until }] with times in seconds. current: the keys that still sign. */
export function retiredProblems(retired, current) {
  if (retired === undefined) return [];
  if (!Array.isArray(retired) || retired.length > 50) return ["retiredKeys: a list of at most 50 { key, from, until }"];
  const marks = new Set(signingKeys((Array.isArray(current) ? current : []).map(k => k && publicPart(k))).map(thumbprint)), list = [], seen = new Set();
  for (const r of retired) {
    const [key] = signingKeys([r?.key]), at = `retiredKeys: ${String(typeof r?.key?.kid === "string" ? r.key.kid : "?").slice(0, 60)}`;
    if (!key) { list.push(`${at}: key is the public part of a signing key`); continue; } // never the private one: this is published
    if (!isTime(r.from) || !isTime(r.until) || r.until <= r.from) list.push(`${at}: from and until are times in seconds, in that order`);
    if (marks.has(thumbprint(key))) list.push(`${at}: it is still one of your keys`);
    if (seen.has(thumbprint(key))) list.push(`${at}: twice`); seen.add(thumbprint(key));
  }
  return list;
}

export const retiredDocument = (clientId, retired) => ({ client_id: clientId, retired_keys: retired.map(({ key, from, until }) => ({ key: publicPart(key), from, until })) });
