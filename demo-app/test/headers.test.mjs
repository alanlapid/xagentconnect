/** The headers of the site, in the build that Vercel serves (config.json) and in the local server alike. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FILE_HEADERS, headersOf, STATIC_HEADERS } from "../src/routes.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

test("every page: the header carries the whole policy of its meta tag, and frame-ancestors", () => {
  const pages = readdirSync(`${root}site`, { recursive: true }).filter((f) => f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f)); // not a page: the search console ownership file
  assert.ok(pages.length > 20);
  for (const f of pages) {
    const own = [...readFileSync(`${root}site/${f}`, "utf8").matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)].map((m) => m[1]);
    assert.equal(own.length, 1, f);
    assert.equal(headersOf(`/${f}`)["content-security-policy"], `${own[0]}; frame-ancestors 'none'`, f);
  }
});

test("the policy is strict; windows and device features are closed, passkeys on this origin are not", () => {
  const csp = STATIC_HEADERS["content-security-policy"];
  for (const part of ["default-src 'none'", "script-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) assert.ok(csp.split("; ").includes(part), part);
  assert.doesNotMatch(csp, /unsafe|https?:|\*/);
  assert.equal(STATIC_HEADERS["cross-origin-opener-policy"], "same-origin");
  const features = STATIC_HEADERS["permissions-policy"].split(", ");
  for (const f of ["publickey-credentials-create=(self)", "publickey-credentials-get=(self)", "camera=()", "microphone=()", "geolocation=()"]) assert.ok(features.includes(f), f);
});

test("a drawing keeps its own style and can run nothing", () => {
  const csp = headersOf("/logos/w3c.svg")["content-security-policy"];
  assert.match(csp, /^default-src 'none'; style-src 'unsafe-inline';/);
  assert.equal(headersOf("/w3c.svg.html")["content-security-policy"], STATIC_HEADERS["content-security-policy"]);
});

test("only names that carry a hash or a released version are cached for good", () => {
  const fonts = readdirSync(`${root}site/fonts`).filter((f) => f.endsWith(".woff2"));
  assert.ok(fonts.length >= 3);
  const css = readFileSync(`${root}site/style.css`, "utf8");
  for (const f of fonts) {
    assert.match(headersOf(`/fonts/${f}`)["cache-control"], /immutable/, f);
    assert.equal(f.split(".")[1], createHash("sha256").update(readFileSync(`${root}site/fonts/${f}`)).digest("hex").slice(0, 10), "a changed font needs a new name");
    assert.ok(css.includes(f));
  }
  for (const f of ["/style.css", "/demo.js", "/fonts/OFL.txt", "/"]) assert.equal(headersOf(f)["cache-control"], undefined, f);
});

test("the build uses these headers for everything", () => {
  const build = readFileSync(`${root}demo-app/build.mjs`, "utf8");
  assert.match(build, /\{ src: "\/\(\.\*\)", headers: STATIC_HEADERS, continue: true \}/);
  assert.match(build, /\.\.\.FILE_HEADERS\.map/);
  assert.ok(build.indexOf("...PAGE_ROUTES") < build.indexOf('src: "^/$"'), "/index.html redirects to /, so / must not become /index.html before that rule");
  for (const r of FILE_HEADERS) assert.match(r.src, /^\^\/.*\$$/, "whole paths");
});
