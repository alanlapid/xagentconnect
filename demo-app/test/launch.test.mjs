import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launched, live, obstacles, state } from "../../launch.mjs";

const root = new URL("../../", import.meta.url), read = (f) => readFileSync(new URL(f, root), "utf8");

test("launch day turns every switch once, and dates the button and the specification", () => {
  const files = launched(read, "2027-01-02"), after = (f) => files[f] ?? read(f), s = state(after);
  assert.deepEqual([s.public, s.proposals], [true, true]);
  assert.ok(s.button);
  if (!s.frozen) assert.match(after("spec/xagentconnect-v0.1.md"), /open for review, 2027-01-02\. Once published/);
  const again = launched(after, "2028-01-01");
  assert.equal(again["build.py"], files["build.py"]);
  assert.equal(again["brand/button/releases.json"], files["brand/button/releases.json"]);
});

test("the site and the specification cannot disagree about who implements it", () => {
  assert.deepEqual(obstacles(state(read)), []);
  assert.equal(obstacles({ twoyoo: true, specSaysNoImplementation: true, frozen: null }).length, 1);
  assert.equal(obstacles({ twoyoo: false, specSaysNoImplementation: false, frozen: null }).length, 1);
  assert.deepEqual(obstacles({ twoyoo: true, specSaysNoImplementation: false, frozen: null }), []);
});

test("both wordings about implementations exist, and the one after the check never claims independence", () => {
  const out = JSON.parse(execFileSync("python3", ["-c", "import sys; sys.dont_write_bytecode = True; import json, implementations as i; print(json.dumps(i._SAY))"], { cwd: fileURLToPath(root), encoding: "utf8" }));
  for (const [key, [before, after]] of Object.entries(out)) { assert.ok(before && after && before !== after, key); assert.doesNotMatch(after, /certified|only implementation/i, key); }
});

test("the look at the public site finds what is missing", async () => {
  const page = (text = "", headers = {}, status = 200) => ({ status, headers: new Headers(headers), text });
  assert.ok((await live(async () => page())).every((r) => r[0]));
  const bad = await live(async (p) => (p === "/" ? page("", { "x-robots-tag": "noindex" }) : p === "/legal" ? page('<mark data-fill="nif">') : p.startsWith("/_vercel") ? page("", {}, 404) : page()));
  assert.equal(bad.filter((r) => !r[0]).length, 3);
});
