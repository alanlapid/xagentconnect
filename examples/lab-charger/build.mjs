// Puts the function together for Vercel (Build Output API): this folder, the website kit and the actions of examples/mandates,
// as they are, plus @vercel/blob and @vercel/functions. Inside the repository it takes the kit from there. A deployment that gets
// only this folder takes it, and the sources of the site, from the public repository, at exactly the commit in LAB_COMMIT.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url)), REPOSITORY = "https://github.com/alanlapid/xagentconnect.git";
let root = join(here, "../..");
if (!existsSync(join(root, "site-kit/src/index.mjs"))) {
  const commit = process.env.LAB_COMMIT; if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new Error("LAB_COMMIT: the whole commit whose kit is served");
  root = mkdtempSync(join(tmpdir(), "xac-")); const git = (...a) => execFileSync("git", ["-C", root, ...a], { stdio: "inherit" });
  git("init", "-q"); git("fetch", "-q", "--depth", "1", REPOSITORY, commit); git("checkout", "-q", "FETCH_HEAD");
}
const out = join(here, ".vercel/output"), fn = join(out, "functions/lab.func"), lab = join(fn, "examples/lab-charger");
rmSync(out, { recursive: true, force: true }); mkdirSync(lab, { recursive: true });
for (const f of ["src", "assets", "package.json"]) cpSync(join(root, "site-kit", f), join(fn, "site-kit", f), { recursive: true });
mkdirSync(join(fn, "examples/mandates")); cpSync(join(root, "examples/mandates/charger.mjs"), join(fn, "examples/mandates/charger.mjs"));
for (const f of ["blob-store.mjs", "budget.mjs", "delivery.mjs", "signing-key.mjs", "site.mjs", "vercel-function.mjs", "package.json"]) cpSync(join(root, "examples/lab-charger", f), join(lab, f));
cpSync(join(here, "node_modules"), join(lab, "node_modules"), { recursive: true });
writeFileSync(join(fn, "package.json"), '{ "type": "module" }\n');
writeFileSync(join(fn, ".vc-config.json"), JSON.stringify({ runtime: "nodejs22.x", handler: "examples/lab-charger/vercel-function.mjs", launcherType: "Nodejs", shouldAddHelpers: false, regions: ["fra1"], maxDuration: 60 }));
writeFileSync(join(out, "config.json"), JSON.stringify({ version: 3, routes: [{ src: "/.*", dest: "/lab" }] }));
