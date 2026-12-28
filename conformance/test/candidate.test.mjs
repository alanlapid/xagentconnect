// The candidate of 0.2 is v0.1 and the proposals, and nothing else; and the table of cases names what is there.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as candidate from "../../spec/candidate.mjs";
import * as coverage from "../../drafts/v0.2/coverage.mjs";

const root = new URL("../../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8"), text = read(candidate.TEXT), base = read(candidate.BASE), preface = read(candidate.PREFACE);
const modules = text.slice(text.indexOf('<a id="part-2"></a>'), text.indexOf('<a id="part-3"></a>')), third = text.slice(text.indexOf('<a id="part-3"></a>')), { MODULES } = candidate, ids = Object.keys(MODULES);
const names = folder => readdirSync(new URL(`${folder}/`, root)).filter(f => f.endsWith(".json")).map(f => f.replace(/(\.schema)?\.json$/, "")).sort();
/** The numbers of a proposal that are in the candidate: "4", "4.1". */
const numbered = id => new Set([...modules.matchAll(new RegExp(`^#+ ${id}\\.([\\d.]+) `, "gm"))].map(m => m[1]));

test("the text and its record are what the sources give now", () => {
  assert.equal(text, candidate.build(), "run node spec/candidate.mjs"); assert.equal(read(candidate.RECORD), candidate.record(), "run node spec/candidate.mjs");
  const { text: sums, schemas, vectors } = JSON.parse(read(candidate.RECORD)); assert.equal(sums["xagentconnect-v0.2-candidate.md"], createHash("sha256").update(text).digest("hex")); assert.ok(Object.keys(schemas).length > 20 && Object.keys(vectors).length > 10);
});

test("v0.1 is in it byte for byte, and is the text that is published", () => {
  const part = text.slice(text.indexOf("<!-- v0.1 begins -->\n") + 21, text.indexOf("<!-- v0.1 ends -->")); assert.equal(part.trimEnd(), base.trimEnd()); assert.equal(text.split("<!-- v0.1 begins -->").length, 2);
});

test("it says that it is a candidate, and no list of versions has it", () => {
  const first = text.slice(0, 1200); assert.match(first, /candidate, not a version/); assert.match(first, /not final/); assert.match(first, /prevails over this one/); assert.match(preface, /no independent implementation/);
  assert.ok(!JSON.stringify(JSON.parse(read("spec/versions.json"))).includes("0.2")); assert.doesNotMatch(preface + modules, /\bcertifi(?:ed|cation)\b/i); assert.doesNotMatch(preface, /\bcompliant\b/i);
});

