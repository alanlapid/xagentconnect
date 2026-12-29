// The npm package, installed in a folder of its own: it must work without the rest of this repository.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pack } from "../pack.mjs";

test("the package holds the kit, the checker and the licence, and runs by itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-installed-"));
  try {
    const { file, files } = pack(dir);
    for (const f of ["README.md", "LICENSE", "src/index.mjs", "standalone/server.mjs", "standalone/safety.mjs", "standalone/options.mjs", "standalone/ask.mjs", "standalone/api-keys.mjs", "src/local-api.mjs", "src/instructions.mjs", "src/standing.mjs", "src/standing-rules.mjs", "src/standing-pages.mjs", "src/revocation.mjs", "src/receipts.mjs", "src/subjects.mjs", "src/bell.mjs", "src/versions.mjs", "src/starts.mjs", "src/same.mjs", "src/starts-pages.mjs", "src/starts-api.mjs", "src/catalogue.mjs", "src/addresses.mjs", "src/closing.mjs", "src/sign-up.mjs", "src/claim.mjs", "src/people.mjs", "src/people-contacts.mjs", "src/people-find.mjs", "src/people-token.mjs", "drafts/v0.3/vectors/people-cases.json", "bin/claim.mjs", "conformance/xac-check.mjs", "conformance/module-vectors.mjs", "drafts/v0.2/vectors/bell-cases.json", "schemas/webfinger.schema.json", "drafts/v0.2/schemas/playbook.schema.json", "drafts/v0.2/schemas/field-rules.schema.json", "src/field.mjs", "src/field-rules.mjs", "src/hold-notice.mjs", "src/message-proof.mjs", "src/i-json.mjs", "src/signed.mjs", "src/mandates.mjs", "src/mandate-rules.mjs", "src/mandate-signing.mjs", "src/mandate-pages.mjs", "src/holders.mjs", "src/holder.mjs", "src/delegations.mjs", "src/delegation-rules.mjs", "src/delegation-pages.mjs", "src/told.mjs", "src/recovery.mjs", "src/own-keys.mjs", "bin/holder.mjs"]) assert.ok(files.includes(f), f);
    assert.deepEqual(files.filter(f => /test|\.env|secrets|keys\.json|\.db/.test(f)), []);
    execFileSync("tar", ["xzf", file, "-C", dir]);
    const root = join(dir, "package"), manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(manifest.private, undefined); assert.match(manifest.version, /-preview\./); assert.deepEqual(manifest.publishConfig, { access: "public", tag: "preview" });
    // The guides inside name only what the package holds.
    for (const f of ["README.md", "standalone/README.md", "conformance/README.md"]) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /`provider-kit\/`|cd provider-kit|\.\/provider-kit|node (bin|conformance|standalone)\//, f);
    // Every command that the package installs starts, and says how it is used.
    for (const f of Object.values(manifest.bin)) assert.match(readFileSync(join(root, f), "utf8"), /^#!\/usr\/bin\/env node\n/, f);
    const claim = (...args) => { const r = spawnSync(process.execPath, [join(root, manifest.bin["xac-claim"]), ...args], { encoding: "utf8" }); return [r.status, r.stdout + r.stderr]; };
    assert.match(claim().join(), /^2,usage: /); const record = join(dir, "record.json"), keys = join(dir, "keys.json"); writeFileSync(keys, '{"keys":[]}');
    writeFileSync(record, JSON.stringify({ site: "https://shop.example/.well-known/agent-client/client.json", provider: "https://agents.example", approval_id: "a-1", asked: { tool: "x", arguments: {} }, approved: {}, receipt: null }));
    assert.match(claim(record, "--keys", keys).join(), /^0,[\s\S]*Site host: shop\.example/); assert.match(claim(record, "--site", "other.example").join(), /^2,.*shop\.example, not other\.example/);
    const vectors = spawnSync(process.execPath, [join(root, "conformance/module-vectors.mjs"), "--module", "0013", "--kind", "common", "--", process.execPath, "-e", "console.log('{}')"], { encoding: "utf8" }); assert.equal(vectors.status, 1); assert.match(vectors.stdout, /^FAIL 0013-/);
    const { createProvider } = await import(pathToFileURL(join(root, "src/index.mjs"))); assert.throws(() => createProvider({}), /not configured/);
    const { startDev } = await import(pathToFileURL(join(root, "dev/server.mjs"))), { main } = await import(pathToFileURL(join(root, "conformance/xac-check.mjs")));
    // Every schema that the checker reads is in the package.
    for (const f of files.filter(f => /^conformance\/lib\/.*\.mjs$/.test(f))) for (const [, name] of readFileSync(join(root, f), "utf8").matchAll(/\bschema\("([^"]+)"\)/g)) assert.ok(readFileSync(join(root, "schemas", `${name}.schema.json`)), name);
    for (const f of readdirSync(new URL("../../drafts/v0.3/schemas/", import.meta.url))) assert.ok(files.includes(`drafts/v0.3/schemas/${f}`), f);
    const { DRAFTS_03, CHECKED } = await import(pathToFileURL(join(root, "dev/server.mjs"))), dev = await startDev({ port: 0, experimental: DRAFTS_03, mandates: { tools: [CHECKED] } }), lines = [], log = console.log;
    try {
      console.log = l => lines.push(l);
      await main(["--provider", "provider.test", "--map", `https://provider.test=${dev.browserOrigin}`, "--json"], { say: () => {} });
    } finally { console.log = log; await dev.close(); }
    const r = JSON.parse(lines.join("\n")); assert.equal(r.counts.fail, 0); assert.ok(r.results.some(x => x.id === "0016/a-use-that-is-not-in-form-gets-400-with-invalid-request" && x.status === "PASS")); assert.ok(r.counts.pass > 5); assert.equal(r.verdict, "incomplete"); // nobody connected
  } finally { rmSync(dir, { recursive: true }); }
});
