// The checker's machine-readable report. The format is described in ../README.md and in ../report.schema.json.
export const REPORT_VERSION = 1, TOOL = { name: "xac-check", version: "0.15.1" };

/** A stable name for a check: its section and its words. Numbers of a list ("page 2") are left out. */
export const resultId = (section, name) => `${section}/${name.toLowerCase().replace(/\b(endorsement|page) \d+/g, "$1").replace(/\([^)]*\)/g, m => /^\((should|ruled)/.test(m) ? "" : m).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90)}`;

const REST = "What notChecked lists was not tested: review it by hand. This is not a certification or a security audit.";
/** What a pass rests on. A site is never connected through a provider by this tool, and a site without actions is not connected at all. */
const PASS = {
  provider: `Every automated check passed, with a real connection. ${REST}`,
  site: `Every automated check passed, with the test connection of --connection and one call of the tool of --call. No connection through a provider was made. ${REST}`,
  metadata: `Every automated check passed. They cover the client metadata only: the document this run received has no agent_actions_mcp_url, and --inbox-only said that the site offers no actions, so no connection was made and nothing of section 8 was tested. If the site offers actions to providers, this result says nothing about them. ${REST}`,
};
/** A site whose document, as this run got it, names no action address (inbox only): nothing of section 8 ran. */
export const withoutActions = (kind, results) => kind === "site" && results.some(r => r.id === "8/actions" && r.status === "SKIP");
const STATEMENT = {
  incomplete: "Nothing failed in what was tested, and part of the check did not run: see missing. This is not a pass.",
  fail: "At least one requirement is not met.",
  unreachable: "The provider or site could not be reached, so little or nothing was tested. This says nothing about conformance.",
};
const EXIT = { pass: 0, fail: 1, incomplete: 3, unreachable: 4 };
export const exitCode = r => EXIT[r.verdict];

/** inboxOnly: the owner said that the site offers no actions. A document without them does not say it: a site can leave its
 *  address out for the checker, whose requests can be told apart. Nobody's word, then no pass: the actions are missing.
 *  profileVersion: the version the connection of --connect was asked for with. missing: the parts that did not run. notChecked: what this tool never checks. */
export function report({ inboxOnly = false, profileVersion, kind, target, provider, results, missing: left, notChecked, map, startedAt }) {
  const missing = withoutActions(kind, results) && !inboxOnly && !left.includes("actions") ? [...left, "actions"] : left;
  const of = s => results.filter(r => r.status === s), failed = of("FAIL");
  const verdict = failed.length ? (failed.every(r => r.error === "unreachable") ? "unreachable" : "fail") : missing.length || !results.length ? "incomplete" : "pass";
  return {
    report: "xagentconnect-conformance", reportVersion: REPORT_VERSION, tool: TOOL, specification: "0.1", ...(profileVersion ? { profileVersion } : {}),
    kind, target, ...(provider ? { provider } : {}),
    startedAt: new Date(startedAt).toISOString(), finishedAt: new Date().toISOString(),
    // local: at least one origin was sent to another address with --map, so nothing here is about the public internet
    environment: Object.keys(map).length ? "local" : "public",
    verdict, statement: verdict === "pass" ? PASS[kind === "site" ? (withoutActions(kind, results) ? "metadata" : "site") : "provider"] : STATEMENT[verdict],
    counts: { pass: of("PASS").length, fail: failed.length, warn: of("WARN").length, skip: of("SKIP").length },
    missing, results, notChecked,
  };
}
