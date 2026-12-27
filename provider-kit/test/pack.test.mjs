// The npm package, installed in a folder of its own: it must work without the rest of this repository.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pack } from "../pack.mjs";

test("the package holds the kit, the checker and the licence, and runs by itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-installed-"));
  try {
    const { file, files } = pack(dir);
    for (const f of ["README.md", "LICENSE", "src/index.mjs", "standalone/server.mjs", "standalone/safety.mjs", "standalone/options.mjs", "standalone/ask.mjs", "standalone/api-keys.mjs", "src/local-api.mjs", "src/instructions.mjs", "src/standing.mjs", "src/standing-rules.mjs", "src/standing-pages.mjs", "src/revocation.mjs", "src/receipts.mjs", "conformance/xac-check.mjs", "schemas/webfinger.schema.json", "drafts/v0.2/schemas/playbook.schema.json"]) assert.ok(files.includes(f), f);
    assert.deepEqual(files.filter(f => /test|\.env|secrets|keys\.json|\.db/.test(f)), []);
    execFileSync("tar", ["xzf", file, "-C", dir]);
    const root = join(dir, "package"), manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(manifest.private, undefined); assert.match(manifest.version, /-preview\./); assert.deepEqual(manifest.publishConfig, { access: "public", tag: "preview" });
    // The guides inside name only what the package holds.
    for (const f of ["README.md", "standalone/README.md", "conformance/README.md"]) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /`provider-kit\/`|cd provider-kit|\.\/provider-kit|node (bin|conformance|standalone)\//, f);
    const { createProvider } = await import(pathToFileURL(join(root, "src/index.mjs"))); assert.throws(() => createProvider({}), /not configured/);
    const { startDev } = await import(pathToFileURL(join(root, "dev/server.mjs"))), { main } = await import(pathToFileURL(join(root, "conformance/xac-check.mjs")));
    const dev = await startDev({ port: 0 }), lines = [], log = console.log;
    try {
      console.log = l => lines.push(l);
      await main(["--provider", "provider.test", "--map", `https://provider.test=${dev.browserOrigin}`, "--json"], { say: () => {} });
    } finally { console.log = log; await dev.close(); }
    const r = JSON.parse(lines.join("\n")); assert.equal(r.counts.fail, 0); assert.ok(r.counts.pass > 5); assert.equal(r.verdict, "incomplete"); // nobody connected
  } finally { rmSync(dir, { recursive: true }); }
});
