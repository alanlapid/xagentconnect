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
const KIT = ["README.md", "src", "bin", "dev", "standalone"], CHECKER = ["README.md", "xac-check.mjs", "checks.json", "report.schema.json", "lib", "vectors"];

/** The guides are written for the repository. Whoever installs the package has other commands for the same things. */
const COMMANDS = {
  "README.md": [
    ["From the folder of the kit, `provider-kit/`:", "Install it, and go to its folder:\n\n```sh\nnpm install xagentconnect-provider-kit@preview\ncd node_modules/xagentconnect-provider-kit\n```\n\nThen:"],
    ["Copy the folder `provider-kit/` into your project and add it: `npm install ./provider-kit`. The code is yours to read and change.", "`npm install xagentconnect-provider-kit@preview`. The code is yours to read and change."],
    ["node bin/keys.mjs", "npx xac-keys"], ["node conformance/xac-check.mjs", "npx xac-check"]],
  "standalone/README.md": [
    ["cd provider-kit && npm install\n", "npm install xagentconnect-provider-kit@preview\n"], ["\nnpm start\n", "\nnode node_modules/xagentconnect-provider-kit/standalone/server.mjs\n"],
    ["From the folder above `provider-kit/`: `node conformance/xac-check.mjs", "`npx xac-check"], ["`node standalone/server.mjs recover`", "`node node_modules/xagentconnect-provider-kit/standalone/server.mjs recover`"], ["node bin/keys.mjs", "npx xac-keys"]],
  "conformance/README.md": [["node conformance/xac-check.mjs", "npx xac-check"]],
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
