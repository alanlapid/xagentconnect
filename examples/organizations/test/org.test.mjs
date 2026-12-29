import test from "node:test";
import assert from "node:assert/strict";
import { world, openMatter } from "../world.mjs";
import { EXTENSION, verifyLog } from "../org.mjs";

const soon = (s = 3600) => Math.floor(Date.now() / 1000) + s;
const code = c => e => e.code === c;
const setup = async (t, options) => { const w = await world(options); t.after(w.close); return w; };
const prepare = (w, matter, extra = {}) => w.firm.prepare(matter, { name: "a.pdf", mediaType: "application/pdf", bytes: Buffer.from("hello"), until: soon(), ...extra });
async function shared(w) {
  const matter = await openMatter(w), p = prepare(w, matter);
  await w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement));
  return { matter, ...p };
}

test("a document goes across and both logs verify", async t => {
  const w = await setup(t), { matter, document } = await shared(w);
  assert.equal((await w.client.fetchDocument(matter, document, "alex")).bytes.toString(), "hello");
  for (const org of [w.firm, w.client]) {
    const log = await org.exportLog(matter);
    assert.ok(verifyLog(log, org.key));
    const changed = structuredClone(log); changed.entries[0].event = "other";
    assert.ok(!verifyLog(changed, org.key));
    const cut = structuredClone(log); cut.entries.pop();
    assert.ok(!verifyLog(cut, org.key));
  }
  const theirs = JSON.stringify((await w.client.exportLog(matter)).entries);
  assert.ok(!theirs.includes("ana") && !theirs.includes("pablo"), "the other side learns roles, not people");
});

test("who may approve: role, team, wall, removal", async t => {
  const w = await setup(t), matter = await openMatter(w), p = prepare(w, matter);
  await assert.rejects(w.firm.share(matter, "pablo", p.statement, w.paralegal.sign(p.statement)), code("role_not_allowed"));
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.paralegal.sign(p.statement)), code("bad_approval"));
  w.firm.wall("ana", "client.example");
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)), code("ethical_wall"));
  const other = await setup(t), m2 = await openMatter(other), p2 = prepare(other, m2);
  other.firm.removeMember("ana");
  await assert.rejects(other.firm.share(m2, "ana", p2.statement, other.partner.sign(p2.statement)), code("unknown_member"));
  other.client.staff(m2, { team: ["carla"], policy: {} });
  await assert.rejects(other.client.fetchDocument(m2, p2.document, "alex"), code("not_on_matter"));
});

test("an approval covers one exact file, once", async t => {
  const w = await setup(t), matter = await openMatter(w), p = prepare(w, matter), signature = w.partner.sign(p.statement);
  const changed = structuredClone(p.statement); changed.document.until += 1;
  await assert.rejects(w.firm.share(matter, "ana", changed, signature), code("statement_changed"));
  await w.firm.share(matter, "ana", p.statement, signature);
  await assert.rejects(w.firm.share(matter, "ana", p.statement, signature), code("unknown_document"));
});

test("nothing is served before approval, after an end, or after expiry", async t => {
  let skew = 0;
  const w = await setup(t, { now: () => Math.floor(Date.now() / 1000) + skew });
  const { matter, document } = await shared(w);
  await w.client.end(matter, "carla");
  assert.equal(w.firm.state(matter), "ended");
  await assert.rejects(w.client.fetchDocument(matter, document, "carla"), code("not_available"));
  const m2 = await openMatter(w), p = prepare(w, m2);
  await assert.rejects(w.client.fetchDocument(m2, p.document, "carla"), code("not_available"));
  await w.firm.share(m2, "ana", p.statement, w.partner.sign(p.statement));
  skew = 7200;
  await assert.rejects(w.client.fetchDocument(m2, p.document, "carla"), code("not_available"));
});

test("if the peer is not told of an end, the owner still stops serving", async t => {
  const w = await setup(t), { matter, document } = await shared(w);
  const base = w.book.get("client.example");
  w.book.set("client.example", "http://127.0.0.1:1");
  assert.deepEqual(await w.firm.end(matter, "ana", document), { told: false });
  w.book.set("client.example", base);
  await assert.rejects(w.client.fetchDocument(matter, document, "carla"), code("not_available"));
});

test("a stranger gets nothing", async t => {
  const w = await setup(t), { matter, document } = await shared(w);
  const base = w.book.get("firm.example");
  assert.equal((await fetch(`${base}/documents/${matter}/${document}`)).status, 403);
  const send = async message => (await (await fetch(`${base}/a2a`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message } }) })).json()).error.data.code;
  const part = claims => ({ extensions: [EXTENSION], parts: [{ data: { jws: `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.AA` } }] });
  assert.equal(await send(part({ iss: "client.example", matter, type: "end" })), "bad_signature");
  assert.equal(await send(part({ iss: "evil.example", matter, type: "end" })), "unknown_matter");
  assert.equal(await send({ parts: [] }), "not_supported");
  assert.equal((await w.client.fetchDocument(matter, document, "carla")).bytes.toString(), "hello");
});
