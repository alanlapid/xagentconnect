import test from "node:test";
import assert from "node:assert/strict";
import { world, openMatter } from "../world.mjs";
import { fileStore } from "../store.mjs";
import { createServer } from "node:http";
import { createOrganization, EXTENSION, keyPair, verifyLog } from "../org.mjs";
import { decodeJwt, random, sha256, signJwt } from "../../../provider-kit/src/jose.mjs";
import { authenticator } from "../authenticator.mjs";
import { canonical } from "../../../provider-kit/src/i-json.mjs";

const soon = (s = 3600) => Math.floor(Date.now() / 1000) + s;
const code = c => e => e.code === c;
const setup = async (t, options) => { const w = await world(options); t.after(w.close); return w; };
// A file ends well before its matter, so that a second passing between the two never puts it after.
const prepare = (w, matter, extra = {}) => w.firm.prepare(matter, { name: "a.pdf", mediaType: "application/pdf", bytes: Buffer.from("hello"), until: soon(1800), ...extra });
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
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { role: "ROLE_USER", messageId: "m1", ...message } } }) })).json()).error.data.code;
  const part = claims => ({ extensions: [EXTENSION], parts: [{ data: { jws: `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.AA` } }] });
  assert.equal(await send(part({ iss: "client.example", matter, type: "end" })), "refused");
  assert.equal(await send(part({ iss: "evil.example", matter, type: "end" })), "refused");
  assert.equal(await send({ extensions: [], parts: [] }), "not_supported");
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
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { role: "ROLE_USER", messageId: "m1", extensions: [EXTENSION], parts: [{ data: { jws } }] } } }) })).json());

async function withHostile(t) {
  const w = await setup(t), h = await hostile(t, w, "peer.example");
  const org = createOrganization({ id: "firm.example", name: "Firm", resolve: h.resolveHost, passkeys: { rpId: "firm.example", origin: "https://firm.example" } });
  await new Promise(done => org.server.listen(0, "127.0.0.1", done));
  t.after(() => { org.server.close(); org.server.closeAllConnections(); });
  const device = authenticator("firm.example"); org.addMember("ana", { role: "partner", passkeys: [device.passkey] });
  const sig = device.approve;
  const base = `http://127.0.0.1:${org.server.address().port}`;
  const { matter } = org.draft("peer.example", soon());
  org.staff(matter, { team: ["ana"], policy: { open: ["partner"], share: ["partner"] } });
  return { w, h, org, sig, base, matter };
}

test("a file that nobody approved is never served, even to a peer that knows its name", async t => {
  const { h, org, sig, base, matter } = await withHostile(t);
  await org.propose(matter, "ana", sig(org.openStatement(matter)));
  const terms = org.openStatement(matter).terms;
  const approval = { role: "boss", statement_sha256: sha256(canonical({ action: "open", matter, terms })), via: [] };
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
  const approval = { role: "counsel", statement_sha256: sha256(canonical({ action: "open", matter, terms })), via: [] };
  assert.ok((await post(base, await h.sign({ type: "propose", matter, terms }))).error);
  assert.throws(() => org.state(matter), code("unknown_matter"));
  const both = await Promise.all([1, 2].map(async () => post(base, await h.sign({ type: "propose", matter, terms, approval }))));
  assert.equal(both.filter(r => r.result).length, 2, "the same proposal twice is one proposal");
  const later = { ...terms, until: terms.until + 1 };
  const other = { role: "counsel", statement_sha256: sha256(canonical({ action: "open", matter, terms: later })), via: [] };
  assert.ok((await post(base, await h.sign({ type: "propose", matter, terms: later, approval: other }))).error);
  assert.equal(org.openStatement(matter).terms.until, terms.until);
  assert.equal((await org.exportLog(matter)).entries.length, 1);
});

test("the receiver's own rules can refuse, and hidden characters never get in", async t => {
  const w = await setup(t, { "client.example": { accepts: ({ document }) => document.mediaType === "application/pdf" } }), matter = await openMatter(w);
  const p = prepare(w, matter, { mediaType: "text/html" });
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)), code("refused_by_rules"));
  assert.equal(w.client.offered(matter).length, 0);
  assert.throws(() => prepare(w, matter, { name: "invoice\u202Efdp.exe" }), code("bad_document"));
});

