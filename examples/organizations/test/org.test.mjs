import test from "node:test";
import assert from "node:assert/strict";
import { world, openMatter } from "../world.mjs";
import { createServer } from "node:http";
import { createOrganization, EXTENSION, keyPair, verifyLog } from "../org.mjs";
import { decodeJwt, random, signJwt } from "../../../provider-kit/src/jose.mjs";
import { canonical } from "../../../provider-kit/src/i-json.mjs";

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
  const send = async message => (await (await fetch(`${base}/a2a`, { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", "a2a-extensions": EXTENSION },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message } }) })).json()).error.data.code;
  const part = claims => ({ extensions: [EXTENSION], parts: [{ data: { jws: `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.AA` } }] });
  assert.equal(await send(part({ iss: "client.example", matter, type: "end" })), "refused");
  assert.equal(await send(part({ iss: "evil.example", matter, type: "end" })), "refused");
  assert.equal(await send({ parts: [] }), "not_supported");
  assert.equal((await w.client.fetchDocument(matter, document, "carla")).bytes.toString(), "hello");
});

/** An organization with real keys that speaks by hand: what a hostile peer can do. */
async function hostile(t, w, host) {
  const key = keyPair(), jwks = [key.jwk];
  let hold = () => {};
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const claims = decodeJwt(JSON.parse(Buffer.concat(chunks)).params.message.parts[0].data.jws).claims;
    await hold(claims);
    const jws = await sign({ type: "receipt", answers: claims.jti, matter: claims.matter, state: { propose: "proposed", accept: "open", share: "received", end: "ended" }[claims.type], sha256: claims.document?.sha256 });
    res.end(JSON.stringify({ result: { message: { parts: [{ data: { jws } }] } } }));
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const resolveHost = async id => id === host ? { url: `${base}/a2a`, keys: jwks } : w.resolve(id);
  const sign = claims => signJwt({ kid: key.jwk.kid, sign: key.sign }, "agent-organization+jwt",
    { iss: host, aud: "firm.example", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60, jti: random(16), ...claims });
  return { sign, resolveHost, onSend: f => { hold = f; } };
}
const post = async (base, jws) => (await (await fetch(`${base}/a2a`, { method: "POST",
  headers: { "content-type": "application/json", "a2a-version": "1.0", "a2a-extensions": EXTENSION },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { extensions: [EXTENSION], parts: [{ data: { jws } }] } } }) })).json());

async function withHostile(t) {
  const w = await setup(t), h = await hostile(t, w, "peer.example");
  const org = createOrganization({ id: "firm.example", name: "Firm", resolve: h.resolveHost });
  await new Promise(done => org.server.listen(0, "127.0.0.1", done));
  t.after(() => { org.server.close(); org.server.closeAllConnections(); });
  const partner = keyPair(); org.addMember("ana", { role: "partner", jwk: partner.jwk });
  const sig = s => partner.sign(Buffer.from(`xac-org-approval-v1\n${canonical(s)}`)).toString("base64url");
  const base = `http://127.0.0.1:${org.server.address().port}`;
  const { matter } = org.draft("peer.example", soon());
  org.staff(matter, { team: ["ana"], policy: { open: ["partner"], share: ["partner"] } });
  return { w, h, org, sig, base, matter };
}

test("a file that nobody approved is never served, even to a peer that knows its name", async t => {
  const { h, org, sig, base, matter } = await withHostile(t);
  await org.propose(matter, "ana", sig(org.openStatement(matter)));
  const terms = org.openStatement(matter).terms;
  const approval = { role: "boss", statement_sha256: "a".repeat(43), via: [] };
  assert.ok((await post(base, await h.sign({ type: "accept", matter, terms, approval }))).result);
  const p = org.prepare(matter, { name: "a.pdf", mediaType: "application/pdf", bytes: Buffer.from("secret"), until: soon(60) });
  const proof = await h.sign({ type: "fetch", matter, document: p.document });
  assert.equal((await fetch(`${base}/documents/${matter}/${p.document}`, { headers: { authorization: `Bearer ${proof}` } })).status, 403);
});

test("a matter ended while the peer delays its answer stays ended", async t => {
  const { h, org, sig, base, matter } = await withHostile(t);
  h.onSend(async c => { if (c.type === "propose") await post(base, await h.sign({ type: "end", matter })); });
  await org.propose(matter, "ana", sig(org.openStatement(matter)));
  assert.equal(org.state(matter), "ended");
});

test("a second proposal never replaces a matter, and a bad one changes nothing", async t => {
  const { h, org, base } = await withHostile(t);
  const terms = { from: "peer.example", to: "firm.example", until: soon() }, matter = random(16);
  const approval = { role: "counsel", statement_sha256: "a".repeat(43), via: [] };
  assert.ok((await post(base, await h.sign({ type: "propose", matter, terms }))).error);
  assert.throws(() => org.state(matter), code("unknown_matter"));
  const both = await Promise.all([1, 2].map(async () => post(base, await h.sign({ type: "propose", matter, terms, approval }))));
  assert.equal(both.filter(r => r.result).length, 1);
  assert.equal((await org.exportLog(matter)).entries.length, 1);
});

test("the receiver's own rules can refuse, and hidden characters never get in", async t => {
  const w = await setup(t), matter = await openMatter(w);
  w.client.staff(matter, { team: ["carla"], policy: {}, accepts: ({ document }) => document.mediaType === "application/pdf" });
  const p = prepare(w, matter, { mediaType: "text/html" });
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)), code("refused_by_rules"));
  assert.equal(w.client.offered(matter).length, 0);
  assert.throws(() => prepare(w, matter, { name: "invoice\u202Efdp.exe" }), code("bad_document"));
});
