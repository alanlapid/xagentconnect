// The time-stamp on the record of an action, against an authority made here with openssl.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { authority } from "./tsa.mjs";
import { check, obtain, request, stamped, tokenOf } from "../src/timestamp.mjs";

const made = [];
let one, tsa, roots, other, have = true;
const make = (...args) => { const a = authority(...args); made.push(a); return a; };
before(() => {
  try { one = make("one"); } catch { have = false; return; }
  tsa = one.stamp; roots = [one.root]; other = [make("two").root];
});
after(() => made.forEach(a => a.close()));

const DATA = stamped({ proof: { statement: "c3RhdGVtZW50", signature: "c2ln" } }, "aaa.bbb.ccc");

test("a token holds for the bytes it was asked for, and counts only under a root that was given", async t => {
  if (!have) return t.skip("no openssl");
  const token = await obtain(tsa, DATA), found = check(token, DATA, { roots });
  assert.equal(found.holds, true); assert.equal(found.trusted, true);
  assert.ok(Math.abs(found.time - Date.now()) < 60_000);
  assert.match(found.authority, /one time-stamping/);
  assert.equal(check(token, DATA).trusted, false);
  assert.equal(check(token, DATA, { roots: other }).trusted, false);
  // openssl agrees that it is a token over these bytes.
  writeFileSync(one.at("t.tst"), Buffer.from(token, "base64url")); writeFileSync(one.at("data"), DATA);
  one.openssl("ts", "-verify", "-data", "data", "-in", "t.tst", "-token_in", "-CAfile", "root.pem");
});

test("other bytes, a changed token and a refusal are refused", async t => {
  if (!have) return t.skip("no openssl");
  const token = await obtain(tsa, DATA), bytes = Buffer.from(token, "base64url");
  assert.equal(check(token, stamped({}, "aaa.bbb.ccc"), { roots }).holds, false);
  const { time } = check(token, DATA, { roots });
  for (let i = 0; i < bytes.length; i += 1) {
    const changed = Buffer.from(bytes); changed[i] ^= 0x01;
    const found = check(changed, DATA, { roots });
    // A bit outside everything signed (a certificate that is not used, say) may leave it standing; the time never moves.
    if (found.holds && found.trusted) assert.equal(found.time, time, `byte ${i}`);
  }
  assert.equal(check(bytes.subarray(0, bytes.length - 1), DATA, { roots }).holds, false);
  assert.equal(check("nonsense", DATA, { roots }).holds, false);
  await assert.rejects(obtain(async () => Buffer.from("30053003020102", "hex"), DATA), /did not grant/);
  await assert.rejects(obtain(async q => tsa(request(Buffer.from("something else"))), DATA), /does not hold/);
  assert.throws(() => tokenOf(Buffer.from("00", "hex")));
});

test("the older form of the signing-certificate attribute is read too", async t => {
  if (!have) return t.skip("no openssl");
  const old = make("old", "critical,timeStamping", "sha1");
  assert.equal(check(await obtain(old.stamp, DATA), DATA, { roots: [old.root] }).trusted, true);
});

test("a certificate that was not made for time-stamping is refused", async t => {
  if (!have) return t.skip("no openssl");
  // openssl ts will not stamp with such a certificate, so what a real token holds is signed again with one.
  const token = await obtain(tsa, DATA), server = make("server", "serverAuth");
  writeFileSync(server.at("t.tst"), Buffer.from(token, "base64url"));
  server.openssl("cms", "-verify", "-noverify", "-binary", "-inform", "DER", "-in", "t.tst", "-out", "info.der");
  const again = who => { who.openssl("cms", "-sign", "-binary", "-nodetach", "-cades", "-md", "sha256", "-outform", "DER", "-econtent_type", "1.2.840.113549.1.9.16.1.4", "-signer", "tsa.pem", "-inkey", "tsa.key", "-in", server.at("info.der"), "-out", "again.tst"); return readFileSync(who.at("again.tst")); };
  assert.equal(check(again(server), DATA, { roots: [server.root] }).holds, false);
  assert.equal(check(again(one), DATA, { roots }).trusted, true); // the same way, with the right purpose, holds
});

