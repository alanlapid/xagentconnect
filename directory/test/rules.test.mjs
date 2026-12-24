import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { canonical, cleanDomain, entryProblems } from "../lib/entry.mjs";
import { cleanLogo } from "../lib/logo.mjs";
import { deceptive, deceptiveDomain, lookalike, near, protectedName } from "../lib/names.mjs";
import { chunk, entry, ihdr, png } from "./helpers.mjs";

test("domains: one spelling, public names only", () => {
  for (const [typed, clean] of [["provider.example", "provider.example"], [" HTTPS://Provider.Example/ ", "provider.example"], ["müller.example", "xn--mller-kva.example"]]) assert.equal(cleanDomain(typed), clean);
  for (const bad of ["", "localhost", "a.local", "x.internal", "127.0.0.1", "2130706433", "[::1]", "provider.example/x", "provider.example:8443", "alan@provider.example", "a b.example", "provider.example.", "../../etc", "$(id).example", "_No response_", null, 7, "a".repeat(400)]) assert.equal(cleanDomain(bad), null, String(bad));
});

test("a good entry has no problems, and only its members are kept", () => {
  assert.deepEqual(entryProblems(entry(), "provider.example"), []);
  assert.deepEqual(entryProblems(entry("provider.example", { name: "Агент Сосновый бор", logo: "https://cdn.provider.example/l.png", contact: "https://provider.example/help", $schema: "https://xagentconnect.com/directory/provider.schema.json" }), "provider.example"), []);
  assert.deepEqual(entryProblems(entry("agents.acme.example", { contact: "help@acme.example" }), "agents.acme.example"), []);
  assert.deepEqual(Object.keys(canonical({ contact: "c", name: "n", $schema: "s", x: 1 })), ["name", "contact"]);
  for (const h of ["check@provider.example", "provider.example", "check@agents.provider.example"]) assert.deepEqual(entryProblems(entry("provider.example", { test_handle: h }), "provider.example"), []);
});

test("entries that are refused, always in our own words", () => {
  const cases = {
    "another domain": { domain: "other.example" }, "a site elsewhere": { website: "https://evil.example/" }, "a script address": { website: "javascript:alert(1)" }, "plain http": { website: "http://provider.example/" },
    "a parent's page": { website: "https://example/" }, "a port": { website: "https://provider.example:8443/" }, "credentials": { website: "https://a:b@provider.example/" }, "a suffix trick": { website: "https://notprovider.example/" },
    "markup": { name: "<img src=x>" }, "a bidi override": { name: "Quiet \u202eInbox" }, "a zero width space": { name: "Quiet\u200bInbox" }, "a badge": { name: "Quiet ✅" }, "a claim": { name: "Official Inbox" }, "an accented claim": { description: "The Vérified provider of agents." },
    "a link": { description: "See https://evil.example now please" }, "a mention": { description: "Written by @somebody for you" }, "a new line": { description: "Personal agents\nfor everyone" }, "mixed alphabets": { name: "Quiet Inbоx" },
    "a long name": { name: "x".repeat(41) }, "no text": { name: "123 456" }, "a number": { name: 5 }, "an unknown member": { onclick: "x" }, "a foreign mailbox": { contact: "a@evil.example" }, "a handle elsewhere": { test_handle: "a@evil.example" }, "a handle with @ in front": { test_handle: "@a@provider.example" }, "a handle in capitals": { test_handle: "A@provider.example" }, "no handle": { test_handle: "`$(evil)`@provider.example" }, "a logo elsewhere": { logo: "https://evil.example/l.png" },
  };
  for (const [what, change] of Object.entries(cases)) {
    const problems = entryProblems(entry("provider.example", change), "provider.example");
    assert.ok(problems.length, what);
    assert.doesNotMatch(problems.join(" "), /evil|alert|onclick|<img/, what);
  }
  for (const v of [null, [], "x", 5, {}, JSON.parse('{"__proto__":{"name":"x"}}')]) assert.ok(entryProblems(v, "provider.example").length);
});

