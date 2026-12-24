/** The standard button (Appendix A): the words "Connect Agent" and nothing else, readable in every colour. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { route } from "../src/routes.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (f) => readFileSync(root + f, "utf8");
const colors = JSON.parse(read("brand/button/colors.json"));
const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((t, c, i) => t + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test("every colour has readable text, pressed or not", () => {
  for (const [name, c] of Object.entries(colors)) {
    const page = name.endsWith("-on-dark") ? "#111512" : "#fff8e8";
    assert.ok(contrast(c.ink, c.bg === "transparent" ? page : c.bg) >= 5, name);
    if (c.over.startsWith("#")) assert.ok(contrast(c.ink, c.over) >= 5, `${name}, hover`);
  }
});

test("no logo, icon or other word: script, styles, images and pages", () => {
  assert.doesNotMatch(read("site/button/connect-agent.js"), /<svg|createElementNS|<img|createElement\("img|background-image|Connecting…|twoyoo/);
  assert.doesNotMatch(read("site/button/connect-agent.css"), /svg|url\(|[{;]content:/);
  const files = readdirSync(`${root}site/button`);
  assert.ok(!files.some((f) => f.startsWith("mark")));
  const svg = files.filter((f) => f.endsWith(".svg"));
  assert.equal(svg.length, 63);
  for (const f of svg) assert.match(read(`site/button/${f}`), /^<svg [^>]*aria-label="Connect Agent"><rect [^>]*\/><path [^>]*\/><\/svg>\n$/, f);
  for (const f of readdirSync(`${root}site`, { recursive: true }).filter((f) => f.endsWith(".html"))) {
    for (const [, inside] of read(`site/${f}`).matchAll(/<a class="connect-agent[^>]*>(.*?)<\/a>/g)) assert.equal(inside, '<span class="t">Connect Agent</span>', f);
  }
});

test("the specification lists the colours the button has, and no page asks for a logo or a provider's name in it", () => {
  const spec = read("spec/xagentconnect-v0.1.md").split("### A.1")[1].split("### A.2")[0];
  for (const [name, c] of Object.entries(colors)) for (const k of ["bg", "ink"]) if (c[k] !== "transparent") assert.ok(spec.includes(c[k]), `${name} ${c[k]}`);
  for (const f of readdirSync(`${root}site`, { recursive: true }).filter((f) => /\.(html|md|txt|js|mjs)$/.test(f))) assert.doesNotMatch(read(`site/${f}`), /Connect with (twoyoo|Provider)|carries the mark|Lleva el símbolo/, f);
});

test("the button page can offer the file of every choice, and the files keep their addresses", () => {
  for (const color of Object.keys(colors)) for (const shape of ["rounded", "pill", "square"]) for (const size of ["small", "medium", "large"]) for (const end of [".svg", "@2x.png"]) {
    const path = `/button/connect-agent-${color}-${shape}-${size}${end}`;
    assert.deepEqual(route(path), { path });
    assert.ok(readFileSync(`${root}site${path}`).length > 200, path);
  }
  for (const old of ["/button", "/button/", "/button.html"]) assert.deepEqual(route(old), { location: "/developers/button" });
});
