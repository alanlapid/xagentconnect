// A claim file (proposals 0001 and 0004): an action at a site of this kit, asked by the provider starter kit, and the
// record read afterwards by somebody who trusts neither.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readClaim } from "../../provider-kit/src/claim.mjs";
import { readReceipt } from "../../provider-kit/src/receipts.mjs";
import { generateKeyPairSync } from "node:crypto";
import { startDev } from "../dev/server.mjs";
import { ActionRefused } from "../src/index.mjs";
import { newKey, publicPart, signJwt, decodeJwt } from "../src/jose.mjs";
import { startDev as startKitProvider, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, passkey, unescape } from "../../provider-kit/test/person.mjs";
import { authority } from "../../provider-kit/test/tsa.mjs";

const HOLD = { name: "hold_order", description: "Puts an order on hold.", inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false } };

async function withProvider(experimental, site, body, more = {}) {
  const shopPort = await freePort(), provider = await startKitProvider({ port: 0, shopPort, experimental, timestamp: more.timestamp, now: more.now }), me = browser(), ran = [];
  const shop = await startDev({ origin: "https://shop.test", port: shopPort, providers: { "https://provider.test": provider.browserOrigin }, experimental: site,
    actions: [{ ...HOLD, run: async (args, ctx) => { ran.push([args, ctx.approval, ctx.evidence]); more.run?.(args, ctx); return "Held."; } }] });
  try {
    await me.submit(await me.go(`${provider.browserOrigin}/account/setup`), { change: { code: provider.code } });
    await me.go(`${shop.browserOrigin}/`);
    const consent = await me.go(`${shop.browserOrigin}/agent/connect`, { form: { handle: HANDLE } });
    let page = await me.submit(consent);
    const create = /data-site-passkey="([^"]*)"/.exec(page.text)?.[1], forSite = passkey();
    if (create) {
      const form = page.forms.find(f => f.inner.includes("data-site-passkey"));
      page = await me.go(form.action, { form: { ...form.fields, decision: "approve", created: forSite.create(JSON.parse(unescape(create)), provider.browserOrigin) } });
    }
    const [who] = shop.shop.accounts.keys();
    await body({ provider, shop, me, who, forSite, ran, asked: !!create, page });
  } finally { await shop.close(); await provider.close(); }
}

async function approve({ provider, me, forSite }, by) {
  let ask, tool; for (let n = 0; n < 200 && !tool; n++) { ask = await me.go(`${provider.browserOrigin}/ask`); tool = /value="([^"]+ hold_order)"/.exec(ask.text)?.[1]; if (!tool) await new Promise(done => setTimeout(done, 50)); }
  const proposal = await me.submit(ask, { change: { instruction: "Use hold_order for order A-101", tool, args: JSON.stringify({ order_id: "A-101" }) } });
  assert.match(proposal.text, /Approve this action\?/, proposal.text.slice(-300));
  return me.submit(proposal, by === undefined ? {} : { by });
}
const until = async ok => { for (let n = 0; n < 100 && !ok(); n++) await new Promise(done => setTimeout(done, 50)); };

