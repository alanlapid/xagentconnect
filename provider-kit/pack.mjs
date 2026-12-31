#!/usr/bin/env node
// Makes the npm package of the starter kit, with the checker inside, so that whoever installs it needs nothing else from
// this repository. It publishes nothing: it writes a .tgz and prints the command.
//   node provider-kit/pack.mjs [folder]
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const KIT = ["README.md", "src", "bin", "dev", "standalone"], CHECKER = ["README.md", "xac-check.mjs", "case-vectors.mjs", "module-vectors.mjs", "find-door.mjs", "checks.json", "report.schema.json", "lib", "vectors"];

/** The guides start from this package. What they say about the repository and the download means nothing inside it. */
const COMMANDS = {
  "README.md": [
    ["\nIn the repository or the download, go to `provider-kit/` and run the last line.\n", ""],
    ["\nTo keep the code in your project instead, copy the folder `provider-kit/` from the download and run `npm install ./provider-kit`. The checker is then `node conformance/xac-check.mjs`, in the download.\n", ""]],
  "standalone/README.md": [["\nIn the repository or the download, run `npm install` and `npm start` in `provider-kit/` instead.\n", ""]],
  "conformance/README.md": [["node conformance/xac-check.mjs", "npx xac-check"], ["node conformance/case-vectors.mjs", "node node_modules/xagentconnect-provider-kit/conformance/case-vectors.mjs"], ["node conformance/module-vectors.mjs", "node node_modules/xagentconnect-provider-kit/conformance/module-vectors.mjs"], ["node conformance/find-door.mjs", "node node_modules/xagentconnect-provider-kit/conformance/find-door.mjs"]],
};
function adapt(file, changes) {
  let text = readFileSync(file, "utf8");
  for (const [from, to] of changes) { if (!text.includes(from)) throw new Error(`the guide no longer says: ${from}`); text = text.replaceAll(from, () => to); }
  writeFileSync(file, text);
}

export function pack(folder) {
  const stage = mkdtempSync(join(tmpdir(), "xac-pack-"));
  try {
    for (const f of KIT) cpSync(join(repo, "provider-kit", f), join(stage, f), { recursive: true });
    for (const f of CHECKER) cpSync(join(repo, "conformance", f), join(stage, "conformance", f), { recursive: true });
    for (const [f, changes] of Object.entries(COMMANDS)) adapt(join(stage, f), changes);
    cpSync(join(repo, "schemas"), join(stage, "schemas"), { recursive: true });
    for (const f of ["playbook", "field-rules", "retired-keys", "client-members", "provider-members", "door", "hold-notice", "execution-receipt"]) cpSync(join(repo, "drafts", "v0.2", "schemas", `${f}.schema.json`), join(stage, "drafts", "v0.2", "schemas", `${f}.schema.json`)); // the checker reads them for a site with a playbook or with rules, for whoever lists retired keys, and for the members that 0.2 adds
    cpSync(join(repo, "drafts", "v0.3", "schemas"), join(stage, "drafts", "v0.3", "schemas"), { recursive: true }); // mandates and delegated approvers, for either side
    for (const f of ["case", "standing", "revocation", "playbook", "bell", "version"]) cpSync(join(repo, "drafts", "v0.2", "vectors", `${f}-cases.json`), join(stage, "drafts", "v0.2", "vectors", `${f}-cases.json`), { recursive: true });
    for (const f of ["people", "data", "mandate", "delegation", "team"]) cpSync(join(repo, "drafts", "v0.3", "vectors", `${f}-cases.json`), join(stage, "drafts", "v0.3", "vectors", `${f}-cases.json`), { recursive: true });
    cpSync(join(repo, "drafts", "later", "schemas"), join(stage, "drafts", "later", "schemas"), { recursive: true }); // changing provider
    cpSync(join(repo, "drafts", "later", "vectors"), join(stage, "drafts", "later", "vectors"), { recursive: true });
    cpSync(join(repo, "LICENSE-APACHE-2.0"), join(stage, "LICENSE"));
    const { private: _, ...manifest } = JSON.parse(readFileSync(join(repo, "provider-kit", "package.json"), "utf8"));
    delete manifest.scripts.test; // the tests need the rest of the repository
    manifest.scripts.check = manifest.scripts.check.replace("../conformance/", "conformance/");
    writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    mkdirSync(folder, { recursive: true });
    const [made] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", resolve(folder)], { cwd: stage, encoding: "utf8" }));
    return { file: join(resolve(folder), made.filename), files: made.files.map(f => f.path), size: made.size };
  } finally { rmSync(stage, { recursive: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { file, files, size } = pack(process.argv[2] ?? "dist");
  console.log(`${file}  (${files.length} files, ${Math.round(size / 1024)} KB)\nLook inside: tar tzf ${file}\nWhen it is time: npm publish ${file} --access public --tag preview`);
}