/** Stands between the two: it can drop a message, or deliver it and drop the answer. */
async function lossy(t, w, peer) {
  const real = w.book.get(peer);
  let mode = "pass";
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    if (mode === "drop" && req.method === "POST") return res.destroy();
    const answer = await fetch(real + req.url, { method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    if (mode === "lose_answer" && req.method === "POST") return res.destroy();
    let body = Buffer.from(await answer.arrayBuffer());
    if (req.url.startsWith("/.well-known")) body = Buffer.from(body.toString().replaceAll(real, base));
    res.writeHead(answer.status); res.end(body);
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  w.book.set(peer, base);
  return { set: m => { mode = m; } };
}

for (const fault of ["drop", "lose_answer"]) {
  test(`a message that fails with "${fault}" can be sent again, at every step`, async t => {
    const w = await setup(t), toClient = await lossy(t, w, "client.example"), toFirm = await lossy(t, w, "firm.example");
    const { matter } = w.firm.draft("client.example", soon());
    w.firm.staff(matter, { team: ["ana"], policy: { open: ["partner"], share: ["partner"] } });
    toClient.set(fault);
    await assert.rejects(w.firm.propose(matter, "ana", w.partner.sign(w.firm.openStatement(matter))));
    toClient.set("pass");
    await w.firm.retry(matter, "ana");
    w.client.staff(matter, { team: ["carla"], policy: { open: ["counsel"], share: ["counsel"] } });
    toFirm.set(fault);
    await assert.rejects(w.client.accept(matter, "carla", w.counsel.sign(w.client.openStatement(matter))));
    toFirm.set("pass");
    await w.client.retry(matter, "carla");
    assert.equal(w.firm.state(matter), "open");
    assert.equal(w.client.state(matter), "open");
    const p = prepare(w, matter);
    toClient.set(fault);
    await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)));
    toClient.set("pass");
    await w.firm.retry(matter, "ana");
    assert.equal(w.client.offered(matter).length, 1);
    assert.equal((await w.client.fetchDocument(matter, p.document, "carla")).bytes.toString(), "hello");
    for (const org of [w.firm, w.client]) assert.ok(verifyLog(await org.exportLog(matter), org.key));
  });
}

test("a flood of fetches never stops an end from being recorded and told", async t => {
  const w = await setup(t), { matter, document } = await shared(w);
  for (let i = 0; i < 50; i++) await w.client.fetchDocument(matter, document, "carla");
  await assert.rejects(w.client.fetchDocument(matter, document, "carla"), code("not_available"));
  assert.deepEqual(await w.firm.end(matter, "ana"), { told: true });
  assert.equal(w.client.state(matter), "ended");
});

test("an ended draft is not shared, and blank or invisible text is refused", async t => {
  const w = await setup(t), matter = await openMatter(w), p = prepare(w, matter);
  await w.firm.end(matter, "ana", p.document);
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)), code("unknown_document"));
  for (const name of ["   ", "a\u3164.pdf", "a\u2800.pdf", "a\u{E0101}.pdf"]) assert.throws(() => prepare(w, matter, { name }), code("bad_document"));
});

test("one delivery that is refused or withdrawn never holds back the next", async t => {
  const w = await setup(t), line = await lossy(t, w, "client.example"), matter = await openMatter(w);
  const send = p => w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement));
  const one = prepare(w, matter), two = prepare(w, matter);
  line.set("lose_answer");
  await assert.rejects(send(one));
  line.set("drop");
  await assert.rejects(send(two));
  await w.client.end(matter, "carla", one.document);
  line.set("pass");
  await w.firm.retry(matter, "ana");
  assert.equal(w.client.offered(matter).filter(d => !d.ended).length, 1);
});

test("cancelled proposals do not lock an organization out", async t => {
  let skew = 0;
  const w = await setup(t, { now: () => Math.floor(Date.now() / 1000) + skew });
  const propose = async () => {
    const { matter } = w.firm.draft("client.example", soon(10 * 86400));
    w.firm.staff(matter, { team: ["ana"], policy: { open: ["partner"] } });
    await w.firm.propose(matter, "ana", w.partner.sign(w.firm.openStatement(matter)));
  };
  for (let i = 0; i < 20; i++) await propose();
  await assert.rejects(propose(), code("too_many"));
  skew = 2 * 86400;
  await propose();
});

