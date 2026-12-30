/** Every internal link and anchor of the built site leads somewhere, and the old addresses still work. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FUNCTION_PATHS, route } from "../src/routes.mjs";

const site = fileURLToPath(new URL("../../site", import.meta.url));
const ORIGIN = "https://xagentconnect.com";
const read = (f) => readFileSync(`${site}${f}`, "utf8");
const files = readdirSync(site, { recursive: true }).map((f) => `/${f}`);
const ids = new Map();
const idsOf = (f) => ids.get(f) ?? ids.set(f, new Set([...read(f).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))).get(f);

/** the file an address is served from, after at most one redirect */
function target(path) {
  let to = route(path);
  if (to.location) to = route(to.location);
  const file = to.path === "/" ? "/index.html" : to.path;
  return files.includes(file) && /\.\w+$/.test(file) ? file : null;
}
function check(href, from, problems) {
  const u = new URL(href, `${ORIGIN}${from}`);
  if (u.origin !== ORIGIN || new RegExp(FUNCTION_PATHS).test(u.pathname)) return;
  const file = target(u.pathname);
  if (!file) return problems.push(`${from}: ${href} leads nowhere`);
  const id = decodeURIComponent(u.hash.slice(1));
  if (id && file.endsWith(".html") && !idsOf(file).has(id)) problems.push(`${from}: ${href} has no such anchor`);
}

