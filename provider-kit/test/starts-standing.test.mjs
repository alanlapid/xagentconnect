// A standing permission (proposal 0002) and a start permission (0005) on one connection: the first answers messages, and
// nothing that an agent of the owner asks for goes out because of it (0005, case 10).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { FLAGS } from "../src/standing-rules.mjs";
import { MINUTE, world } from "./starts-world.mjs";

const FINE = { topic: "opening_hours", ...Object.fromEntries(FLAGS.map(f => [f, false])) };

test("with a standing permission that answers on its own, what an agent asks for still waits for the owner", async () => {
  const w = world({ accepts: { agent_standing_replies: "accepted" }, standing: { version: "0.2", topics: { opening_hours: "Asks when the business is open" }, classify: async () => FINE } }), { c, agent } = await w.ready(), at = `/connections/standing/${c.id}`;
  const home = await w.go("/connections/"), review = await w.go(`${at}/review`, { form: { csrf: w.fields(home.html).csrf ?? w.fields((await w.go(at)).html).csrf, topic1: "opening_hours", text1: "Monday to Friday, 9:00 to 18:00.", days: "7", hours: "8", per_hour: "5", per_run: "40", total: "200" } });
  assert.equal((await w.go(`${at}/sign`, { form: w.signed(review.html) })).status, 303); const run = new RegExp(`action="${at}/start">(.*?)</form>`, "s").exec((await w.go(at)).html); await w.go(`${at}/start`, { form: w.fields(run[1]) });
  const rpc = async (method, params) => JSON.parse((await w.provider.fetch(new Request("https://agents.test/agents/ana@agents.test/a2a", { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", authorization: `Bearer ${c.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), { ip: "192.0.2.1" }).then(r => r.text())));
  const question = (await rpc("SendMessage", { message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text: "When are you open?" }] } })).result.task.id; await w.tick();
  const { id } = await w.ask(agent); for (let i = 0; i < 5; i++) await w.tick(MINUTE);
  const answered = (await rpc("GetTask", { id: question })).result; assert.equal(answered.artifacts?.[0].metadata.agent_approval.approver, "agent", "the standing permission works");
  assert.equal(await w.status(agent, id), "pending"); assert.equal(w.shop.calls.length, 0); assert.equal(w.shop.runs.length, 0);
  await w.approve(id); await w.tick(); assert.equal(w.shop.runs.length, 1, "only the owner's passkey sends it");
});
