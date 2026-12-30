// A final version does not change (specification, section 2.1).
//   node spec/freeze.mjs 0.1    records today's date and a digest of the text and schemas in versions.json
// Version 0.2 is made and dated by build-0.2.mjs, and its digest has its vectors too.
// From then on "npm test" fails if either changes. A change gets a new number, with its own text and schemas folder.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url), file = new URL("versions.json", import.meta.url);
export const versions = () => JSON.parse(readFileSync(file, "utf8"));

/** The text, the schemas and, if the version has them, the vectors. */
export function digest({ spec, schemas, vectors }) {
  const hash = createHash("sha256");
  for (const f of [spec, ...readdirSync(new URL(`${schemas}/`, root)).filter(f => f.endsWith(".schema.json")).sort().map(f => `${schemas}/${f}`), ...(vectors ? readdirSync(new URL(`${vectors}/`, root)).filter(f => f.endsWith(".json")).sort().map(f => `${vectors}/${f}`) : [])]) {
    const data = readFileSync(new URL(f, root));
    hash.update(`${f.split("/").at(-1)} ${data.length}\n`).update(data);
  }
  return hash.digest("hex");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const all = versions(), v = all.versions[process.argv[2]];
  if (!v) { console.error(`usage: node spec/freeze.mjs <${Object.keys(all.versions).join(" | ")}>`); process.exit(2); }
  if (v.published) { console.error(`already final since ${v.published}`); process.exit(1); }
  Object.assign(v, { published: new Date().toISOString().slice(0, 10), sha256: digest(v) });
  writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
  console.log(`version ${process.argv[2]} is frozen: ${v.sha256}`);
}
