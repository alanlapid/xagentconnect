// The approval battery: against the starter kit, and against copies of the kit with one fault each, which it must find.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CHECKS, runBattery } from "../approval/battery.mjs";
import { loopback } from "../approval/local.mjs";
import { main } from "../approval/run.mjs";
import { validate } from "../lib/validate.mjs";
import { resultId } from "../lib/report.mjs";
import { adapterFor, start } from "../../provider-kit/test/approval-adapter.mjs";

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")), of = (r, s) => r.results.filter(x => x.status === s).map(x => x.id);

test("the starter kit gives the published result, the same each time", { timeout: 60_000 }, async () => {
  const r = await runBattery(start), again = await runBattery(start);
  assert.deepEqual(again, r); assert.deepEqual(validate(read("../approval/report.schema.json"), r), []);
  // No known findings. If the kit or the battery changes, evidence/approval/results.json changes with it.
  assert.deepEqual([r.verdict, of(r, "FAIL"), of(r, "ERROR"), of(r, "SKIP")], ["pass", [], [], []]);
  assert.deepEqual(of(r, "WARN"), []);
  assert.deepEqual(read("../../evidence/approval/results.json"), r);
  assert.equal(new Set(r.results.map(x => x.id)).size, CHECKS.length);
});

/** One change in the source of the kit, and the checks that must notice it. The last three are what the battery found in the kit in December 2026. */
const FAULTS = [
  ["a confirmation is not bound to its content", "index.mjs", "if (held?.content !== content(owner, purpose, binding))", "if (!held)", ["the approval of one action does not run another", "the approval of one reply does not send another text, or to another message"]],
  ["a confirmation can be used again", "index.mjs", 'const held = await store.take("challenge", sha256(String(challenge)));', 'const held = (await store.get("challenge", sha256(String(challenge))))?.value;', ["the same approval of a reply, sent again or five times at once, sends one reply"]],
  ["a changed definition is ignored", "actions.mjs", "if (!tools.some(t => t.hash === p.toolHash)) return", "if (false) return", ["an action whose definition changed after the owner saw it is not sent"]],
  ["approvals last a day", "actions.mjs", "MAX_CALL = 15 * MINUTE", "MAX_CALL = DAY", ["an approval interrupted before its call is not used after 15 minutes", "a call without an answer is not repeated after 15 minutes"]],
  ["a refusal can be undone", "actions.mjs", 'await settle(id, "pending", "rejected"); return there;', "return there;", ["an approval that arrives after the owner refused runs nothing"]],
  ["the end of a connection is not looked at", "connections.mjs", "if (!live(c) || c.grantId !== grantId) return null;", "if (!c) return null;", ["an approval that arrives after the owner ended the connection runs nothing", "ending the connection between the approval and the call stops the call", "ending the connection stops the repeats of a call"]],
  ["each repeat gets an approval_id of its own", "actions.mjs", "{ approval_id: p.approvalId }", "{ approval_id: random(18) }", ["a call whose answer was lost is repeated under the same approval, and runs once"]],
  ["a refused call is sent again", "actions.mjs", ': { final: "refused" };\n}', ": { again: true };\n}", ["a final answer ends the call"]],
  ["the 15 minutes are not looked at after the list of tools", "actions.mjs", "if (now() >= until)", "if (false)", ["a slow list of tools does not carry the first call past 15 minutes"]],
  ["a repeat does not look at the definition", "actions.mjs", "if (!tools.some(t => t.hash === p.toolHash)) return", "if (!p.attempts && !tools.some(t => t.hash === p.toolHash)) return", ["an action whose definition changes while a call that was not run waits to be repeated is not sent again"]],
  ["a refused reply can still be sent", "inbox.mjs", "refusals: (t.refusals ?? 0) + 1", "refusals: 0", ["an approval that arrives after the owner chose not to send sends nothing"]],
];
for (const [fault, file, from, to, names] of FAULTS) test(`the battery finds the fault: ${fault}`, { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-fault-"));
  try {
    cpSync(fileURLToPath(new URL("../../provider-kit/src", import.meta.url)), dir, { recursive: true }); writeFileSync(join(dir, "package.json"), '{"type":"module"}');
    const path = join(dir, file), text = readFileSync(path, "utf8"); assert.ok(text.includes(from), `the kit no longer says: ${from}`); writeFileSync(path, text.replace(from, () => to));
    const wanted = names.map(n => CHECKS.find(c => c[2] === n)).map(([, section, name]) => resultId(section, name));
    const r = await runBattery(adapterFor(await import(pathToFileURL(join(dir, "index.mjs")))), { only: id => wanted.includes(id) });
    assert.deepEqual([...of(r, "FAIL"), ...of(r, "WARN")].sort(), wanted.sort(), JSON.stringify(r.results, null, 1)); assert.equal(r.verdict, of(r, "FAIL").length ? "fail" : "incomplete"); // only part of it ran
  } finally { rmSync(dir, { recursive: true }); }
});

test("a part that the adapter does not offer is skipped, and that is never a pass", { timeout: 60_000 }, async () => {
  const r = await runBattery(async x => { const { propose, move, ...rest } = await start(x); return rest; });
  assert.equal(r.verdict, "incomplete"); assert.deepEqual([of(r, "FAIL"), of(r, "ERROR")], [[], []]); assert.ok(of(r, "SKIP").length > 20); assert.match(r.statement, /not a pass/);
  const broken = await runBattery(async () => { throw new Error("no provider"); }); assert.deepEqual([broken.verdict, broken.counts.pass, broken.counts.error], ["incomplete", 0, 2]);
});

test("nothing leaves this machine", { timeout: 60_000 }, async () => {
  for (const url of ["https://provider.example", "http://provider.example", "http://10.0.0.1", "http://localhost.example", "http://localhost@provider.example", "https://localhost"]) assert.throws(() => loopback(url), /only to/, url);
  for (const url of ["http://localhost:4000", "http://127.0.0.1:4000", "http://agents.localhost:4000"]) assert.ok(loopback(url));
  const r = await runBattery(async x => ({ ...await start(x), origin: "https://provider.example" })); assert.equal(r.verdict, "incomplete"); assert.equal(r.counts.pass, 0); assert.match(r.results[0].detail, /refusing https:\/\/provider\.example/);
});

test("the command: usage and exit status", { timeout: 60_000 }, async () => {
  const { log, error } = console, lines = []; console.log = l => lines.push(l); console.error = () => {};
  try {
    assert.deepEqual([await main([]), await main(["--adapter", "missing.mjs"]), await main(["--url", "x"])], [2, 2, 2]); lines.length = 0;
    assert.equal(await main(["--adapter", fileURLToPath(new URL("../../provider-kit/test/approval-adapter.mjs", import.meta.url)), "--json"]), 0);
  } finally { Object.assign(console, { log, error }); }
  assert.equal(JSON.parse(lines.join("\n")).report, "xagentconnect-approval-battery");
});
