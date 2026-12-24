// A published version does not change (specification, section 2.1).
//   node spec/freeze.mjs 0.1    records today's date and a digest of the text and schemas in versions.json
// From then on "npm test" fails if either changes. A change gets a new number, with its own text and schemas folder.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url), file = new URL("versions.json", import.meta.url);
export const versions = () => JSON.parse(readFileSync(file, "utf8"));

export function digest({ spec, schemas }) {
  const hash = createHash("sha256");
  for (const f of [spec, ...readdirSync(new URL(`${schemas}/`, root)).filter(f => f.endsWith(".schema.json")).sort().map(f => `${schemas}/${f}`)]) {
    const data = readFileSync(new URL(f, root));
    hash.update(`${f.split("/").at(-1)} ${data.length}\n`).update(data);
  }
  return hash.digest("hex");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const all = versions(), v = all.versions[process.argv[2]];
  if (!v) { console.error(`usage: node spec/freeze.mjs <${Object.keys(all.versions).join(" | ")}>`); process.exit(2); }
  if (v.published) { console.error(`already published on ${v.published}`); process.exit(1); }
  Object.assign(v, { published: new Date().toISOString().slice(0, 10), sha256: digest(v) });
  writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
  console.log(`version ${process.argv[2]} is frozen: ${v.sha256}`);
}
