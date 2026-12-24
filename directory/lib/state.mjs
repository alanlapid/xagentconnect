/** The directory on disk: providers/<domain>.json, providers/logos/<domain>.png, status.json and decisions.json. Only this file writes there. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { connectionOf, isBlocked, nameProblem, needsConnection } from "./check.mjs";
import { readEvidence } from "./checker.mjs";
import { canonical, cleanDomain, entryProblems } from "./entry.mjs";
import { cleanLogo } from "./logo.mjs";
import { RULES } from "./names.mjs";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const DAY = 864e5;
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const read = (f) => JSON.parse(readFileSync(f, "utf8"));

export function load(root = ROOT) {
  const at = `${root}providers/`;
  const entries = readdirSync(at).filter((f) => f.endsWith(".json") && !["status.json", "decisions.json"].includes(f)).sort().map((f) => read(at + f));
  return { entries, status: read(`${at}status.json`), decisions: read(`${at}decisions.json`), logos: entries.filter((e) => existsSync(`${at}logos/${e.domain}.png`)).map((e) => e.domain) };
}

function put(root, entry, logo) {
  writeFileSync(`${root}providers/${entry.domain}.json`, json(entry));
  const file = `${root}providers/logos/${entry.domain}.png`;
  if (logo) { mkdirSync(`${root}providers/logos`, { recursive: true }); writeFileSync(file, logo); } else rmSync(file, { force: true });
}
function drop(root, domain) {
  if (cleanDomain(domain) !== domain) throw new Error("not a domain");
  rmSync(`${root}providers/${domain}.json`, { force: true });
  rmSync(`${root}providers/logos/${domain}.png`, { force: true });
}

/**
 * Writes the outcome of a run of checks. The results come from the job that talked to strangers, so the entry and
 * the logo are validated here again, against the directory as it is now.
 * Returns what happened, for the commit message and for the people concerned.
 */
export function apply(results, root = ROOT, now = Date.now()) {
  const at = new Date(now).toISOString(), events = [], answers = [];
  let state = load(root);
  const status = state.status;
  const save = () => { writeFileSync(`${root}providers/status.json`, json(Object.fromEntries(Object.entries(status).sort(([a], [b]) => (a < b ? -1 : 1))))); state = { ...load(root), status }; };
  const valid = (r) => {
    if (cleanDomain(r.domain) !== r.domain || needsConnection(r.domain, state, now) || isBlocked(r.domain, state.decisions) || entryProblems(r.entry, r.domain).length) return null;
    const entry = canonical(r.entry);
    if (nameProblem(entry, state)) return null;
    try { return { entry, logo: entry.logo ? cleanLogo(Buffer.from(r.logo, "base64")) : undefined }; } catch { return null; }
  };
  const accept = (r, thread) => {
    const ok = valid(r);
    if (!ok) return false;
    const was = status[r.domain], connection = connectionOf(r.domain, state, now);
    // the packed file depends on the version of zlib: keep the old one while the original is the same
    if (!was || was.logoSource !== r.logoSource || JSON.stringify(state.entries.find((e) => e.domain === r.domain)) !== JSON.stringify(ok.entry)) put(root, ok.entry, ok.logo);
    status[r.domain] = { listed: was?.listed ?? at, checked: at, passed: at, state: "passing", ...(connection && { connection }), ...(ok.logo && { logoSource: String(r.logoSource).slice(0, 64) }), counts: { passed: Number(r.counts.passed), warnings: Number(r.counts.warnings) }, ...((thread ?? was?.thread) && { thread: Number(thread ?? was.thread) }) };
    if (!was) events.push({ kind: "listed", domain: r.domain });
    else if (was.state === "attention") events.push({ kind: "recovered", domain: r.domain, thread: was.thread });
    save();
    return true;
  };
  const remove = (domain, kind) => { events.push({ kind, domain, thread: status[domain]?.thread }); drop(root, domain); delete status[domain]; save(); };

  for (const domain of Object.keys(status)) if (isBlocked(domain, state.decisions)) remove(domain, "blocked");

  // Rechecks. If most of the directory fails at once, the cause is here and not there: change nothing and say so.
  const due = results.rechecks.filter((r) => status[r.domain]);
  const newly = due.filter((r) => ["fix", "retry", "unreachable"].includes(r.outcome) && status[r.domain].state === "passing" && !status[r.domain].failures);
  const held = due.length >= 3 && newly.length > due.length / 2;
  // A checker that gives no report is ours to look at, for a listed provider or for a new submission.
  const alarm = held || due.some((r) => r.outcome === "retry") || results.submissions.some((r) => r.outcome === "retry" && r.first);
  for (const r of held ? [] : due) {
    const s = status[r.domain];
    if (r.outcome === "withdrawn") { remove(r.domain, "withdrawn"); continue; }
    if (r.outcome === "pass" && accept(r)) continue;
    if (r.outcome === "pass") continue; // passed, but a rule changed since: the next check says which
    // out of reach says nothing about the provider: an hour later again, and only the last try counts as a day without passing
    if (r.outcome === "unreachable" && (s.tries = (s.tries ?? 0) + 1) < RULES.unreachableTries) continue;
    delete s.tries;
    s.checked = at; s.failures = (s.failures ?? 0) + 1; s.failingSince ??= at;
    if (s.failures >= RULES.delistAfterFailures && now - Date.parse(s.failingSince) >= RULES.delistAfterDays * DAY) remove(r.domain, "delisted");
    else if (s.failures >= RULES.markAfterFailures && s.state === "passing") { s.state = "attention"; events.push({ kind: "attention", domain: r.domain, thread: s.thread, since: s.failingSince, steps: r.steps, failed: r.failed }); }
  }
  save();

  for (const r of results.submissions) {
    let outcome = r.outcome;
    if (outcome === "pass") outcome = accept(r, r.number) ? "listed" : "retry"; // the directory changed since the check
    if (outcome === "withdrawn") { if (status[r.domain]) remove(r.domain, "withdrawn"); }
    answers.push({ ...r, outcome, connection: outcome === "listed" ? status[r.domain].connection : undefined, entry: undefined, logo: undefined });
  }
  return { at, events, answers, alarm };
}

