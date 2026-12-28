// Makes the candidate of version 0.2: one text from v0.1, which goes in byte for byte, and the normative sections of the
// proposals of the closed list, word for word, and the clarifications to v0.1. It adds nothing of its own but the numbers
// of the sections and the links.
//   node spec/candidate.mjs            writes xagentconnect-v0.2-candidate.md, and candidate.json with the hashes
//   node spec/candidate.mjs --check    exit code 1 if either is not what the sources give now
// It is a draft: it is not in versions.json, it freezes nothing, and "npm test" says when it is behind its sources.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8");
export const TEXT = "spec/xagentconnect-v0.2-candidate.md", RECORD = "spec/candidate.json", BASE = "spec/xagentconnect-v0.1.md", PREFACE = "spec/candidate-preface.md", CLARIFICATIONS = "spec/candidate-clarifications.md";
/** The closed list, in the order of the text, with the sections of each proposal that say what to do. The rest says why. */
export const MODULES = {
  "0013": [1, 2, 3, 4, 5, 6, 7, 8, 9], "0001": [2, 3, 4, 5, 6, 7, 8], "0002": [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13], "0003": [2, 3, 4, 5, 6, 7, 8, 9, 11], "0004": [2, 3, 4, 5, 6, 7, 9], "0005": [2, 3, 4, 5, 6, 7, 8, 9, 11],
  "0007": [2, 3, 4, 5, 6, 7, 8, 9, 10, 12], "0009": [2, 3, 4, 5, 6, 7], "0010": [2, 3, 4, 5, 6, 7, 8, 9, 11], "0011": [2, 3, 4, 5, 6, 7, 9], "0012": [2, 3, 4, 5, 6, 7, 8],
};
export const fileOf = id => `proposals/${readdirSync(new URL("proposals/", root)).find(f => f.startsWith(`${id}-`))}`;
const REFERENCE = /^\[[^\]]+\]: \S+$/;

/** A proposal cut at its headings of the second level: { title, status, sections: Map of number to its lines }. Fenced code has no headings. */
export function readProposal(id) {
  const lines = read(fileOf(id)).trimEnd().split("\n"), sections = new Map(), references = []; let here, fenced = false;
  for (const line of lines) {
    if (line.startsWith("```")) fenced = !fenced;
    const n = !fenced && /^## (\d+)\. /.exec(line)?.[1]; if (n) sections.set(Number(n), here = []);
    if (!fenced && REFERENCE.test(line)) references.push(line); else here?.push(line);
  }
  const text = lines.join("\n");
  return { title: /^# Proposal \d{4}: (.*)$/m.exec(text)[1], closing: /Closing date: ([^.]+)\./.exec(text)[1], sections, references };
}

/** The lines of a section as they go in: a heading gets the number of the module, and a link leads to where it is now. */
export function placed(id, lines) {
  let fenced = false;
  return lines.map(line => {
    if (line.startsWith("```")) fenced = !fenced; if (fenced) return line;
    const h = /^(#+) (?:(\d+(?:\.\d+)*)\.? )?(.*)$/.exec(line);
    if (h) return `#${h[1]} ${h[2] ? `${id}.${h[2]} ` : ""}${h[3]}`;
    return line.replace(/\]\((\d{4})-[a-z0-9.-]+\.md\)/g, (link, other) => MODULES[other] ? `](#module-${other})` : link.replace("](", "](../proposals/"));
  });
}

export function build() {
  const base = read(BASE), known = new Set(base.split("\n").filter(l => REFERENCE.test(l)).map(l => l.split("]:")[0])), references = [];
  const out = [read(PREFACE).trimEnd(), "", "---", "", '<a id="part-1"></a>', "", "**Part 1. Version 0.1, unchanged.** From the next line to the mark of Part 2, this is the file of v0.1.", "", "<!-- v0.1 begins -->", `${base.trimEnd()}`, "<!-- v0.1 ends -->", "", "---", "", '<a id="part-2"></a>', "", "# Part 2. The modules", ""];
  for (const [id, wanted] of Object.entries(MODULES)) {
    const p = readProposal(id);
    out.push(`<a id="module-${id}"></a>`, "", `## Module ${id}: ${p.title}`, "", `*From [proposal ${id}](../${fileOf(id)}), a draft open for comments until ${p.closing}. ${id === "0001" ? "Here a number alone is a section of Part 1." : `Here a number alone is a section of this module.`}*`, "");
    for (const n of wanted) { if (!p.sections.has(n)) throw new Error(`proposal ${id} has no section ${n}`); out.push(placed(id, p.sections.get(n)).join("\n").trimEnd(), ""); }
    for (const r of p.references) { const name = r.split("]:")[0]; if (!known.has(name)) { known.add(name); references.push(r); } }
  }
  out.push("---", "", '<a id="part-3"></a>', "", "# Part 3. Clarifications to v0.1", "", read(CLARIFICATIONS).trimEnd(), "");
  return `${[...out, ...references].join("\n").trimEnd()}\n`;
}

const sha = v => createHash("sha256").update(v).digest("hex");
/** What the candidate is made of: the hash of the text, and of each schema and vector of 0.2. */
export function record(text = build()) {
  const all = folder => Object.fromEntries(readdirSync(new URL(`${folder}/`, root)).filter(f => f.endsWith(".json")).sort().map(f => [f, sha(readFileSync(new URL(`${folder}/${f}`, root)))]));
  return `${JSON.stringify({ status: "candidate draft, not a version", text: { [TEXT.split("/")[1]]: sha(text) }, schemas: all("drafts/v0.2/schemas"), vectors: all("drafts/v0.2/vectors") }, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const text = build(), files = { [TEXT]: text, [RECORD]: record(text) };
  if (process.argv[2] === "--check") { const old = Object.keys(files).filter(f => { try { return read(f) !== files[f]; } catch { return true; } }); if (old.length) { console.error(`not up to date: ${old.join(", ")}. Run node spec/candidate.mjs`); process.exitCode = 1; } }
  else for (const [f, v] of Object.entries(files)) { writeFileSync(new URL(f, root), v); console.log(f); }
}