test("each module of the closed list has the sections of its proposal, word for word, and no other proposal is in", () => {
  assert.deepEqual([...ids].sort(), ["0001", "0002", "0003", "0004", "0005", "0007", "0009", "0010", "0011", "0012", "0013"]);
  assert.deepEqual([...modules.matchAll(/^## Module (\d{4}): /gm)].map(m => m[1]), ids);
  // What the program changes is only a heading and a link. Undone here by another way, both sides are the same words.
  const words = s => s.replace(/^(#+) (?:\d{4}\.)?([\d.]*\d)\.? /gm, "# $2 ").replace(/^#+ /gm, "# ").replace(/\]\([^)\s]*\)/g, "]").replace(/\s+/g, " ").trim();
  for (const id of ids) {
    const proposal = read(candidate.fileOf(id)), here = modules.slice(modules.indexOf(`<a id="module-${id}"></a>`)).split(/\n<a id="module-/)[0];
    for (const n of MODULES[id]) {
      const from = proposal.indexOf(`\n## ${n}. `); assert.ok(from > 0, `${id}, ${n}`); const rest = proposal.slice(from + 1), end = rest.slice(3).search(/^## \d+\. |^\[[^\]]+\]: \S+$/m), section = end < 0 ? rest : rest.slice(0, end + 3);
      assert.ok(words(here).includes(words(section)), `${id}, section ${n}`);
    }
  }
});

test("no section that a module names is missing, and every link of the page leads somewhere", () => {
  const inBase = new Set([...base.matchAll(/^#+ (\d+(?:\.\d+)*)\.? /gm)].map(m => m[1])), anchors = new Set([...text.matchAll(/<a id="([^"]+)"><\/a>/g)].map(m => m[1])), missing = [];
  for (const id of ids) {
    const here = modules.slice(modules.indexOf(`<a id="module-${id}"></a>`)).split(/\n<a id="module-/)[0].split("\n").slice(4).join("\n"), own = numbered(id);
    for (const [all, other, n] of here.matchAll(/(?:\bproposal )?\[?\b(00\d\d)\b\]?(?:\([^)]*\))?, (?:section )?(?!00\d\d\b)(\d+(?:\.\d+)*)/g)) if (MODULES[other] && !numbered(other).has(n)) missing.push(`${id}: ${all}`);
    for (const [all, n] of here.matchAll(/(?<!0\.1\)?, |00\d\d, |\d{4}\]\([^)]*\), |\]\(https:[^)]*\), |RFC \d{4}[^.]{0,40})\bsection (\d+(?:\.\d+)*)/g)) if (!(id === "0001" ? inBase.has(n) || own.has(n) : own.has(n))) missing.push(`${id}: ${all}`);
    for (const [all, n] of here.matchAll(/\bv0\.1(?:\]\([^)]*\))?, (\d+(?:\.\d+)*)/g)) if (!inBase.has(n)) missing.push(`${id}: ${all}`);
  }
  assert.deepEqual(missing, []);
  const slugs = new Set([...text.matchAll(/^#+ (.*)$/gm)].map(m => m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-")));
  for (const [, a] of text.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.has(a) || slugs.has(a), `#${a}`);
  for (const [, to] of (preface + modules + third).matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g)) assert.ok(existsSync(new URL(to, new URL("spec/", root))), to);
});

test("the clarifications add no obligation: a MUST only restates v0.1, and each one names sections that are there", () => {
  assert.ok(third.includes(read(candidate.CLARIFICATIONS).trimEnd())); assert.match(third, /nothing that conforms to v0\.1 stops conforming/i);
  const inBase = new Set([...base.matchAll(/^#+ (\d+(?:\.\d+)*)\.? /gm)].map(m => m[1])), points = third.split(/^### /m).slice(1); assert.deepEqual(points.map(p => /^C\.(\d+) /.exec(p)?.[1]), points.map((_, i) => String(i + 1)));
  for (const p of points) {
    const [title, ...lines] = p.split("\n"), name = title.slice(0, 40), sections = /\(([\d., ]+)\)$/.exec(title)?.[1].split(", "); assert.ok(sections?.length && sections.every(n => inBase.has(n)), name);
    const said = lines.filter(l => l.startsWith("- ")); assert.ok(said.length >= 1 && said.length <= 2 && said.every(l => /^- \*\*(Already in v0\.1|Recommended)\.\*\* /.test(l)), name);
    for (const l of said) if (l.startsWith("- **Recommended")) assert.doesNotMatch(l, /\b(MUST|SHALL|REQUIRED)\b/, name);
  }
  const defined = new Set([...text.matchAll(/^(\[[^\]]+\]): \S+$/gm)].map(m => m[1])); for (const [r] of third.matchAll(/\[(?:RFC \d+|MCP [\d-]+|UTS #46)\]/g)) assert.ok(defined.has(r), r);
});

test("the table of identifiers has each one that the modules add, and the table of files each file", () => {
  const table = preface.slice(preface.indexOf("## Identifiers that 0.2 adds"), preface.indexOf("## What is still open")), listed = new Set([...table.matchAll(/`([^`]+)`/g)].map(m => m[1]));
  const FORM = /\burn:agent-handle:[a-z0-9:-]*[a-z0-9]|\bcom\.xagentconnect\/[a-z-]+|\bagent[-_][a-z_-]+(?:\+jwt)?/g, found = new Set([...modules.matchAll(/`([^`\n]+)`|"([^"\n]+)"/g)].flatMap(m => [...(m[1] ?? m[2]).matchAll(FORM)].map(x => x[0])));
  const old = ["agent_bell_url", "agent-bell+jwt"]; // the names of a first draft, that 0009 says are gone
  const unknown = [...found].filter(x => (/^agent_|\+jwt$|^urn:|^com\./).test(x) && !listed.has(x) && !base.includes(x) && !old.includes(x)); assert.deepEqual(unknown, []);
  for (const x of listed) if (FORM.test(x) || (FORM.lastIndex = 0)) assert.ok(modules.includes(x), x);
  const files = preface.slice(preface.indexOf("## What a side builds"), preface.indexOf("## Identifiers")), said = [...files.matchAll(/^\| \d{4} \|(.*)\|(.*)\|$/gm)], of = i => [...new Set(said.flatMap(m => [...m[i].matchAll(/`([^`]+)`/g)].map(x => x[1])))].sort();
  assert.deepEqual(of(1), names("drafts/v0.2/schemas")); assert.deepEqual(of(2), names("drafts/v0.2/vectors"));
});

test("the table of cases is up to date, has every case, and names tests that are there", () => {
  assert.equal(read("drafts/v0.2/COVERAGE.md"), coverage.build(), "run node drafts/v0.2/coverage.mjs");
  const { files, modules: said } = JSON.parse(read("drafts/v0.2/coverage.json")); assert.deepEqual(Object.keys(said), ids);
  for (const [id, cases] of Object.entries(said)) for (const [n, { tests = [], missing }] of Object.entries(cases)) { assert.ok(tests.length || missing, `${id}, ${n}`); for (const t of tests) assert.ok(coverage.testOf(files, t).title); }
  // Every test that it names is one that "npm test" runs.
  const scripts = JSON.parse(read("package.json")).scripts.test; for (const f of Object.values(files)) assert.ok(scripts.includes(f) || scripts.includes(f.replace(/[^/]*$/, "*.test.mjs")), f);
  assert.deepEqual(Object.keys(coverage.VECTORS).flatMap(id => coverage.VECTORS[id]).sort(), names("drafts/v0.2/vectors").map(n => n.replace(/-cases$/, "")));
});