/** What is due for its regular check, the oldest first. */
export const dueRechecks = (state, now) => Object.entries(state.status).filter(([, s]) => now - Date.parse(s.checked) >= RULES.recheckHours * 36e5)
  .sort((a, b) => Date.parse(a[1].checked) - Date.parse(b[1].checked)).slice(0, RULES.rechecksPerRun).map(([domain]) => domain);

/** A decision by a person: the only way in or out that the rules do not take by themselves. */
export function decide({ action, domain, other, reason, thread, evidence }, root = ROOT, now = Date.now()) {
  const d = cleanDomain(domain), decisions = load(root).decisions;
  if (!d) throw new Error("not a public domain");
  if (action === "block") {
    if (!["impersonation", "trademark", "abuse", "legal"].includes(reason)) throw new Error("the reason is impersonation, trademark, abuse or legal");
    decisions.blocked = [...decisions.blocked.filter((b) => b.domain !== d), { domain: d, reason, date: new Date(now).toISOString().slice(0, 10), ...(Number(thread) && { thread: Number(thread) }) }];
  } else if (action === "unblock") decisions.blocked = decisions.blocked.filter((b) => b.domain !== d);
  else if (action === "allow-name") {
    // other: a listed domain that this one may resemble. Without it, a protected name that belongs to it.
    const o = other ? cleanDomain(other) : "*";
    if (!o) throw new Error("the other domain is not a public domain");
    if (!decisions.distinct.some((p) => p.includes(d) && p.includes(o))) decisions.distinct.push([d, o]);
  } else if (action === "confirm-connection") {
    // the report of a run with --connect that the maintainer made. The next check of the submission lists the provider.
    decisions.connections = [...(decisions.connections ?? []).filter((c) => c.domain !== d), { domain: d, ...readEvidence(d, evidence, now), ...(Number(thread) && { thread: Number(thread) }) }];
  } else throw new Error("the action is confirm-connection, block, unblock or allow-name");
  writeFileSync(`${root}providers/decisions.json`, json(decisions));
}