test("links in pages, and ids are unique", () => {
  const problems = [];
  for (const f of files.filter((f) => f.endsWith(".html"))) {
    const text = read(f);
    const from = f.startsWith("/developers") ? f.slice(0, -5) : f;
    for (const m of text.matchAll(/\s(?:href|src|data-md)="([^"]+)"/g)) if (!/^(mailto|data):/.test(m[1])) check(m[1].replaceAll("&amp;", "&"), from, problems);
    const all = [...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const twice = all.filter((id, i) => all.indexOf(id) !== i);
    const regions = [...text.matchAll(/role="region" aria-label="([^"]+)"/g)].map((m) => m[1]);
    if (new Set(regions).size !== regions.length) problems.push(`${f}: two regions with one name`);
    if (twice.length) problems.push(`${f}: repeated ids ${twice}`);
  }
  assert.deepEqual(problems, []);
});

test("addresses in Markdown and text, and search results", () => {
  const problems = [];
  for (const f of files.filter((f) => /\.(md|txt|xml)$/.test(f)))
    for (const m of read(f).matchAll(/https:\/\/xagentconnect\.com\/[^\s)"'<>`,\\]*/g)) check(m[0].replace(/[.;:]+$/, ""), f, problems);
  for (const e of JSON.parse(read("/developers/search.json"))) check(e.u, "/developers/search.json", problems);
  assert.deepEqual(problems, []);
});

test("0.2 is on the site and in the zip as a version, the addresses of its draft still work, and every link leads somewhere", () => {
  const repo = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"), zip = readFileSync(`${site}/xagentconnect-docs.zip`).toString("latin1");
  const index = JSON.parse(read("/drafts/v0.2/index.json")), here = (u) => new URL(u).pathname;
  const names = (folder) => readdirSync(new URL(`../../drafts/v0.2/${folder}`, import.meta.url)).filter((f) => f.endsWith(".json")).sort().map((f) => `/drafts/v0.2/${folder}/${f}`);
  assert.match(index.status, /became version 0\.2/); assert.equal(here(index.version), "/spec/0.2/spec.md");
  assert.deepEqual([index.schemas.map(here), index.vectors.map(here), here(index.handles)], [names("schemas"), names("vectors"), "/conformance/vectors/handles.json"]);
  for (const f of [...index.schemas, ...index.vectors, index.handles].map(here)) assert.equal(read(f), repo(f.slice(1)), f);
  for (const d of ["v0.3", "later"]) { // the proposals after it: every schema and vector, as in the repository
    const list = JSON.parse(read(`/drafts/${d}/index.json`)), of = (folder) => readdirSync(new URL(`../../drafts/${d}/${folder}`, import.meta.url)).filter((f) => f.endsWith(".json")).sort().map((f) => `/drafts/${d}/${folder}/${f}`);
    assert.match(list.status, /not a version/); assert.deepEqual([list.schemas.map(here), list.vectors.map(here)], [of("schemas"), of("vectors")]);
    for (const f of [...list.schemas, ...list.vectors].map(here)) assert.equal(read(f), repo(f.slice(1)), f);
    assert.ok(files.includes(here(list.about)), list.about);
  }
  const all = files.filter((f) => /^\/(drafts|conformance)\/.*\.\w+$/.test(f) && !/\/v0\.\d$/.test(f)), problems = [];
  for (const f of all) {
    assert.ok(zip.includes(`xagentconnect-docs${f}`), `${f} is not in the zip`);
    if (f.endsWith(".md")) for (const [, to] of read(f).matchAll(/\]\((?![a-z]+:|#)([^)\s]+)\)/g)) check(to, f, problems);
  }
  assert.deepEqual(problems, []);
  assert.ok(read(here(index.text)).includes(`${"https://xagentconnect.com"}/spec/0.2/spec.md`) || read(here(index.text)).includes("/spec/0.2/spec.md"));
  // The version itself: what is served is what the repository has, byte for byte, and all of it is in the zip.
  const { latest, versions } = JSON.parse(repo("spec/versions.json")), v = versions["0.2"], schemas = JSON.parse(read("/schemas/0.2/index.json")), vectors = JSON.parse(read("/conformance/vectors/0.2/index.json"));
  assert.equal(latest, "0.2"); for (const at of ["0.2", "latest"]) assert.equal(read(`/spec/${at}/spec.md`), repo(v.spec)); assert.equal(read("/spec/0.1/spec.md"), repo(versions["0.1"].spec));
  assert.ok(read("/spec/0.2/index.html").includes(`Final since ${v.published}.`)); assert.ok(read("/spec/0.1/index.html").includes("Open for review."));
  for (const [list, folder] of [[schemas.schemas, v.schemas], [vectors.vectors, v.vectors]]) {
    assert.deepEqual(list.map((u) => here(u).split("/").at(-1)), readdirSync(new URL(`../../${folder}`, import.meta.url)).filter((f) => f.endsWith(".json")).sort());
    for (const f of list.map(here)) { assert.equal(read(f), repo(`${folder}/${f.split("/").at(-1)}`), f); assert.ok(zip.includes(`xagentconnect-docs${f}`), `${f} is not in the zip`); }
  }
  assert.ok(zip.includes("xagentconnect-docs/spec/0.2/spec.md"));
});

test("old addresses", () => {
  const moved = JSON.parse(readFileSync(new URL("../src/moved.json", import.meta.url), "utf8"));
  for (const [old, now] of Object.entries(moved)) {
    assert.deepEqual(route(`/${old}.html`), { location: `/${now}` });
    assert.deepEqual(route(`/${old}.md`), { path: `/${now}.md` });
    assert.ok(existsSync(`${site}/${now}.md`) && existsSync(`${site}/${now}.html`), now);
  }
  assert.deepEqual(route("/developers/kit.html"), { location: "/developers/kit" });
  assert.deepEqual(route("/developers/kit/"), { location: "/developers/kit" });
  for (const p of ["privacy", "terms", "legal", "cookies", "demo"]) {
    assert.deepEqual(route(`/${p}`), { path: `/${p}.html` });
    for (const old of [`/${p}.html`, `/${p}/`]) assert.deepEqual(route(old), { location: `/${p}` });
  }
  assert.deepEqual(route("/index.html"), { location: "/" });
  for (const n of ["0.1", "0.2"]) for (const p of [`/spec/${n}/`, `/spec/${n}`]) assert.deepEqual(route(p), { path: `/spec/${n}/index.html` });
  assert.deepEqual(route("/spec/latest/spec.md"), { path: "/spec/latest/spec.md" });
  for (const p of ["/button", "/button.html"]) assert.deepEqual(route(p), { location: "/developers/button" });
  for (const f of files.filter((f) => f.endsWith(".html"))) assert.doesNotMatch(read(f), /href="(?:https:\/\/xagentconnect\.com)?\/?[a-z-]+\.html/, `${f}: clean addresses only`);
  assert.doesNotMatch(read("/sitemap.xml"), /\.html/);
  // every date is a real past day; only the directory, whose list is published on its own, has none
  const entries = read("/sitemap.xml").match(/<url>.*<\/url>/g);
  for (const e of entries) {
    const day = /<lastmod>(\d{4}-\d\d-\d\d)<\/lastmod>/.exec(e)?.[1];
    if (e.includes("/directory<")) assert.equal(day, undefined);
    else assert.ok(Date.parse(day) <= Date.now(), e);
  }
  assert.deepEqual(route("/security.txt"), { path: "/security.txt" });
});
