/** The rules for the text of an entry. Everything in it was written by a stranger. */
import { readFileSync } from "node:fs";
import { publicUrl } from "../../demo-app/src/setup/verify.mjs";
import { normalizeHandle } from "../../conformance/lib/handle.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { deceptive, latin, RULES, within } from "./names.mjs";

const SCHEMA = JSON.parse(readFileSync(new URL("../provider.schema.json", import.meta.url), "utf8"));
export const WELL_KNOWN = "/.well-known/xagentconnect-provider.json";
export const MEMBERS = ["name", "domain", "website", "description", "logo", "contact", "test_handle"];
const strip = ({ description, additionalProperties, properties, ...s }) => ({ ...s, ...(properties && { properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, strip(v)])) }) });
const SHAPE = strip(SCHEMA);

/** A public domain in its one spelling, or null. Accepts what people paste: an address with https:// or a final slash. */
export function cleanDomain(text) {
  if (typeof text !== "string" || text.length > 300) return null;
  try {
    const { handle, host } = normalizeHandle(text.trim().replace(/^https:\/\//i, "").replace(/\/$/, ""));
    return handle === host && publicUrl(`https://${host}`) ? host : null;
  } catch { return null; }
}

/** Text that is safe and honest to show in one line. */
function textProblems(field, text, allowed) {
  if (text !== text.normalize("NFC") || text !== text.trim() || / {2}/.test(text) || /\p{M}{4}/u.test(text)) return [`${field}: use plain text, with single spaces and none at the ends.`];
  if (!allowed.test(text) || !/\p{L}/u.test(text)) return [`${field}: use letters, numbers and ordinary punctuation. Symbols, emoji and invisible characters are not accepted.`];
  const claim = RULES.claims.find((w) => latin(text).split(/[^\p{L}]+/u).includes(w));
  return claim ? [`${field}: the word “${claim}” reads as a claim about this directory. Describe the service instead.`] : [];
}

/** What is wrong with an entry, in our own words. An empty list means that it can be listed. */
export function entryProblems(entry, domain) {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return ["The file has to hold one JSON object."];
  // names of members are the submitter's text too: say how many, not which
  const unknown = Object.keys(entry).filter((k) => !Object.hasOwn(SCHEMA.properties, k)).length;
  if (unknown) return [`The file has ${unknown === 1 ? "a member" : `${unknown} members`} that the schema does not define.`];
  const shape = validate(SHAPE, entry).map((e) => e.replace(/^\$\.?(\w*):? ?/, (_, f) => (f ? `${f}: ` : "")).replace(/does not match .*/, "is not in the expected form"));
  if (shape.length) return shape.map((e) => `${e.trim().replace(/^missing "(\w+)"/, "$1: missing")}.`);
  const problems = [];
  if (entry.domain !== domain) problems.push("domain: it has to be the domain that serves the file.");
  problems.push(...textProblems("name", entry.name, /^[\p{L}\p{M}\p{N} .,&'’+\-()]+$/u));
  problems.push(...textProblems("description", entry.description, /^[\p{L}\p{M}\p{N}\p{P} +$€£%]+$/u));
  if (/:\/\/|\bwww\.|@/i.test(entry.description)) problems.push("description: leave out links and addresses.");
  if (deceptive(entry.name)) problems.push("name: it mixes alphabets, or draws Latin letters with another one.");
  const own = (v) => { const u = publicUrl(v); return !!u && within(u.hostname, domain) && u.href === v; };
  for (const f of ["website", "logo"]) if (entry[f] !== undefined && !own(entry[f])) problems.push(`${f}: use an https address on ${domain} or a subdomain of it, written in full (a bare host ends in “/”), with no port.`);
  if (entry.test_handle !== undefined) {
    let own = false;
    try { const { handle, host } = normalizeHandle(entry.test_handle); own = handle === entry.test_handle && cleanDomain(host) === host && within(host, domain); } catch { /* not a handle */ }
    if (!own) problems.push(`test_handle: use a handle at ${domain}, in lower case and without “@” in front.`);
  }
  const at = entry.contact.split("@");
  const mail = at.length === 2 && /^[a-z0-9._+-]{1,64}$/i.test(at[0]) && cleanDomain(at[1]) === at[1] && within(domain, at[1]);
  if (!mail && !own(entry.contact)) problems.push(`contact: use an https page on ${domain}, or a mailbox at that domain.`);
  return problems;
}

/** Only the members of the schema, in one order. */
export const canonical = (entry) => Object.fromEntries(MEMBERS.filter((k) => entry[k] !== undefined).map((k) => [k, entry[k]]));
export const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
