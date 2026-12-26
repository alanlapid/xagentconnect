// The whole example with a software passkey: npm test.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startAll } from "../run.mjs";
import { client, createOrchestrator } from "../orchestrator.mjs";
import { browser } from "../../../provider-kit/test/person.mjs";

const until = async (what, fn) => { for (let n = 0; n < 200; n++) { const v = await fn(); if (v) return v; await new Promise(done => setTimeout(done, 50)); } assert.fail(`never: ${what}`); };

test("an orchestrator with several agents: prepared, parked over a restart, approved by the person, and another agent is told", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-multi-")), file = join(dir, "parked.json"), lines = [];
  const all = await startAll({ port: 0, shopPort: 0, apiPort: 0, eventsPort: 0, anaPort: 0, file, log: l => lines.push(l) }), { dev, shopUrl: S } = all, me = browser(), P = dev.browserOrigin;
  try {
    await me.submit(await me.go(`${P}/account/setup`), { change: { code: dev.code } });
    const home = await me.submit(await me.submit(await me.go(`${S}/`), { change: { handle: "you@provider.test" } })); assert.match(home.text, /Connected to <b>you@provider\.test/);
    const [c] = await dev.provider.connections.list("owner"); await until("actions", async () => (await dev.provider.actions.tools("owner", c.id)).length);

    // Outside its key: the shop offers cancel_order, this agent was not given it.
    assert.match((await me.submit(await me.go(`${P}/ask`), { change: { instruction: "Cancel order A-100, please", site: c.id } })).text, /Your agents have it/);
    await until("the refusal", () => lines.some(l => l === "orders: not prepared (not_prepared)")); assert.deepEqual(await dev.provider.actions.list("owner"), []);

    await me.submit(await me.go(`${P}/ask`), { change: { instruction: "Hold order A-101, please", site: c.id } });
    const [id] = await until("parked", () => { const p = Object.keys(all.orchestrator.parked()); return p.length && p; });
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")).parked), [id], "on disk too"); assert.deepEqual(all.ana.received(), [], "nothing before the approval");
    const again = createOrchestrator({ api: all.api, keys: all.keys, file, log: () => {} }); await again.sweep(); assert.deepEqual(Object.keys(again.parked()), [id], "another process finds it, still waiting");

    const page = await me.go(`${P}/connections/proposals/${id}`); assert.match(page.text, /Prepared by your agent orders/);
    await me.submit(page); await until("the message to Ana's agent", () => all.sent.length); await until("nothing parked", () => !Object.keys(all.orchestrator.parked()).length);
    assert.match(all.ana.received()[0], /^I am the AI assistant of the demo user\./); assert.deepEqual(await all.courier.replies(all.sent[0]), []);
    all.ana.approve(all.sent[0].id, "Yes, thank you"); assert.deepEqual(await all.courier.replies(all.sent[0]), [{ untrustedText: "Yes, thank you" }]);

    // A message of the shop: the other agent drafts, the person decides.
    await me.submit(await me.go(`${S}/`), { form: "/message", change: { text: "Is the address right?" } });
    const [m] = await until("a message", async () => { const l = await dev.provider.messages.list("owner"); return l.length && l; });
    await until("a draft", async () => /drafted by your agent/.test((await me.go(`${P}/connections/messages/${m.id}`)).text)); assert.equal((await dev.provider.messages.list("owner"))[0].replies, 0);
    await assert.rejects(client(all.api, all.keys.replies)("GET", "/v1/messages"), { code: "not_allowed" });
  } finally { await all.close(); rmSync(dir, { recursive: true }); }
});
