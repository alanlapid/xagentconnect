/** What keeps the automation safe, written down as tests; and the script that commits, against a real local repository. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../lib/state.mjs";

const dir = `${ROOT}.github/workflows/`;
const files = Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(dir + f, "utf8")]));
const code = (t) => t.replace(/^\s*#.*$/gm, "");

test("no workflow gives a pull request more than it had", () => {
  for (const [f, t] of Object.entries(files)) {
    assert.doesNotMatch(code(t), /pull_request_target|workflow_run/, f);
    assert.doesNotMatch(code(t), /secrets\./, f);
    for (const m of code(t).matchAll(/uses: (\S+)/g)) assert.match(m[1], /^actions\/[\w-]+@[0-9a-f]{40}$/, `${f}: pinned to a commit`);
    for (const m of code(t).matchAll(/^\s*(?:- )?run: (.*)$/gm)) assert.doesNotMatch(m[1], /\$\{\{/, `${f}: nothing is written into a command`);
    assert.equal(code(t).match(/actions\/checkout@/g).length, t.match(/persist-credentials: false/g).length, f);
    assert.doesNotMatch(code(t), /\bref:/, `${f}: only the default checkout`);
  }
  assert.doesNotMatch(code(files["directory.yml"]), /^ {2}pull_request/m);
});

test("the job that talks to strangers has no token in that step, and cannot write", () => {
  const [check, publish] = files["directory.yml"].split("\n  publish:\n");
  assert.doesNotMatch(check, /: write/);
  assert.match(files["directory.yml"], /^permissions: \{\}$/m);
  const step = check.slice(check.indexOf("name: Run the checks"), check.indexOf("upload-artifact"));
  assert.doesNotMatch(step, /token|env:/i);
  assert.doesNotMatch(publish, /cli\.mjs (check|collect|try)/);
  for (const f of ["directory.yml"]) assert.match(files[f], /vars\.DIRECTORY_ENABLED == 'true'/);
});

test("the issue form and the code agree on the heading", async () => {
  const { HEADING } = await import("../lib/queue.mjs");
  const form = readFileSync(`${ROOT}.github/ISSUE_TEMPLATE/provider-listing.yml`, "utf8");
  assert.ok(form.includes(`label: ${HEADING.slice(4)}\n`) && files["directory.yml"].includes(`'${HEADING}'`));
});

test("push.sh commits only the directory, and starts again when somebody pushed first", () => {
  const base = mkdtempSync(join(tmpdir(), "xac-push-")), git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "init.defaultBranch=main", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(base, "init", "-q", "--bare", "hub.git"); git(base, "clone", "-q", "hub.git", "work"); git(base, "clone", "-q", "hub.git", "other");
  const work = `${base}/work`, other = `${base}/other`;
  execFileSync("mkdir", ["-p", `${work}/providers`, `${work}/site/directory`]);
  for (const f of ["providers/status.json", "site/directory/index.json", "site/directory.html", "keep.txt"]) writeFileSync(`${work}/${f}`, "0\n");
  git(work, "checkout", "-q", "-B", "main"); git(work, "add", "-A"); git(work, "commit", "-qm", "start"); git(work, "push", "-q", "origin", "main");
  // the command: changes a listing and another file; the first time, somebody else pushes meanwhile
  writeFileSync(`${base}/change.sh`, `#!/bin/bash
set -e
[ -z "\${REPO_URL:-}" ]
echo listed > providers/a.example.json; echo changed > keep.txt; echo "Directory: List a.example" > "$MESSAGE"
if [ ! -e "${base}/raced" ]; then touch "${base}/raced"; cd "${other}"; git pull -q origin main; echo hi > theirs.txt; git add -A; git -c user.name=o -c user.email=o@t.test commit -qm theirs; git push -q origin HEAD:main; fi
`);
  chmodSync(`${base}/change.sh`, 0o755);
  const run = () => execFileSync("bash", [`${ROOT}directory/push.sh`, `${base}/change.sh`], { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, REPO_URL: `file://${base}/hub.git`, BRANCH: "main", MESSAGE: `${base}/message.txt` } });
  assert.match(run(), /published/);
  assert.match(run(), /nothing to publish/);
  assert.equal(git(`${base}/hub.git`, "log", "--format=%s", "main").trim(), "Directory: List a.example\ntheirs\nstart");
  assert.equal(git(`${base}/hub.git`, "show", "main:keep.txt"), "0\n");
});
