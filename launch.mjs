#!/usr/bin/env node
// Launch day in three commands. None of them pushes, deploys, publishes or touches an account.
//   node launch.mjs check            what is ready in this folder and what is missing
//   node launch.mjs prepare          turns the switches, dates and freezes v0.1, builds and runs every test
//   node launch.mjs live [address]   after the deployment: looks at the public site as a visitor would
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("./", import.meta.url)), REAL = "https://xagentconnect.com";
const SPEC = "spec/xagentconnect-v0.1.md", STATUS = /^(\*\*Status:\*\* v0\.1, open for review, )\d{4}-\d\d-\d\d\./m;

/** What the folder says today. read(path) answers a file of it. */
export function state(read) {
  const on = (file, name) => { const m = new RegExp(`^${name} = (True|False)$`, "m").exec(read(file)); if (!m) throw new Error(`${file} has no switch ${name}`); return m[1] === "True"; };
  const spec = read(SPEC), twoyoo = on("implementations.py", "TWOYOO_PASSED"), date = STATUS.exec(spec);
  if (!date) throw new Error(`${SPEC} has no status line with a date`);
  return { public: on("build.py", "PUBLISH"), proposals: on("build.py", "PROPOSALS_OPEN"), twoyoo, frozen: JSON.parse(read("spec/versions.json")).versions["0.1"].published ?? null,
    button: JSON.parse(read("brand/button/releases.json"))[0].released, specSaysNoImplementation: /No conforming implementation is known yet/.test(spec) };
}

/** What stops a launch: texts that would contradict each other in public, for good once v0.1 is frozen. */
export const obstacles = s => s.twoyoo && s.specSaysNoImplementation && !s.frozen ? ["implementations.py says that twoyoo passed, and section 15 of the specification says that no conforming implementation is known: change section 15 first"]
  : !s.twoyoo && !s.specSaysNoImplementation ? ["section 15 of the specification names an implementation, and implementations.py does not: run the check with a real connection, then set TWOYOO_PASSED"] : [];

/** The files that change on launch day, as text. Running it twice changes nothing more. */
export function launched(read, today) {
  const switchOn = (text, name) => text.replace(new RegExp(`^${name} = False$`, "m"), `${name} = True`), releases = JSON.parse(read("brand/button/releases.json"));
  releases[0].released ??= today;
  const frozen = JSON.parse(read("spec/versions.json")).versions["0.1"].published;
  return { "build.py": switchOn(switchOn(read("build.py"), "PUBLISH"), "PROPOSALS_OPEN"), "brand/button/releases.json": JSON.stringify(releases, null, 2) + "\n",
    ...(frozen ? {} : { [SPEC]: read(SPEC).replace(STATUS, `$1${today}.`) }) };
}

/** Looks at the public site. get(path) answers { status, headers, text }. */
export async function live(get) {
  const out = [], ok = (what, good) => out.push([!!good, what]);
  const home = await get("/"), legal = await get("/legal"), aviso = await get("/aviso-legal"), directory = await get("/directory"), spec = await get("/spec/0.1/"), robots = await get("/robots.txt"), map = await get("/sitemap.xml"), count = await get("/_vercel/insights/script.js"), security = await get("/.well-known/security.txt"), kit = await get("/xagentconnect-kit.tar.gz");
  ok("the home page answers over https", home.status === 200);
  ok("search engines may read it: no X-Robots-Tag, no noindex", home.status === 200 && !home.headers.get("x-robots-tag") && !/<meta name="robots"/.test(home.text));
  ok("the legal notice has every detail of the publisher, in both languages", [legal, aviso].every(p => p.status === 200 && !p.text.includes("data-fill=") && !p.text.includes("data-pending")));
  ok("the specification and the directory open", spec.status === 200 && directory.status === 200);
  ok("robots.txt, sitemap.xml and security.txt are there", [robots, map, security].every(p => p.status === 200));
  ok("the kit can be downloaded", kit.status === 200);
  ok("the visit counter answers", count.status === 200);
  return out;
}

async function main([command, address = REAL]) {
  const read = f => readFileSync(root + f, "utf8"), run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  const say = (good, what) => console.log(`${good ? "ready  " : "missing"}  ${what}`);
  if (command === "check") {
    const s = state(read), stop = obstacles(s);
    say(s.public, "PUBLISH: search engines and the link to the directory"); say(s.proposals, "PROPOSALS_OPEN: proposals on GitHub");
    say(s.frozen, `v0.1 is frozen${s.frozen ? ` since ${s.frozen}` : ""}`); say(s.button, `the button has its release date${s.button ? `: ${s.button}` : ""}`);
    say(s.twoyoo, "optional: twoyoo passed the check with a real connection, and the site says so (implementations.py)");
    for (const o of stop) console.log(`\nSTOP: ${o}`);
    console.log("\nThe first four are what `node launch.mjs prepare` does. What is left is done in the accounts: domain, repository and deployment.");
    return stop.length ? 1 : 0;
  }
  if (command === "prepare") {
    const stop = obstacles(state(read)); if (stop.length) { console.error(stop.join("\n")); return 1; }
    if (execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })) { console.error("There are changes without a commit. Commit them first, so that this can be undone with: git checkout ."); return 1; }
    const today = new Date().toISOString().slice(0, 10), before = state(read);
    for (const [f, text] of Object.entries(launched(read, today))) writeFileSync(root + f, text);
    if (!before.frozen) run("node", "spec/freeze.mjs", "0.1");
    console.log("Building."); run("python3", "build.py");
    console.log("Testing, some minutes."); run("npm", "test"); run("npm", "test", "--prefix", "demo-app"); run("node", "demo-app/build.mjs", "--root");
    console.log("Ready, and nothing is public yet. Look at `git diff --stat`, commit, push and deploy.");
    return 0;
  }
  if (command === "live") {
    const results = await live(async path => { const r = await fetch(new URL(path, address), { signal: AbortSignal.timeout(20_000) }); return { status: r.status, headers: r.headers, text: await r.text() }; });
    for (const [good, what] of results) console.log(`${good ? "ok  " : "FAIL"}  ${what}`);
    return results.every(r => r[0]) ? 0 : 1;
  }
  console.error("usage: node launch.mjs check | prepare | live [address]"); return 2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2)).catch(e => { console.error(e.message); return 1; });
