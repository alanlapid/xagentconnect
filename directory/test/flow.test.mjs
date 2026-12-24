/** The whole way, with a small internet, a small GitHub and a fake checker: submission, checks, listing, daily checks, leaving. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { checkProvider } from "../lib/check.mjs";
import { evidence, readEvidence } from "../lib/checker.mjs";
import { RULES } from "../lib/names.mjs";
import { github } from "../lib/github.mjs";
import { publish } from "../lib/publish.mjs";
import { answer, collect, domainOf, isDue, listingFile, memoryOf, notice } from "../lib/queue.mjs";
import { apply, DAY, decide, dueRechecks, load } from "../lib/state.mjs";
import { away, entry, failing, file, good, line, png, silent, T0, web, workspace } from "./helpers.mjs";

const D = "provider.example";
const check = (domain, state, more) => checkProvider(domain, state, { now: T0, ...more });
const body = (d) => `### Provider domain\n\n${d}\n\n### Before you send it\n\n- [X] yes`;
const submit = (r, number = 7, more = {}) => ({ submissions: [{ number, since: new Date(T0).toISOString(), first: true, input: "x", ...r, ...more }], rechecks: [] });
async function listed(root, domain = D, more = {}, now = T0, number = 7) {
  const e = entry(domain, more), files = { [file(domain)]: e, ...(e.logo && { [e.logo]: png() }) };
  const r = await check(domain, load(root), { get: web(files), checker: good });
  return apply(submit(r, number), root, now);
}

test("a provider that passes is listed, on disk, on the page and in the index", async () => {
  const root = workspace();
  const done = await listed(root, D, { logo: `https://${D}/logo.png`, description: "Agents for R&D teams, “quiet” ones." });
  assert.deepEqual(done.events, [{ kind: "listed", domain: D }]);
  assert.equal(done.answers[0].outcome, "listed");
  publish(root);
  const html = readFileSync(`${root}site/directory.html`, "utf8"), index = JSON.parse(readFileSync(`${root}site/directory/index.json`, "utf8"));
  assert.match(html, /Quiet Inbox/); assert.match(html, /R&#38;D/); assert.match(html, /rel="nofollow ugc noopener noreferrer"/); assert.match(html, /<p>end<\/p>$/);
  assert.equal(index.providers[0].domain, D); assert.equal(index.providers[0].status, "passing");
  assert.equal(index.providers[0].connection_tested, "2027-01-10T08:00:00.000Z"); assert.match(html, /Automated checks passed on 10 January 2027\. Real connection tested on 10 January 2027\./);
  assert.ok(existsSync(`${root}site/directory/logos/${D}.png`));
  publish(root);
  assert.equal(readFileSync(`${root}site/directory.html`, "utf8"), html);
});

test("nobody can list a domain that does not ask for it, and the checker never touches it", async () => {
  const never = async () => assert.fail("the checker ran");
  const state = load(workspace());
  for (const files of [{}, { [file(D)]: { status: 301, body: "" } }, { [file(D)]: "not json" }, { [file(D)]: entry("other.example") }, { [file(D)]: { status: 200, body: "[]" } }]) {
    const r = await check(D, state, { get: web(files), checker: never });
    assert.equal(r.outcome, "fix");
    assert.ok(r.steps.at(-1).text);
  }
  const mine = web({ [file(D)]: entry() });
  assert.equal((await check(D, state, { get: mine, checker: never, proposed: entry(D, { name: "Another Name" }) })).outcome, "fix");
  assert.equal((await check(D, state, { get: mine, checker: good, proposed: entry() })).outcome, "pass");
  assert.equal((await check(D, state, { get: mine, checker: failing })).outcome, "fix");
  assert.equal((await check(D, state, { get: mine, checker: silent })).outcome, "retry");
});

test("what the first job hands over is validated again before it is written", async () => {
  const root = workspace();
  await listed(root);
  const ok = { domain: "loud.test", outcome: "pass", entry: entry("loud.test", { name: "Loud Mailbox" }), counts: { passed: 12, warnings: 0 }, steps: [] };
  for (const change of [{ entry: { ...ok.entry, name: "<b>x</b>" } }, { domain: "../../x" }, { domain: "other.test" }, { entry: { ...ok.entry, name: "Quiet lnbox" } }, { entry: { ...ok.entry, name: "PayPal" } }, { entry: { ...ok.entry, logo: "https://loud.test/l.png" }, logo: Buffer.from("<svg>").toString("base64") }, { entry: null }]) {
    const done = apply(submit({ ...ok, ...change }), root, T0);
    assert.equal(done.answers[0].outcome, "retry"); assert.equal(done.events.length, 0);
  }
  assert.deepEqual(load(root).entries.map((e) => e.domain), [D]);
  assert.equal(apply(submit(ok), root, T0).answers[0].outcome, "listed");
});

test("two look-alikes in one run: the first one stays", async () => {
  const root = workspace(), one = (d) => check(d, load(root), { get: web({ [file(d)]: entry(d) }), checker: good });
  const [a, b] = [await one("first.test"), await one("second.test")];
  const done = apply({ submissions: [submit(a, 1).submissions[0], submit(b, 2).submissions[0]], rechecks: [] }, root, T0);
  assert.deepEqual(done.answers.map((r) => r.outcome), ["listed", "retry"]);
  const again = await one("second.test");
  assert.match(again.steps.at(-1).text, /easy to confuse with first\.test/);
  assert.match((await check("sub.first.test", load(root), { get: web({ [file("sub.first.test")]: entry("sub.first.test", { name: "Something else" }) }), checker: good })).steps.at(-1).text, /part of first\.test/);
});

test("daily checks: mark, recover, delist after the grace period", async () => {
  const root = workspace();
  await listed(root);
  const day = async (n, checker) => { const now = T0 + n * DAY, r = await check(D, load(root), { get: web({ [file(D)]: entry() }), checker }); return apply({ submissions: [], rechecks: [r] }, root, now); };
  assert.deepEqual(dueRechecks(load(root), T0 + 36e5), []);
  assert.deepEqual(dueRechecks(load(root), T0 + DAY), [D]);
  assert.deepEqual((await day(1, failing)).events, []);
  const [e] = (await day(2, failing)).events;
  assert.equal(e.kind, "attention"); assert.match(notice(e), /not passing since 2027-01-11/); assert.match(notice(e), /status 500/);
  publish(root);
  assert.match(readFileSync(`${root}site/directory.html`, "utf8"), /Automated checks not passing since 11 January 2027\. Listed until 25 January 2027/);
  assert.equal((await day(3, good)).events[0].kind, "recovered");
  assert.equal(load(root).status[D].failures, undefined);
  // a long silence of the workflow is not fourteen days of failures
  await day(4, failing);
  assert.equal((await day(30, failing)).events[0].kind, "attention");
  for (let n = 31; n < 35; n++) assert.deepEqual((await day(n, failing)).events, []);
  const gone = await day(35, failing);
  assert.equal(gone.events[0].kind, "delisted"); assert.equal(gone.events[0].thread, 7);
  assert.deepEqual(load(root).entries, []); assert.deepEqual(load(root).status, {});
});

test("a slow or broken checker is an alarm, not a way to stay listed for ever", async () => {
  const root = workspace();
  await listed(root);
  let last;
  for (let n = 1; n <= 16 && load(root).status[D]; n++) last = apply({ submissions: [], rechecks: [await check(D, load(root), { get: web({ [file(D)]: entry() }), checker: silent })] }, root, T0 + n * DAY);
  assert.equal(last.alarm, true); assert.equal(last.events[0].kind, "delisted");
});

test("the domain changes its listing or leaves by itself", async () => {
  const root = workspace();
  await listed(root);
  const again = async (e) => apply({ submissions: [], rechecks: [await check(D, load(root), { get: web({ [file(D)]: e }), checker: good })] }, root, T0 + DAY);
  await again(entry(D, { description: "A new sentence about us." }));
  assert.equal(load(root).entries[0].description, "A new sentence about us.");
  await again(entry(D, { name: "PayPal" }));
  assert.equal(load(root).entries[0].name, "Quiet Inbox");
  assert.equal(load(root).status[D].failures, 1);
  assert.equal((await again({ domain: D, listed: false })).events[0].kind, "withdrawn");
  assert.deepEqual(load(root).entries, []);
});

test("if most of the directory fails at once, nothing changes and somebody is told", async () => {
  const root = workspace(), names = { "aaa.test": "Red Fox", "blue.test": "Slow Whale", "cat.test": "Tall Giraffe" };
  for (const [d, name] of Object.entries(names)) await listed(root, d, { name });
  const before = readFileSync(`${root}providers/status.json`, "utf8");
  const rechecks = await Promise.all(Object.keys(names).map((d) => check(d, load(root), { get: web({}), checker: good })));
  const done = apply({ submissions: [], rechecks }, root, T0 + DAY);
  assert.equal(done.alarm, true); assert.equal(readFileSync(`${root}providers/status.json`, "utf8"), before);
});

test("decisions by a person", async () => {
  const root = workspace();
  await listed(root);
  decide({ action: "block", domain: D, reason: "impersonation", thread: "12" }, root, T0);
  assert.equal(apply({ submissions: [], rechecks: [] }, root, T0).events[0].kind, "blocked");
  assert.deepEqual(load(root).entries, []);
  for (const d of [D, `sub.${D}`]) assert.equal((await check(d, load(root), { get: web({ [file(d)]: entry(d) }), checker: good })).outcome, "refused");
  decide({ action: "unblock", domain: D }, root);
  assert.equal((await listed(root)).answers[0].outcome, "listed");
  const twin = () => check("quiet.test", load(root), { get: web({ [file("quiet.test")]: entry("quiet.test") }), checker: good });
  assert.equal((await twin()).outcome, "fix");
  decide({ action: "allow-name", domain: "quiet.test", other: D }, root);
  assert.equal((await twin()).outcome, "pass");
  for (const bad of [{ action: "block", domain: D, reason: "$(id)" }, { action: "block", domain: "../x", reason: "abuse" }, { action: "x", domain: D }]) assert.throws(() => decide(bad, root));
});

test("the automated checks alone never list anybody", async () => {
  assert.equal(RULES.listing.verdict, "pass");
  const root = workspace([]), get = web({ [file(D)]: entry() }), run = (now = T0) => check(D, load(root), { get, checker: good, now });
  const r = await run();
  assert.equal(r.outcome, "connection");
  const said = answer({ ...submit(r).submissions[0] }, new Date(T0 + 20 * DAY).toISOString());
  assert.equal(said.close, null, "it may be waiting for us");
  assert.match(said.text, /passes the automated checks/); assert.match(said.text, /--handle you@provider\.example/); assert.match(said.text, /--connect --public/);
  assert.equal(apply(submit(r), root, T0).events.length, 0);
  // the job that talks to strangers cannot say otherwise
  const forged = apply(submit({ ...r, outcome: "pass", entry: entry(), counts: { passed: 99, warnings: 0 }, connection: "2027-01-10T08:00:00.000Z" }), root, T0);
  assert.equal(forged.answers[0].outcome, "retry"); assert.deepEqual(load(root).entries, []);

  decide({ action: "confirm-connection", domain: D, evidence: line(D), thread: "7" }, root, T0);
  assert.deepEqual(load(root).decisions.connections, [{ domain: D, tested: "2027-01-10T08:00:00.000Z", checker: "0.2.0", counts: { passed: 95, warnings: 0 }, thread: 7 }]);
  const done = apply(submit(await run()), root, T0);
  assert.equal(done.answers[0].outcome, "listed"); assert.match(answer(done.answers[0], done.at).text, /Real connection tested on 2027-01-10/);
  // it stays listed with that connection, and needs a new one if it comes back much later
  const later = T0 + 60 * DAY;
  assert.equal((await run(later)).outcome, "pass");
  apply({ submissions: [], rechecks: [{ domain: D, outcome: "withdrawn", steps: [] }] }, root, later);
  assert.equal((await run(later)).outcome, "connection");
});

test("evidence of a real connection: only a complete, public and recent pass, and nothing personal is kept", () => {
  assert.doesNotMatch(JSON.stringify(evidence({ ...JSON.parse(line(D)), target: `someone@${D}`, results: [{ detail: "text" }] })), /someone|results/);
  assert.ok(readEvidence(D, line(D), T0 + 29 * DAY));
  for (const [what, text] of Object.entries({ "another domain": line("other.test"), "a local run": line(D, { environment: "local" }), incomplete: line(D, { verdict: "incomplete", missing: ["connection"] }), "a part missing": line(D, { missing: ["actions"] }), "a failure": line(D, { counts: { pass: 95, fail: 1, warn: 0 } }), "too old": line(D, { finishedAt: new Date(T0 - 31 * DAY).toISOString() }), "from the future": line(D, { finishedAt: new Date(T0 + DAY).toISOString() }), "no date": line(D, { finishedAt: "x" }), "a site": line(D, { kind: "site" }), "not JSON": "yes", nothing: "" }))
    assert.throws(() => decide({ action: "confirm-connection", domain: D, evidence: text }, workspace([]), T0), undefined, what);
});

test("out of reach is tried again before it counts, and is not an alarm", async () => {
  const root = workspace(); await listed(root);
  const run = async (now) => apply({ submissions: [], rechecks: [await check(D, load(root), { get: web({ [file(D)]: entry() }), checker: away })] }, root, now);
  for (let n = 0; n < RULES.unreachableTries - 1; n++) { assert.equal((await run(T0 + DAY + n * 36e5)).alarm, false); assert.equal(load(root).status[D].failures, undefined); assert.deepEqual(dueRechecks(load(root), T0 + DAY + (n + 1) * 36e5), [D]); }
  await run(T0 + DAY + 3 * 36e5);
  assert.equal(load(root).status[D].failures, 1); assert.equal(load(root).status[D].tries, undefined);
  const r = await check(D, load(root), { get: web({ [file(D)]: entry() }), checker: away });
  assert.match(answer(submit(r).submissions[0], new Date(T0).toISOString()).text, /will run again/);
});

test("the test handle of the file reaches the checker", async () => {
  let asked; const checker = async (d, o) => { asked = o; return good(); };
  await check(D, load(workspace()), { get: web({ [file(D)]: entry(D, { test_handle: `check@${D}` }) }), checker });
  assert.equal(asked.handle, `check@${D}`);
});

// ---- GitHub ----
function hub(issues, pulls = {}) {
  const comments = {}, log = [];
  const fetcher = async (url, init) => {
    const u = new URL(url), path = u.pathname.replace("/repos/o/r", ""), n = path.split("/")[2];
    assert.equal(u.origin, "https://api.github.com");
    const sent = init.body && JSON.parse(init.body);
    let out;
    if (init.method !== "GET") {
      log.push([init.method, path, sent]);
      if (/comments/.test(path)) { const list = (comments[init.method === "POST" ? n : 7] ??= []); if (init.method === "PATCH") list.at(-1).body = sent.body; else list.push({ id: 100 + list.length, body: sent.body, user: { login: "github-actions[bot]", type: "Bot" } }); }
      out = {};
    } else if (path === "/issues") out = issues;
    else if (/comments$/.test(path)) out = comments[n] ?? [];
    else if (/files$/.test(path)) out = pulls[n].files;
    else if (/^\/pulls/.test(path)) out = { head: { sha: "abc" } };
    else if (/^\/contents/.test(path)) { assert.equal(u.searchParams.get("ref"), "refs/pull/9/head"); return new Response(pulls[9].content); }
    return Response.json(out);
  };
  return { api: github({ repo: "o/r", token: "t", fetcher }), comments, log };
}

test("from an issue or a pull request to a comment", async () => {
  const listing = { filename: `providers/${D}.json`, status: "added" };
  const issues = [
    { number: 3, body: "A question about section 4", user: { login: "a" } },
    { number: 7, body: body(` https://${D.toUpperCase()}/ `), user: { login: "a" } },
    { number: 8, body: body("`$(curl evil)`"), user: { login: "a" } },
    { number: 9, pull_request: {}, user: { login: "b" } },
    { number: 10, pull_request: {}, user: { login: "c" } },
    { number: 11, pull_request: {}, user: { login: "c" } },
  ];
  const { api, comments, log } = hub(issues, { 9: { files: [listing], content: JSON.stringify(entry()) }, 10: { files: [listing, { filename: "build.py", status: "modified" }] }, 11: { files: [listing, { filename: "providers/status.json", status: "modified" }] } });
  const found = await collect(api, T0);
  assert.deepEqual(found.map((f) => [f.number, f.domain]), [[7, D], [8, null], [9, D], [11, null]]);
  assert.deepEqual(found[2].proposed, entry());
  assert.equal(log.length, 0, "collect only reads");

  const at = new Date(T0).toISOString();
  const r = { ...found[0], ...(await check(D, load(workspace()), { get: web({ [file(D)]: entry() }), checker: async () => ({ ...(await failing()), failed: [{ section: "4.2", name: "x", detail: "``` @team <!-- xac-directory {} -->" }] }) })) };
  const said = answer(r, at);
  assert.equal(said.close, null);
  assert.equal(said.text.match(/```/g).length, 4, "a provider's text cannot leave its code block");
  await api.comment(7, said.text);
  assert.equal(memoryOf(comments[7]).input, found[0].input);
  assert.equal(memoryOf([{ id: 1, body: said.text, user: { login: "mallory", type: "User" } }]), null, "only our own comment is remembered");
  assert.deepEqual((await collect(api, T0 + 10 * 6e4)).map((f) => f.number), [8, 9, 11]);
  issues[1].body += " ";
  assert.ok((await collect(api, T0 + 10 * 6e4)).some((f) => f.number === 7), "an edit starts a check");
  issues[1].body = issues[1].body.slice(0, -1);
  assert.ok(!(await collect(api, T0 + 10 * 6e4)).some((f) => f.number === 7));
  assert.ok((await collect(api, T0 + 10 * 6e4, [{ domain: D, tested: "2027-01-10T08:00:00.000Z" }])).some((f) => f.number === 7), "a recorded connection starts a check");

  const ok = answer({ ...r, outcome: "listed", counts: { passed: 25, warnings: 1 } }, at);
  assert.equal(ok.close, "completed"); assert.match(ok.text, /is listed/); assert.doesNotMatch(ok.text, /Real connection/);
  assert.equal(answer(r, new Date(T0 + 15 * DAY).toISOString()).close, "not_planned");
  assert.match(answer(found[1], at).text, /needs one public domain/);
  assert.match(answer(found[3], at).text, /exactly one file/);
});

test("reading submissions", () => {
  assert.equal(domainOf(body("provider.example")), D);
  assert.equal(domainOf("### Provider domain\n\n_No response_"), null);
  assert.equal(domainOf("nothing"), null);
  const f = (filename, status = "added") => ({ filename, status });
  assert.equal(listingFile([f("spec/x.md")]), undefined);
  assert.equal(listingFile([]), undefined);
  for (const bad of [f("providers/../build.py"), f("providers/logos/x.png"), f("providers/status.json"), f("providers/A.example.json"), f(`providers/${D}.json`, "removed")]) assert.equal(listingFile([bad]), null, bad.filename);
  const m = { input: "x", first: new Date(T0).toISOString(), checked: new Date(T0).toISOString() };
  assert.ok(!isDue(m, "x", T0 + 30 * 6e4) && isDue(m, "x", T0 + 36e5) && !isDue({ ...m, checked: new Date(T0 + 2 * DAY).toISOString() }, "x", T0 + 2 * DAY + 2 * 36e5) && isDue({ ...m, closed: true }, "x", T0));
});

test("one person cannot fill the queue", async () => {
  const { api } = hub(Array.from({ length: 30 }, (_, i) => ({ number: i + 1, body: body(`p${i}.example`), user: { login: i < 20 ? "flood" : `u${i}` } })));
  assert.deepEqual((await collect(api, T0)).map((f) => f.number), [1, 2, 3, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
});

test("the schema of the repository's own files holds", () => {
  const state = load();
  assert.deepEqual(state.entries.map((e) => e.domain).sort(), Object.keys(state.status).sort());
  assert.ok(Array.isArray(state.decisions.connections) && Array.isArray(state.decisions.blocked) && Array.isArray(state.decisions.distinct));
});
