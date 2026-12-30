// Version 0.2 is v0.1 and the proposals, and nothing else; it is final and does not change; and the table of cases names what is there.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as candidate from "../../spec/build-0.2.mjs";
import { digest, versions } from "../../spec/freeze.mjs";
import * as coverage from "../../drafts/v0.2/coverage.mjs";

const root = new URL("../../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8"), text = read(candidate.TEXT), base = read(candidate.BASE), preface = read(candidate.PREFACE);
const modules = text.slice(text.indexOf('<a id="part-2"></a>'), text.indexOf('<a id="part-3"></a>')), third = text.slice(text.indexOf('<a id="part-3"></a>')), { MODULES } = candidate, ids = Object.keys(MODULES);
const names = folder => readdirSync(new URL(`${folder}/`, root)).filter(f => f.endsWith(".json")).map(f => f.replace(/(\.schema)?\.json$/, "")).sort();
/** The numbers of a proposal that are in the candidate: "4", "4.1". */
const numbered = id => new Set([...modules.matchAll(new RegExp(`^#+ ${id}\\.([\\d.]+) `, "gm"))].map(m => m[1]));

test("every file of the version is what its sources give, with the date it was decided, and its digest is the one written down", () => {
  const v = versions().versions["0.2"], made = candidate.files(v.published); assert.deepEqual([v.spec, v.schemas, v.vectors], [candidate.TEXT, candidate.SCHEMAS, candidate.VECTORS]);
  for (const [f, value] of Object.entries(made)) assert.equal(read(f), value, `${f}: a final version does not change. A change needs a new number`);
  for (const folder of [v.schemas, v.vectors]) for (const f of readdirSync(new URL(`${folder}/`, root))) assert.ok(`${folder}/${f}` in made, `${f} is of nobody`);
  assert.equal(digest(v), v.sha256); assert.notEqual(digest({ ...v, vectors: undefined }), v.sha256, "the vectors count"); assert.match(v.published, /^202\d-\d\d-\d\d$/);
});

test("the schemas are those of v0.1 and of the modules: only the address and the word draft differ", () => {
  const load = f => JSON.parse(read(f)), bare = ({ $id, $comment, ...rest }) => rest, now = readdirSync(new URL("schemas-0.2/", root)), before = [...readdirSync(new URL("schemas/", root)).map(f => ["schemas", f]), ...readdirSync(new URL("drafts/v0.2/schemas/", root)).map(f => ["drafts/v0.2/schemas", f])];
  assert.deepEqual(now.sort(), before.map(([, f]) => f).sort());
  for (const [folder, f] of before) { const s = load(`schemas-0.2/${f}`); assert.deepEqual(bare(s), bare(load(`${folder}/${f}`)), f); assert.equal(s.$id, `https://xagentconnect.com/schemas/0.2/${f}`); assert.doesNotMatch(s.$comment, /\bA draft\b|can change/); }
  for (const f of readdirSync(new URL("drafts/v0.2/vectors/", root)).filter(f => f.endsWith(".json"))) { const { about: a, ...x } = load(`drafts/v0.2/vectors/${f}`), { about: b, ...y } = load(`${candidate.VECTORS}/${f}`); assert.deepEqual(y, x, f); assert.doesNotMatch(b, /\bdraft\b/i); assert.ok(a && b); }
});

test("v0.1 is in it byte for byte, and is the text that is published", () => {
  const part = text.slice(text.indexOf("<!-- v0.1 begins -->\n") + 21, text.indexOf("<!-- v0.1 ends -->")); assert.equal(part.trimEnd(), base.trimEnd()); assert.equal(text.split("<!-- v0.1 begins -->").length, 2);
});

test("it says that it is final, when, what is still open, and that nobody independent has built it; nothing is called certified", () => {
  const { latest, versions: all } = versions(), first = text.slice(0, 1800), decision = read(candidate.DECISION); assert.equal(latest, "0.2");
  assert.match(first, new RegExp(`^\\*\\*Status:\\*\\* v0\\.2, final, ${all["0.2"].published}\\.`, "m")); assert.match(first, /stay open until 9, 10 or 11 January 2027/); assert.match(first, /can reopen the decision/); assert.match(first, /not yet two independent implementations/); assert.match(first, /no external security audit/);
  assert.doesNotMatch(preface + modules, /\bcandidate\b/i); assert.doesNotMatch(preface + modules, /\bcertifi(?:ed|cation)\b/i); assert.doesNotMatch(preface, /\bcompliant\b/i);
  assert.match(decision, new RegExp(`^\\*\\*Date:\\*\\* ${all["0.2"].published}\\.$`, "m")); assert.match(decision, /^\*\*Decision: accepted\.\*\*/m); assert.match(decision, /not yet two independent implementations/); assert.doesNotMatch(decision, /\bcompliant\b/i);
  // Each proposal says so, and the decision has the closing date that it has.
  for (const id of ids) { const { closing } = candidate.readProposal(id); assert.ok(read(candidate.fileOf(id)).includes(`They stay open until ${closing} and can reopen it`), id); assert.ok(decision.split("\n").some(l => l.startsWith(`| [${id}](`) && l.includes(`| ${closing} |`)), id); }
});

