/**
 * The adapter to the conformance checker: the only file that knows its command line and its report (conformance/README.md).
 *
 *   node conformance/xac-check.mjs --provider <domain> [--handle <handle>] --json
 *
 * Exit status and verdict: 0 pass, 1 fail, 3 incomplete, 4 unreachable; 2 is wrong usage, without a report. What decides is
 * the report's verdict, environment and missing. A report that contradicts itself, or none, counts as "could not run": it
 * never lists anybody, and it raises an alarm. "unreachable" says nothing about conformance: it is tried again.
 *
 * Nobody is there to approve a connection in an automated run, so its best verdict is "incomplete". Only the checker's
 * --connect gives a "pass". A maintainer runs that one, and evidence() and readEvidence() carry its result to the directory.
 */
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { RULES } from "./names.mjs";

const CHECKER = fileURLToPath(new URL("../../conformance/xac-check.mjs", import.meta.url));
const GUARD = new URL("./guard-preload.mjs", import.meta.url).href;
const VERDICT = { 0: "pass", 1: "fail", 3: "incomplete", 4: "unreachable" };
const isReport = (r) => r?.report === "xagentconnect-conformance" && r.reportVersion === 1 && r.kind === "provider" && Array.isArray(r.missing) && r.missing.every((m) => typeof m === "string");

/** The checker quotes what a stranger's server said: one short line, no control or invisible characters, no Markdown. */
export const quote = (v, max = 200) => { const t = String(v ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/`/g, "'"); return [...t].length > max ? `${[...t].slice(0, max).join("")}…` : t; };

/** ran: false when the checker itself did not give a report. passed: the automated part has nothing against the provider. */
export function readReport(domain, code, stdout, handle) {
  let report;
  try { report = JSON.parse(stdout); } catch { return { ran: false }; }
  const results = report?.results, verdict = VERDICT[code];
  if (!isReport(report) || !verdict || report.verdict !== verdict || report.environment !== "public" || report.target !== (handle ?? domain)) return { ran: false };
  if (!Array.isArray(results) || !results.every((r) => ["PASS", "FAIL", "WARN", "SKIP"].includes(r?.status))) return { ran: false };
  const count = (s) => results.filter((r) => r.status === s).length;
  const failed = results.filter((r) => r.status === "FAIL").map((r) => ({ section: quote(r.section, 8), name: quote(r.name, 140), detail: quote(r.detail) }));
  if (["fail", "unreachable"].includes(verdict) !== failed.length > 0) return { ran: false };
  const { verdicts, mayMiss, minimumPassed } = RULES.automated;
  return { ran: true, verdict, unreachable: verdict === "unreachable", passed: verdicts.includes(verdict) && !failed.length && report.missing.every((m) => mayMiss.includes(m)) && count("PASS") >= minimumPassed,
    counts: { passed: count("PASS"), failed: failed.length, warnings: count("WARN") }, failed: failed.slice(0, 12) };
}

export function runChecker(domain, { handle, checker = CHECKER, timeout = 120_000, guard = GUARD } = {}) {
  return new Promise((done) => {
    // An empty environment: no token of the runner reaches a process that talks to strangers.
    execFile(process.execPath, ["--max-old-space-size=256", "--import", guard, checker, "--provider", domain, ...(handle ? ["--handle", handle] : []), "--json"],
      { env: { PATH: process.env.PATH }, cwd: tmpdir(), timeout, killSignal: "SIGKILL", maxBuffer: 2 * 1024 * 1024 },
      (error, stdout) => done(error?.killed && error.signal === "SIGKILL"
        ? { ran: true, verdict: "unreachable", unreachable: true, passed: false, counts: { passed: 0, failed: 1, warnings: 0 }, failed: [{ section: "", name: `the checks finish within ${timeout / 1000} seconds`, detail: "the provider answers too slowly" }] }
        : readReport(domain, error ? error.code : 0, stdout, handle)));
  });
}

/** What the directory keeps of a report made with --connect, in one line. The handle and the results stay out: this becomes public. */
export function evidence(report) {
  if (!isReport(report)) throw new Error("this is not a provider report of the conformance checker");
  const { report: kind, reportVersion, kind: of, provider, environment, verdict, missing, counts, finishedAt, tool } = report;
  return { report: kind, reportVersion, kind: of, provider, environment, verdict, missing, counts, finishedAt, tool };
}

/** Reads that line again and answers what to record, or throws the reason why it does not show a real connection. */
export function readEvidence(domain, text, now) {
  let r;
  try { r = evidence(JSON.parse(text)); } catch { throw new Error("the evidence is the line that “node directory/cli.mjs evidence <report.json>” prints"); }
  const need = (ok, why) => { if (!ok) throw new Error(`this report does not count: ${why}`); };
  const n = (v) => Number.isInteger(v) && v >= 0, at = Date.parse(r.finishedAt);
  need(r.provider === `https://${domain}`, `it is not about ${domain}`);
  need(r.environment === "public", "it was made with --map, so it says nothing about the public service");
  need(r.verdict === "pass" && !r.missing.length, "its verdict is not “pass”. Only a complete run with --connect gives one");
  need(n(r.counts?.pass) && n(r.counts.warn) && r.counts.fail === 0 && r.counts.pass >= RULES.automated.minimumPassed, "its counts do not fit a pass");
  need(at <= now + 5 * 6e4 && now - at <= RULES.listing.evidenceDays * 864e5, `it has to be from the last ${RULES.listing.evidenceDays} days`);
  return { tested: new Date(at).toISOString(), checker: quote(r.tool?.version, 20), counts: { passed: r.counts.pass, warnings: r.counts.warn } };
}
