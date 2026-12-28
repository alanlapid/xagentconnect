import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cookieName } from "../src/session.mjs";
import { route } from "../src/routes.mjs";
import { launchProblems, REAL_ORIGIN, withInsights } from "../src/launch.mjs";
import { fillLegal } from "../src/legal-fill.mjs";

const site = fileURLToPath(new URL("../../site/", import.meta.url));
const read = (f) => readFileSync(site + f, "utf8");
const EN = ["legal", "privacy", "terms", "cookies", "trademarks", "licences", "report-vulnerability"];
const ES = ["aviso-legal", "privacidad", "terminos", "cookies-es", "marcas", "licencias", "vulnerabilidades"];
const movedFile = new URL("../src/moved.json", import.meta.url);
const moved = existsSync(movedFile) ? JSON.parse(readFileSync(movedFile, "utf8")) : {};
const spanish = (f) => ES.includes(f.replace(".html", ""));

test("every page has the whole legal set in its footer, in its own language", () => {
  for (const f of readdirSync(site, { recursive: true }).filter((f) => f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f))) {
    const footer = read(f).split("<footer")[1];
    const links = [...footer.split("legalfoot")[1].split("</p>")[0].matchAll(/href="\/([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(links, spanish(f) ? ES : EN, f);
  }
});

test("each legal page links its other language, and no link or anchor is broken", () => {
  EN.forEach((en, i) => {
    assert.ok(read(`${en}.html`).includes(`<a href="/${ES[i]}" hreflang="es"`), en);
    assert.ok(read(`${ES[i]}.html`).includes(`<a href="/${en}" hreflang="en"`), ES[i]);
    assert.match(read(`${ES[i]}.html`), /<html lang="es">/);
  });
  for (const f of [...EN, ...ES]) {
    for (const [, href] of read(`${f}.html`).matchAll(/href="([^":]+)"/g)) {
      const [path, id] = href.replace(/^\//, "").split("#");
      const file = path ? (route(`/${path}`).path ?? "").slice(1) || path : href.startsWith("/") ? "index.html" : `${f}.html`;
      if (moved[file.replace(".html", "")]) continue; // redirected: links.test.mjs follows it
      assert.ok(existsSync(site + file), `${f}: ${href}`);
      if (id) assert.ok(read(file).includes(`id="${id}"`), `${f}: ${href}`);
    }
  }
});

test("the cookie page names the cookie the server sets, and nothing else is stored", () => {
  for (const f of ["cookies.html", "cookies-es.html"]) assert.ok(read(f).includes(`<code translate="no">${cookieName(true)}</code>`));
  for (const f of readdirSync(site).filter((f) => f.endsWith(".js"))) assert.doesNotMatch(read(f), /localStorage|sessionStorage|indexedDB|document\.cookie/, f);
});

test("if the site creates passkeys, the privacy, terms and cookie pages say so", () => {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const code = [...readdirSync(site).filter((f) => f.endsWith(".js")).map(read), ...readdirSync(src, { recursive: true }).filter((f) => f.endsWith(".mjs") && !f.includes("templates")).map((f) => readFileSync(src + f, "utf8"))];
  if (!code.some((c) => /navigator\.credentials|publicKeyCredential|webauthn/i.test(c))) return;
  assert.ok(read("privacy.html").includes('id="demo-identity"') && read("privacidad.html").includes('id="identidad-demo"'), "run python3 build.py");
  assert.ok(read("cookies.html").includes("__Host-xac_try") && read("cookies-es.html").includes("__Host-xac_try"));
});

test("owner details are filled at build time, escaped, and never kept in the repository", () => {
  const page = read("legal.html");
  assert.ok(page.includes('data-fill="nif"') && page.includes("data-pending"));
  const some = fillLegal(page, { nif: "TEST-NIF" });
  assert.ok(some.includes("TEST-NIF") && some.includes('data-fill="address"') && some.includes("data-pending"));
  const all = fillLegal(page, { nif: "TEST-NIF", address: "1 <Test> St", mail: "x" });
  assert.ok(all.includes("1 &lt;Test&gt; St") && !all.includes("data-fill") && !all.includes("data-pending"));
});

test("visits are counted without cookies, and both languages say so", () => {
  for (const [f, id] of [["privacy", "analytics"], ["cookies", "analytics"], ["privacidad", "analitica"], ["cookies-es", "analitica"]]) {
    assert.ok(read(`${f}.html`).includes(`<h2 id="${id}">`) && read(`${f}.html`).includes("Vercel Web Analytics"), f);
    assert.doesNotMatch(read(`${f}.html`), /no analytics|or analytics|ni analítica|No usamos analítica/, f);
  }
  const page = "<body>text</body>\n</html>";
  assert.equal(withInsights(page, {}), page, "not on this machine, in a preview or in the tests");
  assert.match(withInsights(page, { VERCEL_ENV: "production" }), /<script src="\/insights\.js" defer><\/script>\n<script src="\/_vercel\/insights\/script\.js" defer><\/script>\n<\/body>/);
});

test("an address goes to the count without its private parts", () => {
  const window = {};
  new Function("window", "location", read("insights.js"))(window, { origin: "https://xagentconnect.com" });
  const [name, clean] = window.vaq[0];
  assert.equal(name, "beforeSend");
  assert.deepEqual(clean({ type: "pageview", url: "https://xagentconnect.com/demo?code=abc&utm_source=news&ref=x#connected" }), { type: "pageview", url: "https://xagentconnect.com/demo?utm_source=news&ref=x" });
});

test("a production build of the real address needs the publisher's details", () => {
  const all = { VERCEL_ENV: "production", LEGAL_NIF: "x", LEGAL_ADDRESS: "x", LEGAL_MAIL_PROVIDER: "Example Mail" };
  assert.deepEqual(launchProblems(all, REAL_ORIGIN), []);
  assert.equal(launchProblems({ VERCEL_ENV: "production", LEGAL_NIF: " " }, REAL_ORIGIN).length, 3);
  assert.equal(launchProblems({ ...all, LEGAL_MAIL_PROVIDER: "me@example.com" }, REAL_ORIGIN).length, 1);
  assert.deepEqual(launchProblems({ VERCEL_ENV: "production" }, "https://test.example"), []);
  assert.deepEqual(launchProblems({}, REAL_ORIGIN), [], "CI and local builds");
  const env = { PATH: process.env.PATH, VERCEL_ENV: "production", SITE_ORIGIN: REAL_ORIGIN };
  const build = spawnSync(process.execPath, [fileURLToPath(new URL("../build.mjs", import.meta.url))], { env, encoding: "utf8" });
  assert.notEqual(build.status, 0);
  assert.match(build.stderr, /LEGAL_NIF is not set/);
});

test("security.txt has a contact and has not expired", () => {
  const txt = read(".well-known/security.txt");
  assert.match(txt, /^Contact: mailto:/m);
  assert.ok(new Date(/^Expires: (.+)$/m.exec(txt)[1]) > new Date());
});
