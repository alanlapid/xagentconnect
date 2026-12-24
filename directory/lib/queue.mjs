/** Submissions on GitHub: what to read from them, when to check them and what to answer. */
import { createHash } from "node:crypto";
import { WELL_KNOWN, cleanDomain } from "./entry.mjs";
import { DAY } from "./state.mjs";
import { RULES } from "./names.mjs";
import { quote } from "./checker.mjs";

export const HEADING = "### Provider domain";
// at the end of the comment: a quoted answer of a provider could hold one too
const MARK = /<!-- xac-directory (\{[^<>]*\}) -->\s*$/;
const BOT = "github-actions[bot]";
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const PAGE = "https://xagentconnect.com/directory";

/** The domain typed in the issue form. The rest of the issue is not read. */
export function domainOf(body) {
  const at = typeof body === "string" ? body.indexOf(HEADING) : -1;
  if (at < 0) return null;
  const line = body.slice(at + HEADING.length, at + HEADING.length + 1000).split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return cleanDomain(line ?? "");
}

/** A listing pull request changes one file, providers/<domain>.json. Others are not ours: undefined. */
export function listingFile(files) {
  if (!files.length || !files.every((f) => f.filename.startsWith("providers/"))) return undefined;
  const domain = files.length === 1 ? cleanDomain(/^providers\/([a-z0-9.-]+)\.json$/.exec(files[0].filename)?.[1] ?? "") : null;
  return domain && files[0].filename === `providers/${domain}.json` && files[0].status !== "removed" ? domain : null;
}

/** Every hour during the first day, then every six hours, and at once when the submission changes. */
export function isDue(memory, input, now) {
  if (!memory || memory.input !== input || memory.closed) return true;
  return now - Date.parse(memory.checked) >= (now - Date.parse(memory.first) < DAY ? 50 * 6e4 : 6 * 36e5);
}

/** Reads the open submissions. api: see github.mjs. It only reads. */
export async function collect(api, now = Date.now(), connections = []) {
  // a connection recorded by a person starts a check too
  const stamp = (text, domain) => { const c = connections.find((x) => x.domain === domain); return hash(c ? `${text}\n${c.tested}` : text); };
  const found = [], perAuthor = new Map();
  for (const issue of await api.openIssues()) {
    const pull = !!issue.pull_request;
    if (!pull && !String(issue.body ?? "").includes(HEADING)) continue;
    let domain, input, proposed;
    if (pull) {
      const { sha, files } = await api.pull(issue.number);
      domain = listingFile(files);
      if (domain === undefined || (domain === null && ["OWNER", "MEMBER", "COLLABORATOR"].includes(issue.author_association))) continue;
      input = stamp(sha, domain);
      if (domain) try { proposed = JSON.parse(await api.pullFile(issue.number, `providers/${domain}.json`)); } catch { proposed = null; }
    } else { domain = domainOf(issue.body); input = stamp(issue.body, domain); }
    const author = issue.user?.login ?? "";
    perAuthor.set(author, (perAuthor.get(author) ?? 0) + 1);
    if (perAuthor.get(author) > RULES.openPerAuthor) continue; // the next ones wait until these are closed
    const memory = await api.memory(issue.number);
    if (!isDue(memory, input, now)) continue;
    const first = !memory || memory.closed;
    found.push({ number: issue.number, pull, domain, input, first, since: first ? new Date(now).toISOString() : memory.first, last: memory?.checked ?? "", ...(proposed !== undefined && { proposed }) });
  }
  return found.sort((a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : a.number - b.number)).slice(0, RULES.submissionsPerRun);
}

/** What our own earlier comment remembers. Only a comment by the workflow counts: anybody can write the marker. */
export function memoryOf(comments) {
  const own = comments.filter((c) => c.user?.login === BOT && c.user?.type === "Bot" && MARK.test(c.body)).at(-1);
  if (!own) return null;
  try { return { ...JSON.parse(MARK.exec(own.body)[1]), comment: own.id }; } catch { return null; }
}

const date = (iso) => iso.slice(0, 10);
const line = (s) => `- **${s.ok ? "Passed" : s.ok === null ? "Waiting" : "To fix"}** ${s.name}${s.ok || !s.text ? "" : `\n${s.text.split("\n").map((t) => `  - ${t}`).join("\n")}`}`;
const report = (r) => (r.failed?.length ? `\n\`\`\`text\n${r.failed.map((f) => `${f.section.padEnd(5)}${f.name}${f.detail ? `: ${f.detail}` : ""}`).map((t) => quote(t, 360)).join("\n")}\n\`\`\`\nThe number is the section of the [specification](https://xagentconnect.com/spec/0.1/index.html). You can run the same checks yourself:\n\n\`\`\`sh\nnode conformance/xac-check.mjs --provider ${r.domain}${r.handle ? ` --handle ${r.handle}` : ""}\n\`\`\`\n` : "");