test("nothing of 0.3 is in it: what is only about a later version stays in its proposal, and no rule names one", () => {
  assert.deepEqual(Object.keys(candidate.LATER), ["0003", "0010", "0013"]);
  for (const [id, starts] of Object.entries(candidate.LATER)) for (const s of starts) { assert.equal(read(candidate.fileOf(id)).split(`\n${s}`).length, 2, s); assert.ok(!text.includes(s), s); }
  assert.deepEqual(Object.keys(candidate.LATER_WORDS), ["0003"]);
  for (const [id, pairs] of Object.entries(candidate.LATER_WORDS)) for (const [from] of pairs) { assert.equal(read(candidate.fileOf(id)).split(from).length, 2, from); assert.ok(!text.includes(from), from); }
  // In 0.2 no hold follows the person: the exception of 0010, 5 rests on 0017, a draft.
  assert.match(modules, /^- It MUST NOT follow the person: not another connection/m); assert.doesNotMatch(modules, /change of provider/i);
  assert.doesNotMatch(modules, /\b001[4-9]\b|\b0\.3\b/); assert.doesNotMatch(preface.slice(0, preface.indexOf("## What is still open")), /\b001[4-9]\b|\b0\.3\b/);
  // What 0.2 needs by itself is in: a site that may have deleted a record does not say that nothing ran.
  assert.match(modules, /^\*\*No record is an answer only while the site would still have one\.\*\*/m);
});

test("each module of the closed list has the sections of its proposal, word for word but for what is only about a later version, and no other proposal is in", () => {
  assert.deepEqual([...ids].sort(), ["0001", "0002", "0003", "0004", "0005", "0007", "0009", "0010", "0011", "0012", "0013"]);
  assert.deepEqual([...modules.matchAll(/^## Module (\d{4}): /gm)].map(m => m[1]), ids);
  // What the program changes is only a heading and a link. Undone here by another way, both sides are the same words.
  const words = s => s.replace(/^(#+) (?:\d{4}\.)?([\d.]*\d)\.? /gm, "# $2 ").replace(/^#+ /gm, "# ").replace(/\]\([^)\s]*\)/g, "]").replace(/\s+/g, " ").trim();
  for (const id of ids) {
    const proposal = read(candidate.fileOf(id)).split("\n").filter(l => !(candidate.LATER[id] ?? []).some(s => l.startsWith(s))).join("\n").replace(candidate.LATER_WORDS[id]?.[0][0] ?? "\0", () => candidate.LATER_WORDS[id][0][1]), here = modules.slice(modules.indexOf(`<a id="module-${id}"></a>`)).split(/\n<a id="module-/)[0];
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
  for (const [, to] of (preface + read(candidate.CLARIFICATIONS)).matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/g)) assert.ok(existsSync(new URL(to, new URL("spec/", root))), to);
  // The text is read at more than one address: no link of what is not v0.1 is relative, and those to this repository and to the schemas lead to a file.
  const own = text.slice(0, text.indexOf("<!-- v0.1 begins -->")) + modules + third; assert.doesNotMatch(own, /\]\((?!https?:|mailto:|#)/);
  let seen = 0; for (const [, to] of own.matchAll(/\]\(https:\/\/github\.com\/alanlapid\/xagentconnect\/blob\/main\/([^)#\s]+)/g)) { seen++; assert.ok(existsSync(new URL(to, root)), to); } assert.ok(seen > 20);
  for (const [, to] of own.matchAll(/\]\(https:\/\/xagentconnect\.com\/schemas\/0\.2\/([^)#\s]+)/g)) assert.ok(to === "index.json" || existsSync(new URL(`schemas-0.2/${to}`, root)), to);
});

test("the clarifications add no obligation: a MUST only restates v0.1, and each one names sections that are there", () => {
  { const flat = t => t.replace(/\]\([^)\s]*\)/g, "]"); assert.ok(flat(third).includes(flat(read(candidate.CLARIFICATIONS).trimEnd()))); } assert.match(third, /nothing that conforms to v0\.1 stops conforming/i);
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
  assert.deepEqual(of(1), names("drafts/v0.2/schemas")); assert.ok(of(1).every(n => names(candidate.SCHEMAS).includes(n))); assert.deepEqual(of(2), names("drafts/v0.2/vectors"));
});

test("the table of cases is up to date, has every case, and names tests that are there", () => {
  assert.equal(read("drafts/v0.2/COVERAGE.md"), coverage.build(), "run node drafts/v0.2/coverage.mjs");
  const { files, modules: said } = JSON.parse(read("drafts/v0.2/coverage.json")); assert.deepEqual(Object.keys(said), ids);
  for (const [id, cases] of Object.entries(said)) for (const [n, { tests = [], missing }] of Object.entries(cases)) { assert.ok(tests.length || missing, `${id}, ${n}`); for (const t of tests) assert.ok(coverage.testOf(files, t).title); }
  // Every test that it names is one that "npm test" runs.
  const scripts = JSON.parse(read("package.json")).scripts.test; for (const f of Object.values(files)) assert.ok(scripts.includes(f) || scripts.includes(f.replace(/[^/]*$/, "*.test.mjs")), f);
  assert.deepEqual(Object.keys(coverage.VECTORS).flatMap(id => coverage.VECTORS[id]).sort(), names("drafts/v0.2/vectors").map(n => n.replace(/-cases$/, "")));
});