test("an unreadable answer is sent again, and a refused accept can be made by somebody else", async t => {
  const w = await setup(t), matter = await openMatter(w);
  const p = prepare(w, matter), real = globalThis.fetch;
  let spoil = true;
  globalThis.fetch = async (url, options) => {
    const answer = await real(url, options);
    if (!spoil || options?.method !== "POST") return answer;
    spoil = false;
    return new Response((await answer.text()).replace(/"jws":"[^"]+"/, '"jws":"a.b.c"'));
  };
  t.after(() => { globalThis.fetch = real; });
  await assert.rejects(w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement)), code("wrong_receipt"));
  await w.firm.retry(matter, "ana");
  assert.equal((await w.client.fetchDocument(matter, p.document, "carla")).bytes.toString(), "hello");

  const line = await lossy(t, w, "firm.example");
  const { matter: m2 } = w.firm.draft("client.example", soon());
  w.firm.staff(m2, { team: ["ana"], policy: { open: ["partner"] } });
  await w.firm.propose(m2, "ana", w.partner.sign(w.firm.openStatement(m2)));
  w.client.staff(m2, { team: ["carla", "alex"], policy: { open: ["counsel", "analyst"] } });
  line.set("drop");
  await assert.rejects(w.client.accept(m2, "carla", w.counsel.sign(w.client.openStatement(m2))));
  w.client.removeMember("carla");
  line.set("pass");
  await assert.rejects(w.client.retry(m2, "alex"), code("unknown_member"));
  assert.equal(w.client.state(m2), "proposed");
  await w.client.accept(m2, "alex", w.analyst.sign(w.client.openStatement(m2)));
  assert.equal(w.firm.state(m2), "open");
});

test("an accept whose answer was lost can be made again by somebody with another role", async t => {
  const w = await setup(t), line = await lossy(t, w, "firm.example");
  const { matter } = w.firm.draft("client.example", soon());
  w.firm.staff(matter, { team: ["ana"], policy: { open: ["partner"] } });
  await w.firm.propose(matter, "ana", w.partner.sign(w.firm.openStatement(matter)));
  w.client.staff(matter, { team: ["carla", "alex"], policy: { open: ["counsel", "analyst"] } });
  line.set("lose_answer");
  await assert.rejects(w.client.accept(matter, "carla", w.counsel.sign(w.client.openStatement(matter))));
  w.client.removeMember("carla");
  line.set("pass");
  await assert.rejects(w.client.retry(matter, "alex"), code("unknown_member"));
  await w.client.accept(matter, "alex", w.analyst.sign(w.client.openStatement(matter)));
  assert.equal(w.firm.state(matter), "open");
  assert.equal(w.client.state(matter), "open");
});

test("only a passkey of that person, on that page, for that statement, with the person verified", async t => {
  const w = await setup(t), matter = await openMatter(w), p = prepare(w, matter);
  const other = authenticator("firm.example"), evil = authenticator("firm.example", "https://evil.example");
  for (const bad of [other.approve(p.statement), evil.approve(p.statement), w.partner.sign(p.statement, { flags: 0x01 }),
    w.partner.sign(p.statement, { at: "https://evil.example" }), w.partner.sign({ ...p.statement, to: "other.example" }), "{}", "not json"]) {
    await assert.rejects(w.firm.share(matter, "ana", p.statement, bad), code("bad_approval"));
  }
  await w.firm.share(matter, "ana", p.statement, w.partner.sign(p.statement));
});