const CONNECT = (r) => `1. Run the whole check yourself, with a test handle of yours. It has to end in \`PASS\`:

   \`\`\`sh
   node conformance/xac-check.mjs --provider ${r.domain} --handle ${r.handle ?? `you@${r.domain}`} \\
     --connect --public https://check.${r.domain}
   \`\`\`

   \`--public\` is an https address of yours that leads to port 4180 of the machine that runs it ([how it works](https://xagentconnect.com/developers/conformance)).
2. Say here that it passed and when you have a few minutes. Leave out tokens, keys and personal data: this page is public.
3. We run the same check from our side and send its link to the contact in your listing file. You follow it with your own passkey: four connections, one message and, if you offer actions, one action.

The listing rests on the run that we make, because a report says as much as whoever ran it. When it passes, you are listed at the next check.`;

/** The comment for a submission, and whether it closes it. Only our sentences, the domain, and quoted checker lines. */
export function answer(r, at) {
  const over = Date.parse(at) - Date.parse(r.since) >= RULES.submissionDays * DAY;
  let text, close = null, state = "changes needed";
  if (!r.domain) text = r.pull
    ? "A listing pull request changes exactly one file, `providers/<your domain>.json`, with the domain in lower case. Please leave only that file, or use the issue form: it asks for the domain and nothing else."
    : `The submission needs one public domain under “Provider domain”, for example \`provider.example\`. Edit the issue and it is checked again.`;
  else if (r.outcome === "listed") { text = `**${r.domain} is listed.** Automated checks passed: ${r.counts.passed}${r.counts.warnings ? `, with ${r.counts.warnings} recommendations` : ""}.${r.connection ? ` Real connection tested on ${date(r.connection)}.` : ""} It appears in the [directory](${PAGE}) with the next publication of the site.\n\nThe automated checks repeat every day. To change the listing, edit the file on your domain. To leave, set \`"listed": false\` in it.${r.pull ? "\n\nThe listing was written from the file on your domain, so this pull request is closed without merging." : ""}`; close = "completed"; state = "listed"; }
  else if (r.outcome === "withdrawn") { text = `The file on ${r.domain} says \`"listed": false\`, so it is not in the directory. Submit it again any time.`; close = "completed"; state = "closed"; }
  // no deadline: this step may be waiting for us
  else if (r.outcome === "connection") { text = `**${r.domain} passes the automated checks.** One step is left before the listing: a real connection, which takes a person.\n\n${r.steps.map(line).join("\n")}\n\n${CONNECT(r)}`; state = "waiting for a real connection"; }
  else {
    const refused = r.outcome === "refused";
    const intro = refused ? `**${r.domain} cannot be listed.**` : ["retry", "unreachable"].includes(r.outcome) ? `**${r.domain}: the checks will run again.** ${r.outcome === "retry" ? "Nothing is needed from you." : "Please make sure that the provider can be reached from the internet."}` : `**${r.domain} is almost there.** Fix what is marked and it is checked again by itself.`;
    text = `${intro}\n\n${r.steps.map(line).join("\n")}\n${report(r)}`;
    if (refused) { close = "not_planned"; state = "refused"; }
    else if (over) { text += `\nThis has been open for ${RULES.submissionDays} days, so it is closed for now. Reopen it when the provider is ready.`; close = "not_planned"; state = "closed"; }
    else text += `\nChecked every hour on the first day and every six hours after that, for ${RULES.submissionDays} days. Editing this ${r.pull ? "pull request" : "issue"} starts a check too. [Rules](${PAGE}#checks). Being listed is never required to connect.`;
  }
  if (!r.domain && over) { text += `\n\nThis has been open for ${RULES.submissionDays} days, so it is closed for now.`; close = "not_planned"; state = "closed"; }
  const memory = JSON.stringify({ input: r.input, first: r.since, checked: at, ...(close && { closed: true }) });
  return { text: `${text}\n\n<!-- xac-directory ${memory} -->`, close, state };
}

/** The message to a listed provider, on the submission that listed it. */
export function notice(e) {
  return {
    attention: () => `**${e.domain}: the daily automated checks are not passing since ${date(e.since)}.** The listing now says so. It goes back to normal by itself when they pass, and leaves the directory if they do not within ${RULES.delistAfterDays} days of that date. Connections do not depend on the directory and keep working.\n\n${(e.steps ?? []).map(line).join("\n")}\n${report(e)}`,
    recovered: () => `**${e.domain}: the automated checks pass again.** The listing is back to normal.`,
    delisted: () => `**${e.domain} left the directory**, because its checks did not pass for ${RULES.delistAfterDays} days. Submit it again any time. Connections do not depend on the directory.\n\nThe file to keep is https://${e.domain}${WELL_KNOWN}.`,
    withdrawn: () => `**${e.domain} left the directory**, as the file on the domain asks. Submit it again any time.`,
    blocked: () => `**${e.domain} was removed from the directory** after a review by a person. To answer, open a “Directory: report or appeal” issue.`,
  }[e.kind]?.();
}
