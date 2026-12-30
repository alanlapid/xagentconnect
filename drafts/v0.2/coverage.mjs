// Makes COVERAGE.md: each case of each module of 0.2, the vectors that have it, the tests that try it, and what nothing
// tries. The cases come from the proposals, the vectors from their files and the tests from coverage.json.
//   node drafts/v0.2/coverage.mjs            writes COVERAGE.md
//   node drafts/v0.2/coverage.mjs --check    exit code 1 if it is not what the sources give now
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { fileOf, readProposal } from "../../spec/build-0.2.mjs";

const root = new URL("../../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8"), PAGE = "drafts/v0.2/COVERAGE.md";
export const VECTORS = { "0002": ["standing"], "0003": ["revocation"], "0004": ["receipt"], "0005": ["start"], "0007": ["playbook"], "0009": ["bell"], "0010": ["hold", "case"], "0011": ["message-proof"], "0012": ["door"], "0013": ["version"] };
/** Which section has the cases: a table, or for 0001, which has none, the checks of the site. */
const SECTION = { "0001": 7, "0002": 12, "0003": 11, "0004": 9, "0005": 11, "0007": 12, "0009": 7, "0010": 11, "0011": 9, "0012": 7, "0013": 8 };

/** The cases of a proposal as it numbers them: [[number, what it says]]. */
export function casesOf(id) {
  return readProposal(id).sections.get(SECTION[id]).map(l => (id === "0001" ? /^(\d+)\. (.*)$/ : /^\| (\d+) \|(.*)\|$/).exec(l)).filter(Boolean).map(m => [m[1], m[2].trim()]);
}

/** Files whose cases are named after the case and a letter: "4b" is one of case 4, and "0" is the good one that the others change. */
const BY_NAME = new Set(["receipt"]);
/** How many vectors have each case. Only a number is a case: a text in `of` is a section. */
export function vectorsOf(id) {
  const count = new Map(); let loose = 0;
  for (const name of VECTORS[id] ?? []) for (const list of Object.values(JSON.parse(read(`drafts/v0.2/vectors/${name}-cases.json`))).map(v => Array.isArray(v) ? v : v?.cases).filter(Array.isArray)) for (const c of list) {
    const of = c?.of ?? c?.case ?? (BY_NAME.has(name) && Number.parseInt(c?.id, 10) || undefined); if (c?.expected === undefined && of === undefined && c?.holds === undefined) continue;
    if (Number.isInteger(of)) count.set(String(of), (count.get(String(of)) ?? 0) + 1); else loose++;
  }
  return { count, loose };
}

const titles = new Map();
/** The title of the one test of a file that starts so, as the file writes it. */
export function testOf(files, ref) {
  const at = ref.indexOf(": "), file = files[ref.slice(0, at)], start = ref.slice(at + 2); if (!file) throw new Error(`coverage.json: no file for "${ref}"`);
  if (!titles.has(file)) titles.set(file, [...read(file).matchAll(/^test\("((?:[^"\\]|\\.)*)"/gm)].map(m => JSON.parse(`"${m[1]}"`)));
  const found = titles.get(file).filter(t => t.startsWith(start)); if (found.length !== 1) throw new Error(`coverage.json: ${found.length} tests of ${file} start with "${start}"`);
  return { file, title: found[0] };
}

export function build() {
  const { files, modules } = JSON.parse(read("drafts/v0.2/coverage.json")), out = [], sums = [], cell = s => s.replace(/\\?\|/g, "\\|");
  for (const [id, cases] of Object.entries(modules)) {
    const said = casesOf(id), { count, loose } = vectorsOf(id), numbers = said.map(([n]) => n);
    if (!numbers.length || numbers.join() !== Object.keys(cases).join() || numbers.some((n, i) => n !== String(i + 1))) throw new Error(`coverage.json: the cases of ${id} are ${numbers}, and it has ${Object.keys(cases)}`);
    for (const n of count.keys()) if (!numbers.includes(n)) throw new Error(`a vector of ${id} names case ${n}, which is not there`);
    let whole = 0, part = 0, only = 0, none = 0;
    const rows = said.map(([n]) => {
      const { tests = [], missing } = cases[n]; if (!tests.length && !missing) throw new Error(`coverage.json: ${id}, case ${n} has neither tests nor what is missing`);
      if (tests.length && !missing) whole++; else if (tests.length) part++; else if (count.has(n)) only++; else none++;
      return `| ${n} | ${count.get(n) ?? ""} | ${[...tests.map(t => { const { file, title } = testOf(files, t); return `[${file.split("/").at(-1).replace(".test.mjs", "")}](../../${file}): ${cell(title)}`; }), ...(missing ? [`**Not tested:** ${cell(missing)}`] : [])].join("<br>")} |`;
    });
    sums.push(`| [${id}](#cases-${id}) | ${said.length} | ${whole} | ${part} | ${only} | ${none} | ${[...count.values()].reduce((a, b) => a + b, 0) + loose || ""} |`);
    const where = VECTORS[id] ? `Vectors: ${VECTORS[id].map(v => `[${v}-cases](vectors/${v}-cases.json)`).join(", ")}${loose ? `, with ${loose} more that ${VECTORS[id].every(v => BY_NAME.has(v)) ? "is the good one that those of the cases change" : "belong to a section and not to a case"}` : ""}.` : "It has no vectors.";
    out.push(`<a id="cases-${id}"></a>`, "", `## ${id}: ${readProposal(id).title}`, "", `${id === "0001" ? "It has no table of cases: these are the nine checks of the site, in its [section 7]" : `The cases are those of [section ${SECTION[id]} of the proposal]`}(../../${fileOf(id)}). ${where}`, "", "| Case | Vectors | Tests |", "|---|---|---|", ...rows, "");
  }
  return `# Modules of 0.2: what is tested, and where

Made by \`node drafts/v0.2/coverage.mjs\` from the proposals, the vectors and \`coverage.json\`. Change those, not this. \`npm test\` fails if a test named here is gone, if a case is missing, or if this page is behind.

**What it says, and what it does not.** That a test tries a case, not that every way to get it wrong is tried. The tests run the two starter kits, the site reference and the checker, all by the author of the text: it is no proof that somebody else reads it the same way. The vectors are the part that another implementation can run ([how](vectors/README.md)).

"Tests" is a test of a program that acts. "In part" has a test, and says what of the case has none. "Only vectors" has inputs and expected results, read by a small reader written from the text, and no program that acts on them.

| Module | Cases | Tests | In part | Only vectors | Nothing | Vectors |
|---|---|---|---|---|---|---|
${sums.join("\n")}

${out.join("\n").trimEnd()}
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const text = build();
  if (process.argv.includes("--check")) { if (read(PAGE) !== text) { console.error(`${PAGE} is behind its sources: node drafts/v0.2/coverage.mjs`); process.exitCode = 1; } }
  else writeFileSync(new URL(PAGE, root), text);
}