test("names that look alike", () => {
  const listed = [entry("provider.example", { name: "Quiet Inbox" })];
  for (const e of [{ name: "QUIET-INB0X", domain: "a.test" }, { name: "Quiet lnbox", domain: "a.test" }, { name: "Quiét Inboxx", domain: "a.test" }, { name: "Other", domain: "provlder.example" }, { name: "Other", domain: "provider.test" }, { name: "Other", domain: "pr0vider.example" }, { name: "Other", domain: cleanDomain("prövider.example") }])
    assert.equal(lookalike(e, listed), "provider.example", e.name + e.domain);
  assert.equal(lookalike({ name: "Loud Mailbox", domain: "loud.test" }, listed), undefined);
  assert.equal(lookalike({ name: "Quiet Inbox", domain: "a.test" }, listed, [["a.test", "provider.example"]]), undefined);
  for (const [a, b, yes] of [["abcdef", "abcdef", 1], ["abcdef", "abdcef", 1], ["abcdef", "abcdeff", 1], ["abcdef", "abxdef", 1], ["abcdef", "abxyef", 0], ["aab", "ab", 1], ["", "ab", 0]]) assert.equal(near(a, b), !!yes, `${a} ${b}`);
  assert.ok(deceptive("Асе") && deceptive("Quiet Inbоx") && !deceptive("Сосна") && !deceptive("Čeština"));
  assert.ok(deceptiveDomain(cleanDomain("асе.example")) && !deceptiveDomain("ace.example"));
});

test("protected names belong to their owners", () => {
  assert.equal(protectedName("Claude helper", "a.example"), "claude");
  assert.equal(protectedName("My OpenAl agents", "a.example"), "openai");
  assert.equal(protectedName("Agents", "openai-agents.example"), "openai");
  assert.equal(protectedName("Connect Agent", "a.example"), "connectagent");
  assert.equal(protectedName("twoyoo", "twoyoo.com"), undefined);
  assert.equal(protectedName("Pineapple Agents", "pineapple.example"), undefined);
  assert.equal(protectedName("Quiet Inbox", "quiet.vercel.app"), undefined);
});

test("a logo comes out as pixels and nothing else", () => {
  const text = chunk("tEXt", Buffer.from("Comment\0<script>secret</script>"));
  const clean = cleanLogo(png({ extra: [text] }));
  assert.ok(!clean.includes("script"));
  assert.deepEqual(cleanLogo(clean), clean);
  const types = []; for (let i = 8; i < clean.length; i += clean.readUInt32BE(i) + 12) types.push(clean.toString("latin1", i + 4, i + 8));
  assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
  const palette = png({ head: ihdr(128, 128, 3), raw: Buffer.alloc(128 * 129), extra: [chunk("PLTE", Buffer.alloc(6))] });
  assert.equal(inflateSync(cleanLogo(palette).subarray(8 + 25 + 18 + 8, -16)).length, 128 * 129);
});

test("logos that are refused", () => {
  const cases = {
    "not a PNG": [Buffer.from("<svg onload=alert(1)>".padEnd(80)), /not a PNG/], "data after the image": [png({ tail: Buffer.from("PK\x03\x04") }), /after the image/], "too small": [png({ w: 64 }), /square/], "not square": [png({ w: 128, h: 200 }), /square/],
    "a bomb": [png({ raw: Buffer.alloc(20e6) }), /do not match/], "too few pixels": [png({ raw: Buffer.alloc(100) }), /do not match/], "interlaced": [png({ head: ihdr(128, 128, 6, 8, 1) }), /interlacing/], "16 bits": [png({ head: ihdr(128, 128, 6, 16) }), /8-bit/],
    "animated": [png({ extra: [chunk("acTL", Buffer.alloc(8))] }), /animated/], "an unknown critical part": [png({ extra: [chunk("ABCD", Buffer.alloc(1))] }), /standard/], "a wrong filter": [png({ raw: Buffer.alloc(128 * 513, 9) }), /damaged/], "cut": [png().subarray(0, 60), /cut short/], "heavy": [Buffer.concat([png(), Buffer.alloc(3e5)]), /larger/],
    "no palette": [png({ head: ihdr(128, 128, 3), raw: Buffer.alloc(128 * 129) }), /palette/],
  };
  for (const [what, [file, message]] of Object.entries(cases)) assert.throws(() => cleanLogo(file), message, what);
  const flipped = png(); flipped[45] ^= 1;
  assert.throws(() => cleanLogo(flipped), /damaged/);
});