/** A root, what is under it, and a signer at the end: each entry is the extensions of the next certificate down. */
function path(rootExtensions, ...levels) {
  const who = make("chain");
  const issue = (name, issuer, lines) => {
    who.openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", `${name}.key`, "-out", `${name}.csr`, "-subj", `/O=${name}/CN=${name}`);
    writeFileSync(who.at(`${name}.ext`), lines + "\n");
    who.openssl("x509", "-req", "-in", `${name}.csr`, "-CA", `${issuer}.pem`, "-CAkey", `${issuer}.key`, "-CAcreateserial", "-out", `${name}.pem`, "-days", "20", "-extfile", `${name}.ext`);
  };
  who.openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "top.key", "-out", "top.pem", "-days", "25", "-subj", "/CN=top", ...rootExtensions.flatMap(e => ["-addext", e]));
  levels.forEach((lines, i) => issue(`level${i}`, i ? `level${i - 1}` : "top", lines));
  const signer = `level${levels.length - 1}`, between = levels.slice(0, -1).map((_, i) => readFileSync(who.at(`level${i}.pem`), "utf8"));
  writeFileSync(who.at("between.pem"), between.join(""));
  return async data => {
    const token = await obtain(tsa, DATA);
    writeFileSync(who.at("t.tst"), Buffer.from(token, "base64url"));
    who.openssl("cms", "-verify", "-noverify", "-binary", "-inform", "DER", "-in", "t.tst", "-out", "info.der");
    who.openssl("cms", "-sign", "-binary", "-nodetach", "-cades", "-md", "sha256", "-outform", "DER", "-econtent_type", "1.2.840.113549.1.9.16.1.4", "-signer", `${signer}.pem`, "-inkey", `${signer}.key`, ...(between.length ? ["-certfile", "between.pem"] : []), "-in", "info.der", "-out", "again.tst");
    return check(readFileSync(who.at("again.tst")), data, { roots: [readFileSync(who.at("top.pem"), "utf8")] });
  };
}
const CA = "basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign", LEAF = "basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,timeStamping";

test("a chain is trusted only within what each issuer allows", async t => {
  if (!have) return t.skip("no openssl");
  const good = await path([], CA, LEAF)(DATA);
  assert.deepEqual([good.holds, good.trusted], [true, true]);
  const refused = {
    "a path length of 0 with a sub-CA under it": [[], CA.replace("CA:TRUE", "CA:TRUE,pathlen:0"), CA, LEAF],
    "name constraints": [[], CA + "\nnameConstraints=critical,permitted;DNS:customer.example", LEAF],
    "a critical extension nobody knows": [[], CA + "\n1.2.3.4=critical,ASN1:NULL", LEAF],
    "an issuer for another purpose": [[], CA + "\nextendedKeyUsage=serverAuth", LEAF],
  };
  for (const [why, [root, ...levels]] of Object.entries(refused)) assert.equal((await path(root, ...levels)(DATA)).trusted, false, why);
  for (const [why, leaf] of Object.entries({
    "purpose not critical": LEAF.replace("extendedKeyUsage=critical,", "extendedKeyUsage="),
    "a second purpose": LEAF + ",serverAuth",
    "a key that may not sign": LEAF.replace("digitalSignature", "keyEncipherment"),
    "a critical extension nobody knows": LEAF + "\n1.2.3.4=critical,ASN1:NULL",
  })) assert.equal((await path([], leaf)(DATA)).holds, false, why);
});

test("the stamp covers all of the signature and its key, and the time includes the stated accuracy", async t => {
  if (!have) return t.skip("no openssl");
  const approved = { proof: { statement: "a", authenticatorData: "b", clientDataJSON: "c", signature: "d" }, key: { jwk: { x: "e", y: "f" }, rp_id: "g", origin: "h" } };
  const bytes = a => stamped(a, "j.w.s").toString();
  for (const [part, name] of [["proof", "statement"], ["proof", "authenticatorData"], ["proof", "clientDataJSON"], ["proof", "signature"], ["key", "rp_id"], ["key", "origin"]])
    assert.notEqual(bytes({ ...approved, [part]: { ...approved[part], [name]: "z" } }), bytes(approved), name);
  assert.notEqual(bytes({ ...approved, key: { ...approved.key, jwk: { x: "z", y: "f" } } }), bytes(approved));
  const slow = make("slow"); writeFileSync(slow.at("tsa.cnf"), readFileSync(slow.at("tsa.cnf"), "utf8") + "accuracy=secs:120\n");
  const found = check(await obtain(slow.stamp, DATA), DATA, { roots: [slow.root] });
  assert.ok(found.time >= Date.now() + 100_000, "the accuracy is added");
});

test("an authority that hangs, or whose clock is far off, gives nothing", async t => {
  if (!have) return t.skip("no openssl");
  await assert.rejects(obtain(() => new Promise(() => {}), DATA, { timeout: 50 }), /did not answer/);
  await assert.rejects(obtain(tsa, DATA, { now: Date.now() + 3600_000 }), /clock is far/);
  const earlier = await tsa(request(DATA));
  await assert.rejects(obtain(async () => earlier, DATA), /does not hold/); // another request's answer
});
