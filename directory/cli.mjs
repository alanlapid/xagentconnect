#!/usr/bin/env node
/**
 * The provider directory, one command per step. Node 22 or later, no dependencies. See directory/README.md.
 *
 *   try <domain>                 run every check on one provider and print the result. Writes nothing.
 *   publish                      write the page's list, the index and the logos into site/ (build.py runs it too)
 *
 *   collect <out.json>           read the open submissions            (GITHUB_TOKEN, read only)
 *   check <in.json> <out.json>   run the checks on them and on what is due. No token: it talks to strangers.
 *   apply <results.json> <report.json> <message.txt>   write providers/ and site/directory
 *   report <report.json>         answer on GitHub                     (GITHUB_TOKEN, issues: write)
 *   evidence <report.json>       print the line that records a real connection, from a report of the checker made with --connect
 *   decide <message.txt>         record a person's decision           (ACTION, DOMAIN, OTHER, REASON, THREAD, EVIDENCE)
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { safeGet } from "../demo-app/src/setup/verify.mjs";
import { AGENT, checkProvider } from "./lib/check.mjs";
import { evidence, readEvidence } from "./lib/checker.mjs";
import { cleanDomain } from "./lib/entry.mjs";
import { github } from "./lib/github.mjs";
import { publish } from "./lib/publish.mjs";
import { answer, collect, notice } from "./lib/queue.mjs";
import { apply, decide, dueRechecks, load } from "./lib/state.mjs";

const [command, ...args] = process.argv.slice(2);
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const write = (f, v) => writeFileSync(f, JSON.stringify(v));
const api = () => github({ repo: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN });
const EVENT = { listed: "List", recovered: "Passing again:", attention: "Checks not passing:", delisted: "Delist", withdrawn: "Withdrawn by its domain:", blocked: "Remove after review:" };

/** Four at a time, in order. */
async function each(items, work) {
  const out = [], queue = items.map((x, i) => [x, i]);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let n; (n = queue.shift());) out[n[1]] = await work(n[0]); }));
  return out;
}

const commands = {
  async try(domain) {
    const d = cleanDomain(domain);
    if (!d) throw new Error("give one public domain, for example provider.example");
    const r = await checkProvider(d, load());
    for (const s of r.steps) console.log(`${s.ok ? "PASS" : "FAIL"}  ${s.name}${s.ok ? "" : `\n      ${s.text.replaceAll("\n", "\n      ")}`}`);
    for (const f of r.failed ?? []) console.log(`      ${f.section} ${f.name}${f.detail ? `: ${f.detail}` : ""}`);
    console.log(`\n${d}: ${{ pass: "ready to be listed", fix: "not ready yet", refused: "cannot be listed", withdrawn: "the file asks not to be listed", retry: "the checker could not run", unreachable: "part of it could not be reached. Try again", connection: "the automated part passes. A real connection is left: directory/README.md says how" }[r.outcome]}`);
    return ["pass", "connection"].includes(r.outcome) ? 0 : 1;
  },
  publish() { console.log(`directory: ${publish()} listed`); },
  async collect(out) { const found = await collect(api(), Date.now(), load().decisions.connections); write(out, found); console.log(`${found.length} submissions to check`); },
  async check(input, out) {
    const submissions = read(input), state = load(), now = Date.now(), due = dueRechecks(state, now);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `work=${submissions.length + due.length > 0}\n`);
    if (submissions.some((s) => s.domain) || due.length) await safeGet(new URL("https://github.com/robots.txt"), { agent: AGENT, timeout: 15_000 }); // no network here means that nothing below would be true
    const once = new Map(); // one domain, one check in each run, however many ask for it
    const check = (domain, proposed) => { const key = JSON.stringify([domain, proposed]); if (!once.has(key)) once.set(key, checkProvider(domain, state, { proposed })); return once.get(key); };
    const results = { submissions: await each(submissions, async ({ proposed, last, ...s }) => (s.domain ? { ...s, ...(await check(s.domain, proposed)) } : { ...s, outcome: "fix", steps: [] })),
      rechecks: await each(due, (d) => check(d)) };
    write(out, results);
    for (const r of [...results.submissions, ...results.rechecks]) console.log(`${r.number ? `#${r.number} ` : ""}${r.domain ?? "no domain"}: ${r.outcome}`);
  },
  apply(results, report, message) {
    const done = apply(read(results));
    publish();
    write(report, done);
    writeFileSync(message, `Directory: ${done.events.map((e) => `${EVENT[e.kind]} ${e.domain}`).join("; ") || "daily checks"}\n`);
  },
  async report(file) {
    const { at, events, answers, alarm } = read(file), hub = api();
    let failed = 0;
    const attempt = async (what, work) => { try { await work(); } catch (e) { failed++; console.error(`${what}: ${e.message}`); } };
    for (const r of answers) await attempt(`#${r.number}`, async () => {
      const { text, close } = answer(r, at);
      await hub.comment(r.number, text, (await hub.memory(r.number))?.comment);
      if (close) await hub.close(r.number, close, r.pull);
    });
    const answered = new Set(answers.map((r) => r.number));
    for (const e of events) { const text = notice(e); if (text && e.thread && !answered.has(e.thread)) await attempt(e.domain, () => hub.comment(e.thread, text)); }
    if (alarm) console.error("::error::The checks look wrong on our side: the checker gave no report, or most of the directory failed at once. Nobody was removed by this run. Run “node directory/cli.mjs try <domain>” to see why.");
    return alarm || failed ? 1 : 0;
  },
  evidence(file) {
    const line = JSON.stringify(evidence(read(file)));
    readEvidence(cleanDomain(read(file).provider ?? ""), line, Date.now()); // says now what the workflow would say later
    console.log(line);
  },
  decide(message) {
    const { ACTION: action, DOMAIN: domain, OTHER: other, REASON: reason, THREAD: thread, EVIDENCE: line } = process.env;
    decide({ action, domain, other, reason, thread, evidence: line });
    apply({ submissions: [], rechecks: [] });
    publish();
    writeFileSync(message, `Directory: decision ${action} ${cleanDomain(domain)}\n`);
  },
};

if (!Object.hasOwn(commands, command)) { console.log(readFileSync(new URL(import.meta.url), "utf8").match(/\/\*\*\n([\s\S]*?)\n \*\//)[1].replace(/^ \* ?/gm, "")); process.exitCode = 2; }
else try { process.exitCode = (await commands[command](...args)) ?? 0; } catch (e) { console.error(e.message); process.exitCode = 1; }
