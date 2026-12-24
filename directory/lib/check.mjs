/** One provider, start to finish. Cheap checks first; the provider is only contacted beyond one file once that file proves that its domain asked to be listed. */
import { safeGet } from "../../demo-app/src/setup/verify.mjs";
import { cleanLogo, MAX_BYTES } from "./logo.mjs";
import { canonical, entryProblems, same, WELL_KNOWN } from "./entry.mjs";
import { runChecker } from "./checker.mjs";
import { deceptiveDomain, lookalike, protectedName, RULES, within } from "./names.mjs";
import { createHash } from "node:crypto";

export const AGENT = "xagentconnect-directory/1 (+https://xagentconnect.com/directory)";
const appeal = "If this is a mistake, open a “Directory: report or appeal” issue and a person will decide.";
export const isBlocked = (domain, decisions) => decisions.blocked.find((b) => within(domain, b.domain));

/**
 * The real connection that counts for this domain: a recent one recorded by a person, or the one it was listed with.
 * A provider that left the directory needs a recent one to come back.
 */
export function connectionOf(domain, { status, decisions }, now = Date.now()) {
  const recorded = decisions.connections?.find((c) => c.domain === domain), kept = status[domain]?.connection;
  return recorded && now - Date.parse(recorded.tested) <= RULES.listing.evidenceDays * 864e5 ? recorded.tested : kept;
}
/** The listing rule (rules.json, listing.verdict): “pass” takes a real connection, “incomplete” only the automated part. */
export const needsConnection = (domain, state, now) => RULES.listing.verdict !== "incomplete" && !connectionOf(domain, state, now);

/** The rules that compare an entry with others. Used again, on fresh data, before anything is written. */
export function nameProblem(entry, { entries, decisions }) {
  const was = entries.find((e) => e.domain === entry.domain);
  if (was?.name === entry.name) return null; // a listed name was already compared when it was listed
  const parent = entries.find((e) => e.domain !== entry.domain && within(entry.domain, e.domain));
  if (parent) return `${entry.domain} is part of ${parent.domain}, which is listed. One listing covers a provider and its subdomains.`;
  if (deceptiveDomain(entry.domain)) return `The domain draws Latin letters with another alphabet. ${appeal}`;
  const mark = decisions.distinct.some((p) => p.includes(entry.domain) && p.includes("*")) ? null : protectedName(entry.name, entry.domain);
  if (mark) return `The name or the domain uses “${mark}”, which is kept for its owner. ${appeal}`;
  const other = lookalike(entry, entries, decisions.distinct);
  return other ? `The name or the domain is easy to confuse with ${other}, which is already listed. ${appeal}` : null;
}

/**
 * outcome: pass | fix (the provider can correct it) | connection (all that is left is a real connection, with a person)
 * | unreachable (say nothing, try again) | refused (a decision by a person) | withdrawn (the domain
 * asks to leave) | retry (our side could not finish).
 */
export async function checkProvider(domain, state, { proposed, get = safeGet, checker = runChecker, now = Date.now() } = {}) {
  const steps = [];
  const end = (outcome, more = {}) => ({ domain, outcome, steps, ...more });
  const step = (name, ok, text = "") => { steps.push({ name, ok, text }); return ok; };
  const fetchOwn = async (url, limit) => { try { return await get(new URL(url), { limit, timeout: 10_000, agent: AGENT }); } catch { return null; } };

  const block = isBlocked(domain, state.decisions);
  if (block) { step("Allowed in the directory", false, `This domain was removed after a review (${block.reason}). ${appeal}`); return end("refused"); }

  const file = await fetchOwn(`https://${domain}${WELL_KNOWN}`, 8 * 1024);
  if (!step("Proof of control of the domain", file?.status === 200, `https://${domain}${WELL_KNOWN} has to answer 200 over HTTPS, with no redirect, from a public address, in up to 8 KB. ${file ? `It answered ${file.status}.` : "It could not be read."}`)) return end("fix", { missing: true });
  let entry;
  try { entry = JSON.parse(file.text); } catch { step("Listing file", false, "The file is not valid JSON."); return end("fix"); }
  if (entry?.listed === false && entry.domain === domain) { step("Listing file", true); return end("withdrawn"); }
  const problems = entryProblems(entry, domain);
  if (!step("Listing file", !problems.length, problems.slice(0, 8).join("\n"))) return end("fix");
  entry = canonical(entry);
  if (proposed !== undefined && !step("Same text in the pull request", proposed !== null && !entryProblems(proposed, domain).length && same(proposed, entry), "The file in the pull request has to say the same as the file on your domain. The one on your domain is the one that counts.")) return end("fix");
  const name = nameProblem(entry, state);
  if (!step("A name and domain of its own", !name, name ?? "")) return end("fix");

  let logo, logoSource;
  if (entry.logo) {
    const image = await fetchOwn(entry.logo, MAX_BYTES + 1);
    if (!step("Logo can be read", image?.status === 200, "The logo has to answer 200 over HTTPS, with no redirect, in up to 256 KB.")) return end("fix");
    try { logo = cleanLogo(image.bytes).toString("base64"); logoSource = createHash("sha256").update(image.bytes).digest("hex"); } catch (e) { step("Logo", false, e.message); return end("fix"); }
    step("Logo", true);
  }

  const report = await checker(domain, { handle: entry.test_handle }), found = { failed: report.failed, counts: report.counts, handle: entry.test_handle };
  if (!report.ran) { step("Automated conformance checks", null, "The checker could not finish. It runs again by itself."); return end("retry"); }
  if (report.unreachable) { step("Automated conformance checks", null, "Part of the provider could not be reached, which says nothing about its conformance. They run again by themselves."); return end("unreachable", found); }
  if (!step("Automated conformance checks", report.passed, report.failed.length ? `${report.counts.failed} of the checks did not pass.` : "Too few checks could run. Is the provider complete?")) return end("fix", found);
  if (needsConnection(domain, state, now)) { step("Real connection", null, "It takes a person, so it is the last step."); return end("connection", found); }
  return end("pass", { entry, logo, logoSource, counts: report.counts });
}