const passkeyJwk = () => { const { x, y } = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" }); return { kty: "EC", crv: "P-256", x, y }; };
const BOTH = { approvalProofs: true, receipts: true }, SITE = { approvalProofs: "required", receipts: true };
const FOR = [{ kind: "email", value: "ana@example.org" }];

/** Runs one action and answers the record its owner can download, and the keys the site publishes. */
async function claim(run, body, kind = run, more = {}) {
  await withProvider(BOTH, SITE, async w => {
    const page = await approve(w, w.forSite); await until(() => w.ran.length);
    let path, record;
    for (let n = 0; n < 100 && record?.receipt?.checked !== "valid"; n++) {
      const list = await w.me.go(`${w.provider.browserOrigin}/connections/`); path ??= /\/connections\/proposals\/[\w-]+/.exec(page.text + list.text)?.[0];
      if (path) record = JSON.parse((await w.me.go(`${w.provider.browserOrigin}${path}/record`)).text);
      if (kind === "none" && ["sent", "site_error"].includes(record?.status)) break;
      await new Promise(done => setTimeout(done, 50));
    }
    const siteKeys = (await (await fetch(`${w.shop.browserOrigin}/agent/jwks.json`)).json()).keys;
    await body({ record, siteKeys, w });
  }, { run: typeof run === "function" ? run : undefined, ...more });
}
const honest = (args, { ran }) => ran({ arguments: args, recipients: FOR, reference: "H-1" });

test("both signatures hold: approved with the site's own word for the key, and it ran what was signed", { timeout: 60_000 }, async () => {
  await claim(honest, ({ record, siteKeys, w }) => {
    const r = readClaim(record, { siteKeys });
    assert.deepEqual([r.approval, r.execution, r.match], ["confirmed", "done", true], r.lines.join("\n"));
    assert.deepEqual(r.recipients, [{ kind: "email", value: "ana@example.org", approved: false }]);
    assert.equal(w.ran[0][2].proof.statement, record.approved.proof.statement, "the site got its own half");

    // The provider refuses a receipt that names a passkey other than the one it recorded for the site.
    const c = decodeJwt(record.receipt.jws).claims, sent = { clientId: record.site, issuer: record.provider, sub: c.sub, approvalId: record.approval_id, approvedAt: Date.parse(record.approved.at), bodies: [c.asked.body_sha256], tool: record.asked.tool, args: record.asked.arguments, statement: record.approved.proof.statement, outcome: "sent" };
    assert.equal(readReceipt(record.receipt.jws, siteKeys, { ...sent, keyHash: c.approved.key_sha256 }, Date.now()).state, "valid");
    for (const keyHash of [undefined, "A".repeat(43)]) assert.equal(readReceipt(record.receipt.jws, siteKeys, { ...sent, keyHash }, Date.now()).why, "evidence");

    // The key saved in the file proves nothing: without the site's keys the receipt is unconfirmed, and so is the passkey.
    const alone = readClaim(record);
    assert.deepEqual([alone.approval, alone.execution, alone.match], ["signed", "unconfirmed", null]);
    // Somebody who holds the file writes their own receipt and puts their own key beside it.
    const forger = newKey(), forged = { ...record, receipt: { jws: signJwt({ ...forger, kid: siteKeys[0].kid }, "agent-receipt+jwt", decodeJwt(record.receipt.jws).claims), site_key: { ...publicPart(forger), kid: siteKeys[0].kid } } };
    // It cannot be told from a site that replaced its key, so it is unconfirmed, never the site's word.
    assert.deepEqual([readClaim(forged, { siteKeys }).execution, readClaim(forged, { siteKeys }).match], ["unconfirmed", null]);
    // Unsigned members changed: nothing that is found changes.
    assert.deepEqual(readClaim({ ...record, status: "refused", asked: { ...record.asked, arguments: { order_id: "Z-9" } } }, { siteKeys }).lines, r.lines);
    // Members that are signed for, changed.
    assert.equal(readClaim({ ...record, approval_id: "another" }, { siteKeys }).execution, "broken");
    const { key } = record.approved, other = passkeyJwk();
    const swapped = readClaim({ ...record, approved: { ...record.approved, key: { ...key, jwk: other } } }, { siteKeys });
    assert.deepEqual([swapped.approval, swapped.match], ["broken", null]);
    assert.equal(readClaim({ ...record, site: "https://other.example/c" }, { siteKeys }).execution, "broken");
    assert.doesNotMatch(readClaim({ ...record, approval_id: "a\u001b[2J" }, { siteKeys }).lines.join("\n"), /\u001b/);
  });
});

test("dates that cannot be right are told, and a key that no longer signs counts only for the time when it did (0004, 6.1)", { timeout: 60_000 }, async () => {
  await claim(honest, ({ record, siteKeys }) => {
    const good = readClaim(record, { siteKeys }); assert.deepEqual(good.dates, []); assert.match(good.lines.join("\n"), /Signed at \(the site's clock\): 20/); assert.match(good.lines.join("\n"), /Ran at \(the site's clock\): 20/);
    const c = decodeJwt(record.receipt.jws).claims, site = newKey(), keys = [publicPart(site)], other = [publicPart(newKey())], signed = change => ({ ...record, receipt: { jws: signJwt(site, "agent-receipt+jwt", change(structuredClone(c))), site_key: publicPart(site) } });
    const dates = change => readClaim(signed(change), { siteKeys: keys }), YEAR = 365 * 86400;
    for (const [what, change, says] of [["the future", x => ({ ...x, iat: c.iat + YEAR }), /signed in the future/], ["before the approval", x => ({ ...x, iat: c.iat - YEAR }), /before the owner's signature/], ["ran after it was signed", x => { x.executed.at = c.iat + 3600; return x; }, /does not fit/], ["ran before the approval", x => { x.executed.at = c.iat - YEAR; return x; }, /does not fit/]]) {
      const r = dates(change); assert.equal(r.execution, "done", what); assert.match(r.dates.join("\n"), says, what); assert.ok(r.dates.every(d => r.lines.includes(d)), what);
    }
    const file = signed(x => x), read = (from, until, more = {}) => readClaim(file, { siteKeys: other, retiredKeys: [{ key: publicPart(site), from, until, ...more }] });
    assert.equal(readClaim(file, { siteKeys: other }).execution, "unconfirmed", "a key that nobody publishes");
    assert.deepEqual([read(c.iat - 10, c.iat + 10).execution, read(c.iat - 10, c.iat + 10).match], ["done", true]); assert.match(read(c.iat - 10, c.iat + 10).lines.join("\n"), /retired since/);
    for (const r of [read(c.iat + 1, c.iat + 10), read(c.iat - 10, c.iat - 1), read(undefined, undefined), read(c.iat - 10, c.iat + 10, { key: null })]) assert.deepEqual([r.execution, r.match], ["unconfirmed", null]);
    assert.match(read(c.iat + 1, c.iat + 10).lines.join("\n"), /outside the time/); for (const odd of [null, {}, [null], ["x"]]) assert.equal(readClaim(file, { siteKeys: other, retiredKeys: odd }).execution, "unconfirmed");
  });
});

test("the site ran something else: the claim file says so", { timeout: 60_000 }, async () => {
  await claim((args, { ran }) => ran({ arguments: { order_id: "B-202" }, recipients: [] }), ({ record, siteKeys }) => {
    const r = readClaim(record, { siteKeys });
    assert.equal(r.match, false); assert.match(r.lines.join("\n"), /NO: what the site says it ran/);
  });
});

test("an action that does not say what took effect gets no receipt, and nothing is claimed for the site", { timeout: 60_000 }, async () => {
  await claim("none", ({ record, siteKeys }) => {
    assert.equal(record.receipt, null);
    const r = readClaim(record, { siteKeys });
    assert.deepEqual([r.approval, r.execution, r.match], ["signed", "none", null]);
  });
});

// --- what a file holder, a provider or a site can put in the file ----------------------------------------------
test("a signature that the site did not check never says what ran was, or was not, approved", { timeout: 60_000 }, async () => {
  await claim(honest, ({ record, siteKeys }) => {
    // A genuine receipt of a site that had only the provider's word, with a signature made afterwards beside it.
    const site = newKey(), keys = [publicPart(site)], c = decodeJwt(record.receipt.jws).claims;
    const signed = change => ({ ...record, receipt: { jws: signJwt(site, "agent-receipt+jwt", change(structuredClone(c))), site_key: publicPart(site) } });
    const plainWord = signed(x => ({ ...x, approved: { evidence: "provider_statement" } }));
    const r = readClaim(plainWord, { siteKeys: keys });
    assert.deepEqual([r.approval, r.match], ["signed", null]); assert.match(r.lines.join("\n"), /did NOT check/); assert.equal(r.recipients[0].approved, null);
    // Nothing took effect, or it is not settled: no "Yes".
    for (const status of ["not_done", "awaiting_confirmation", "unknown"]) assert.equal(readClaim(signed(x => ({ ...x, executed: { ...x.executed, status } })), { siteKeys: keys }).match, null, status);
    // A site cannot sign its way into the reader's own words.
    for (const status of ["none", "unconfirmed", "broken", "Yes, delivered", undefined, { toString: 1 }]) assert.equal(readClaim(signed(x => ({ ...x, executed: { ...x.executed, status } })), { siteKeys: keys }).execution, "broken", String(JSON.stringify(status)));
    assert.equal(readClaim(signed(x => ({ ...x, iat: 1e20 })), { siteKeys: keys }).execution, "broken");
    // Keys not obtained is not the same as a receipt that does not hold; nor is a key that was replaced.
    for (const [given, saved] of [[null, record.receipt.site_key], [null, null], [[{ ...publicPart(newKey()), kid: siteKeys[0].kid }], record.receipt.site_key]])
      assert.equal(readClaim({ ...record, receipt: { ...record.receipt, site_key: saved } }, { siteKeys: given }).execution, "unconfirmed");
    // Spaces in the file cannot push text to the next line.
    assert.doesNotMatch(readClaim({ ...record, approval_id: `a${" ".repeat(80)}DID` }, { siteKeys }).lines.join("\n"), / {3}/);
  });
});

test("a refusal after ran(), two calls of ran(), or values JSON cannot hold: no receipt, and the answer stays", { timeout: 120_000 }, async () => {
  const cases = [
    (args, { ran }) => { ran({ arguments: args, recipients: FOR }); throw new ActionRefused("No."); },
    (args, { ran }) => { ran({ arguments: args, recipients: FOR }); ran({ arguments: args, recipients: [] }); },
    (args, { ran }) => ran({ arguments: { total: NaN }, recipients: [] }),
    (args, { ran }) => ran({ get arguments() { throw new Error("boom"); } }),
  ];
  for (const run of cases) await claim(run, ({ record }) => { assert.equal(record.receipt, null); assert.equal(record.status, run === cases[0] ? "site_error" : "sent"); }, "none");
});

test("with a time-stamp authority, the record says when its two halves existed at the latest", { timeout: 60_000 }, async t => {
  let tsa; try { tsa = authority(); } catch { return t.skip("no openssl"); }
  let away = true, asked = 0;
  const timestamp = async query => { asked++; if (away) throw new Error("the authority is away"); return tsa.stamp(query); };
  let clock = 0;
  try {
    await claim(honest, async ({ record, siteKeys, w }) => {
      assert.equal(record.receipt.checked, "valid");
      assert.equal(record.timestamp, undefined); // the verdict did not wait for it
      const owner = (await w.provider.account.agents.byHandle(HANDLE)).ownerId, [{ id }] = await w.provider.provider.actions.list(owner);
      await until(() => asked > 0);
      away = false;
      clock = 2 * 60_000; // the next try is due a minute later
      let later; for (let n = 0; n < 100 && !later?.timestamp; n++) { later = await w.provider.provider.actions.record(owner, id); await new Promise(done => setTimeout(done, 50)); }
      assert.equal(later.timestamp.format, "rfc3161");
      const result = readClaim(later, { siteKeys, tsaRoots: [tsa.root] });
      assert.deepEqual([result.timestamp, !!result.time], ["trusted", true], result.lines.join("\n"));
      assert.match(result.lines.join("\n"), /existed no later than/);
      assert.deepEqual([readClaim(later, { siteKeys }).timestamp, readClaim(later, { siteKeys }).time], ["untrusted", null]);
      // The token does not move to another record.
      const moved = { ...later, approved: { ...later.approved, proof: { ...later.approved.proof, signature: "AAAA" } } };
      assert.equal(readClaim(moved, { siteKeys, tsaRoots: [tsa.root] }).timestamp, "broken");
    }, undefined, { timestamp, now: () => Date.now() + clock });
  } finally { tsa.close(); }
});
