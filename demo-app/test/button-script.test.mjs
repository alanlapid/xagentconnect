/** The button's script (brand/button/connect-agent.src.js): its versions, and what a page may put inside it. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { fileHeaders, headersOf } from "../src/routes.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (f) => readFileSync(root + f, "utf8");
const script = read("site/button/connect-agent.js");
const releases = JSON.parse(read("brand/button/releases.json"));

test("every version has its own file, its number inside, and the published hash is that of the file", () => {
  const docs = read("site/developers/button.html");
  releases.forEach((r, i) => {
    const js = read(`site/button/v${r.version}/connect-agent.js`);
    assert.ok(js.startsWith(`/*! Connect Agent v${r.version}, `));
    assert.ok(docs.includes(`/button/v${r.version}/connect-agent.js`));
    if (r.released) assert.equal(js, read(`brand/button/releases/connect-agent-${r.version}.js`), "frozen");
    if (i) return;
    assert.equal(js, script, "the newest version is the one in the downloads");
    assert.ok(docs.includes(`sha384-${createHash("sha384").update(js).digest("base64")}`));
  });
});

test("a released version is cached for good, any other file is not", () => {
  const [now] = releases;
  assert.equal(headersOf(`/button/v${now.version}/connect-agent.js`)["access-control-allow-origin"], "*");
  const [r, draft] = fileHeaders([{ version: "1.2.3", released: "2027-01-01" }, { version: "1.2.4", released: null }]);
  assert.equal(r.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.ok(new RegExp(r.src).test("/button/v1.2.3/connect-agent.js"));
  for (const path of ["/button/connect-agent.js", "/button/v1.2.30/connect-agent.js", "/button/v1x2.3/connect-agent.js", "/x/button/v1.2.3/connect-agent.js"]) assert.ok(!new RegExp(r.src).test(path), path);
  assert.equal(draft.headers["cache-control"], undefined);
});

test("once released, the build refuses to change a version", (t) => {
  const dir = mkdtempSync(fileURLToPath(new URL("./tmp-", import.meta.url)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(`${root}connectagent.py`, join(dir, "connectagent.py"));
  cpSync(`${root}brand/button`, join(dir, "brand/button"), { recursive: true });
  writeFileSync(join(dir, "brand/button/releases.json"), JSON.stringify([{ version: "9.9.9", released: "2027-01-01", notes: ["x"] }]));
  const build = () => execFileSync("python3", ["-B", "-c", "import connectagent; print(connectagent.versions()[0][1][:32])"], { cwd: dir, encoding: "utf8", stdio: "pipe" });
  assert.match(build(), /v9\.9\.9/);
  assert.match(build(), /v9\.9\.9/, "the same source builds again");
  const source = join(dir, "brand/button/connect-agent.src.js");
  writeFileSync(source, `${readFileSync(source, "utf8")}// changed\n`);
  assert.throws(build, /changed after v9\.9\.9 was released/);
});

/** just enough of a browser to reach the element's own methods; the real one is in browser.mjs */
function element() {
  let Element;
  const sent = [];
  class HTMLElement {}
  class HTMLFormElement {
    submit() { sent.push(this); }
  }
  const make = (tag) => Object.assign(tag === "form" ? new HTMLFormElement() : {}, {
    fields: [], attributes: {},
    setAttribute(k, v) { this.attributes[k] = v; },
    // as in a browser, a field hides the form's own member of the same name
    appendChild(c) { this.fields.push(c); if (tag === "form") Object.defineProperty(this, c.attributes.name, { value: c, configurable: true }); },
  });
  const document = { createElement: make, body: { appendChild() {} }, querySelectorAll: () => [] };
  const customElements = { get: () => undefined, define: (_name, c) => (Element = c) };
  const window = { customElements };
  vm.runInNewContext(script, { window, customElements, HTMLElement, HTMLFormElement, document, URL, location: new URL("https://shop.example/page"), addEventListener() {}, console });
  return { proto: Element.prototype, sent };
}

test("a hidden field called submit does not stop the form", () => {
  const { proto, sent } = element();
  proto._send.call({
    _tell: () => true, close() {}, setAttribute() {}, getAttribute: () => "/agent/connect",
    querySelectorAll: () => [{ name: "submit", value: "1" }, { name: "csrf", value: "t" }],
  }, { handle: "ana.example" });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].fields.map((f) => [f.attributes.name, f.attributes.value]), [["submit", "1"], ["csrf", "t"], ["handle", "ana.example"]]);
});

test("a provider with a malformed address is left out, and the others stay", () => {
  const { proto } = element();
  const given = [["https://[bad", "A"], ["https://", "B"], ["http://plain.example", "C"], ["https://user@evil.example", "D"], ["javascript:alert(1)", "E"], ["https://%zz", "F"], ["https://nameless.example", " "], ["https://agents.example", " Agents Example "]];
  const list = Object.getOwnPropertyDescriptor(proto, "providers").get.call({ querySelectorAll: () => given.map(([value, textContent]) => ({ value, textContent })) });
  assert.deepEqual(JSON.parse(JSON.stringify(list)), [{ issuer: "https://agents.example", name: "Agents Example", host: "agents.example" }]);
});
