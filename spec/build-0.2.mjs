// Makes version 0.2, which is final: one text from v0.1, which goes in byte for byte, the normative sections of the proposals
// of the closed list, word for word but for what they say of a later version (LATER), and the clarifications to v0.1. It adds nothing of its own but the numbers of the
// sections and the links. And its schemas and vectors, from those of v0.1 and of drafts/v0.2, each with its frozen address.
//   node spec/build-0.2.mjs --check        exit code 1 if anything is not what the sources and the date in versions.json give
//   node spec/build-0.2.mjs 2027-01-04     writes all of it with that date, and its digest in versions.json. ONLY BEFORE IT
//                                          IS PUBLISHED: a final version does not change (v0.1, 2.1). A change gets a new number.
//                                          It refuses if origin/main, as last fetched, has 0.2 as published, or if it cannot tell.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { pathToFileURL } from "node:url";
import { digest, versions } from "./freeze.mjs";

const root = new URL("../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8");
export const TEXT = "spec/xagentconnect-v0.2.md", BASE = "spec/xagentconnect-v0.1.md", PREFACE = "spec/v0.2-preface.md", CLARIFICATIONS = "spec/v0.2-clarifications.md";
export const SCHEMAS = "schemas-0.2", VECTORS = "conformance/vectors/0.2", DECISION = "proposals/decision-0.2.md", SITE = "https://xagentconnect.com", REPOSITORY = "https://github.com/alanlapid/xagentconnect/blob/main/";
/** The closed list, in the order of the text, with the sections of each proposal that say what to do. The rest says why. */
export const MODULES = {
  "0013": [1, 2, 3, 4, 5, 6, 7, 8, 9], "0001": [2, 3, 4, 5, 6, 7, 8], "0002": [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13], "0003": [2, 3, 4, 5, 6, 7, 8, 9, 11], "0004": [2, 3, 4, 5, 6, 7, 9], "0005": [2, 3, 4, 5, 6, 7, 8, 9, 11],
  "0007": [2, 3, 4, 5, 6, 7, 8, 9, 10, 12], "0009": [2, 3, 4, 5, 6, 7], "0010": [2, 3, 4, 5, 6, 7, 8, 9, 11], "0011": [2, 3, 4, 5, 6, 7, 9], "0012": [2, 3, 4, 5, 6, 7, 8],
};
/** What a proposal says of a later version only, by how its paragraph begins. It is no part of 0.2: the proposal keeps it, and
 *  the text of 0.2 goes without it. The program stops if one is not there once, and the tests if another gets in. */