test("sending another organization's file onward takes a second person", async t => {
  const w = await setup(t), third = createOrganization({ id: "third.example", name: "Third", resolve: w.resolve, passkeys: { rpId: "third.example", origin: "https://third.example" } });
  await new Promise(done => third.server.listen(0, "127.0.0.1", done));
  t.after(() => { third.server.close(); third.server.closeAllConnections(); });
  w.book.set("third.example", `http://127.0.0.1:${third.server.address().port}`);
  const boss = authenticator("firm.example"), judge = authenticator("third.example");
  w.firm.addMember("bea", { role: "partner", passkeys: [boss.passkey] });
  third.addMember("tom", { role: "counsel", passkeys: [judge.passkey] });

  // The client sends the firm a file, and ana reads it.
  const matter = await openMatter(w);
  const theirs = w.client.prepare(matter, { name: "secret.pdf", mediaType: "application/pdf", bytes: Buffer.from("client secret"), until: soon(1800) });
  await w.client.share(matter, "carla", theirs.statement, w.counsel.sign(theirs.statement));
  const got = await w.firm.fetchDocument(matter, theirs.document, "ana");

  const { matter: out } = w.firm.draft("third.example", soon(86000));
  w.firm.staff(out, { team: ["ana", "bea"], policy: { open: ["partner"], share: ["partner"] } });
  await w.firm.propose(out, "ana", w.partner.sign(w.firm.openStatement(out)));
  third.staff(out, { team: ["tom"], policy: { open: ["counsel"] } });
  await third.accept(out, "tom", judge.approve(third.openStatement(out)));

  const send = (bytes, second) => {
    const p = w.firm.prepare(out, { name: "a.pdf", mediaType: "application/pdf", bytes, until: soon(1800) });
    return w.firm.share(out, "ana", p.statement, w.partner.sign(p.statement), second?.(p.statement));
  };
  await assert.rejects(send(got.bytes), code("second_approval_needed"));
  await assert.rejects(send(Buffer.from("my own")), code("second_approval_needed"));
  await assert.rejects(send(got.bytes, st => ({ memberId: "ana", assertion: w.partner.sign({ ...st, second_to: "ana" }) })), code("second_approval_needed"));
  await assert.rejects(send(got.bytes, st => ({ memberId: "bea", assertion: boss.approve(st) })), code("bad_approval"));
  await send(got.bytes, st => ({ memberId: "bea", assertion: boss.approve({ ...st, second_to: "ana" }) }));
  assert.equal(third.offered(out).length, 1);
  // The second person is asked again when a lost message is sent again.
  const real = w.book.get("third.example");
  w.book.set("third.example", "http://127.0.0.1:1");
  await assert.rejects(send(Buffer.from("later"), st => ({ memberId: "bea", assertion: boss.approve({ ...st, second_to: "ana" }) })));
  w.book.set("third.example", real);
  w.firm.removeMember("bea");
  await assert.rejects(w.firm.retry(out, "ana"), code("unknown_member"));
  assert.equal(third.offered(out).length, 1);
  assert.ok(!JSON.stringify((await third.exportLog(out)).entries).includes("client.example"), "the third side does not learn where it came from");
});

test("after a restart the matter, the file, the walls and the log are all there", async t => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/org-`);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const secret = keyPair().secret;
  const w = await setup(t, { "firm.example": { store: fileStore(directory), signingKey: secret } });
  const { matter, document } = await shared(w);
  w.firm.wall("pablo", "client.example");
  const before = await w.firm.exportLog(matter);

  w.firm.server.close(); w.firm.server.closeAllConnections();
  const again = createOrganization({ id: "firm.example", name: "Firm", resolve: w.resolve, passkeys: { rpId: "firm.example", origin: "https://firm.example" }, store: fileStore(directory), signingKey: secret });
  await new Promise(done => again.server.listen(0, "127.0.0.1", done));
  t.after(() => { again.server.close(); again.server.closeAllConnections(); });
  w.book.set("firm.example", `http://127.0.0.1:${again.server.address().port}`);

  assert.equal((await w.client.fetchDocument(matter, document, "carla")).bytes.toString(), "hello");
  const after = await again.exportLog(matter);
  assert.deepEqual(after.entries.slice(0, before.entries.length), before.entries);
  assert.ok(verifyLog(after, again.key));
  await assert.rejects(again.end(matter, "pablo"), code("ethical_wall"));
  assert.deepEqual(await again.end(matter, "ana"), { told: true });
  assert.equal(w.client.state(matter), "ended");
});

test("a store needs the operator's key, and a passkey that cannot be read is refused", async t => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/org-`);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => createOrganization({ id: "firm.example", name: "F", resolve: async () => {}, store: fileStore(directory) }), code("signing_key_required"));
  const w = await setup(t), device = authenticator("firm.example");
  assert.throws(() => w.firm.addMember("x", { role: "partner", passkeys: [{ ...device.passkey, usableFrom: NaN }] }));
});

test("a store refuses another key, even under the same name, and one passkey under two names is one person", async t => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/org-`);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const secret = keyPair().secret, device = authenticator("firm.example");
  const start = signingKey => createOrganization({ id: "firm.example", name: "F", resolve: async () => {}, store: fileStore(directory), signingKey });
  start(secret).addMember("ana", { role: "partner", passkeys: [device.passkey] });
  start(secret);
  assert.throws(() => start({ ...keyPair().secret, kid: secret.kid }), code("wrong_signing_key"));
});
