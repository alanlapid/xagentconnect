#!/usr/bin/env node
// Makes the npm package of the starter kit, with the checker inside, so that whoever installs it needs nothing else from
// this repository. It publishes nothing: it writes a .tgz and prints the command.
//   node provider-kit/pack.mjs [folder]
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const KIT = ["README.md", "src", "bin", "dev", "standalone"], CHECKER = ["README.md", "xac-check.mjs", "checks.json", "report.schema.json", "lib", "vectors"];

export function pack(folder) {
  const stage = mkdtempSync(join(tmpdir(), "xac-pack-"));
  try {
    for (const f of KIT) cpSync(join(repo, "provider-kit", f), join(stage, f), { recursive: true });
    for (const f of CHECKER) cpSync(join(repo, "conformance", f), join(stage, "conformance", f), { recursive: true });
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { file, files, size } = pack(process.argv[2] ?? "dist");
  console.log(`${file}  (${files.length} files, ${Math.round(size / 1024)} KB)\nLook inside: tar tzf ${file}\nWhen it is time: npm publish ${file} --access public --tag preview`);
}