export const LATER = { "0003": ["**A longer time for some connections.** "], "0010": ["- **One exception: a change of provider that the site took.** "], "0013": ["- **A later version that has the rules of 0.2 says so in its own text.** "] };
/** The same for words inside a paragraph that 0.2 needs: [what the proposal says, what 0.2 says]. */
export const LATER_WORDS = { "0003": [[", or until the later date of section 7 if something at the site would go on showing as on, and then deletes it. For that it keeps only what it takes to send it: the site, `sub`, `connection`, the identifier of the notice and the times.", ", and then deletes it."]] };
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
  for (const start of LATER[id] ?? []) {
    const at = [...sections.values()].flatMap(s => s.flatMap((l, i) => l.startsWith(start) ? [[s, i]] : [])); if (at.length !== 1) throw new Error(`proposal ${id}: "${start}" is not there once`);
    const [[s, i]] = at; s.splice(i, s[i - 1] === "" && s[i + 1] === "" ? 2 : 1);
  }
  for (const [from, to] of LATER_WORDS[id] ?? []) {
    const at = [...sections.values()].flatMap(s => s.flatMap((l, i) => l.includes(from) ? [[s, i]] : [])); if (at.length !== 1 || at[0][0][at[0][1]].split(from).length !== 2) throw new Error(`proposal ${id}: "${from}" is not there once`);
    const [[s, i]] = at; s[i] = s[i].replace(from, () => to);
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

/** The text is read at more than one address, so no link of it is relative. A schema of the draft is the final one here. */
const absolute = text => text.replace(/\]\((?!https?:|mailto:|#)([^)\s]+)\)/g, (all, to) => {
  const [path, frag] = posix.normalize(`spec/${to}`).split("#"), schema = /^drafts\/v0\.2\/schemas\/(.+)$/.exec(path)?.[1];
  return `](${schema ? `${SITE}/schemas/0.2/${schema}` : path === BASE ? `${SITE}/spec/0.1/index.html` : `${REPOSITORY}${path.replace(/^drafts\/v0\.2\/vectors\//, `${VECTORS}/`)}`}${frag ? `#${frag}` : ""})`;
});
export function build(date) {
  const base = read(BASE), known = new Set(base.split("\n").filter(l => REFERENCE.test(l)).map(l => l.split("]:")[0])), references = [];
  const out = [absolute(read(PREFACE).trimEnd().replace("{{DATE}}", date)), "", "---", "", '<a id="part-1"></a>', "", "**Part 1. Version 0.1, unchanged.** From the next line to the mark of Part 2, this is the file of v0.1.", "", "<!-- v0.1 begins -->", `${base.trimEnd()}`, "<!-- v0.1 ends -->", "", "---", "", '<a id="part-2"></a>', "", "# Part 2. The modules", ""];
  for (const [id, wanted] of Object.entries(MODULES)) {
    const p = readProposal(id);
    out.push(`<a id="module-${id}"></a>`, "", `## Module ${id}: ${p.title}`, "", `*From [proposal ${id}](${REPOSITORY}${fileOf(id)}), accepted for 0.2, with comments open until ${p.closing}. ${id === "0001" ? "Here a number alone is a section of Part 1." : `Here a number alone is a section of this module.`}*`, "");
    for (const n of wanted) { if (!p.sections.has(n)) throw new Error(`proposal ${id} has no section ${n}`); out.push(absolute(placed(id, p.sections.get(n)).join("\n").trimEnd()), ""); }
    for (const r of p.references) { const name = r.split("]:")[0]; if (!known.has(name)) { known.add(name); references.push(r); } }
  }
  out.push("---", "", '<a id="part-3"></a>', "", "# Part 3. Clarifications to v0.1", "", absolute(read(CLARIFICATIONS).trimEnd()), "");
  return `${[...out, ...references].join("\n").trimEnd()}\n`;
}

const json = folder => readdirSync(new URL(`${folder}/`, root)).filter(f => f.endsWith(".json")).sort();
/** One replacement, or an error: nothing of a draft goes in unseen. */
const once = (text, from, to, name) => { if (text.split(from).length !== 2) throw new Error(`${name}: "${from}" is not there once`); return text.replace(from, () => to); };
/** Why 0.2 must not be written again, or undefined. The date in the local versions.json says nothing: this program writes it before anything is published. */
function closed() {
  let there; try { there = JSON.parse(execFileSync("git", ["show", "origin/main:spec/versions.json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return "cannot read spec/versions.json of origin/main, so it is not known whether 0.2 is published: run git fetch origin main"; }
  const date = there.versions?.["0.2"]?.published; return date && `0.2 is published, with the date ${date}, and does not change. A change gets a new number`;
}
/** Every file of the version but versions.json: { path: text }. */
export function files(date) {
  const out = { [TEXT]: build(date), [DECISION]: read(DECISION).replace(/^\*\*Date:\*\* .*$/m, `**Date:** ${date}.`) };
  // v0.1, 2.1: each version has the same addresses with its own number.
  for (const f of json("schemas")) out[`${SCHEMAS}/${f}`] = once(read(`schemas/${f}`), `${SITE}/schemas/0.1/${f}`, `${SITE}/schemas/0.2/${f}`, f);
  for (const f of json("drafts/v0.2/schemas")) {
    if (out[`${SCHEMAS}/${f}`]) throw new Error(`two schemas with the name ${f}`);
    const dialect = '"$schema": "https://json-schema.org/draft/2020-12/schema",\n';
    out[`${SCHEMAS}/${f}`] = once(once(read(`drafts/v0.2/schemas/${f}`), dialect, `${dialect}  "$id": "${SITE}/schemas/0.2/${f}",\n`, f), "A draft: it has no frozen address and can change. The proposal text prevails.", "The text of 0.2 prevails.", f);
  }
  for (const f of json("drafts/v0.2/vectors")) out[`${VECTORS}/${f}`] = once(read(`drafts/v0.2/vectors/${f}`), "A draft: the proposal text prevails.", "The text of 0.2 prevails.", f);
  out[`${VECTORS}/README.md`] = once(once(read("drafts/v0.2/vectors/README.md"), "# Vectors\n", "# Vectors of 0.2\n", "README"), "Drafts: the text of each proposal prevails.", "They are final with 0.2, and its text prevails. The programs and tests named here read the copy in `drafts/v0.2/vectors`, and `npm test` fails if the two differ in more than their first words.", "README").replaceAll("](../COVERAGE.md", "](../../../drafts/v0.2/COVERAGE.md");
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const all = versions(), entry = { spec: TEXT, schemas: SCHEMAS, vectors: VECTORS }, [arg] = process.argv.slice(2), date = arg === "--check" ? all.versions["0.2"].published : arg;
  if (!/^\d{4}-\d\d-\d\d$/.test(date ?? "")) { console.error("usage: node spec/build-0.2.mjs <date, such as 2027-01-04> | --check"); process.exit(2); }
  const made = files(date);
  if (arg === "--check") { const old = Object.keys(made).filter(f => { try { return read(f) !== made[f]; } catch { return true; } }); if (old.length || digest(all.versions["0.2"]) !== all.versions["0.2"].sha256) { console.error(`not what the sources give: ${old.join(", ") || "the digest"}`); process.exitCode = 1; } }
  else {
    const why = closed(); if (why) { console.error(why); process.exit(1); }
    for (const d of [SCHEMAS, VECTORS]) mkdirSync(new URL(`${d}/`, root), { recursive: true });
    for (const [f, v] of Object.entries(made)) writeFileSync(new URL(f, root), v);
    all.latest = "0.2"; all.versions["0.2"] = { ...entry, published: date, sha256: digest(entry) }; writeFileSync(new URL("versions.json", import.meta.url), `${JSON.stringify(all, null, 2)}\n`);
    console.log(`version 0.2, ${date}: ${all.versions["0.2"].sha256}`);
  }
}
