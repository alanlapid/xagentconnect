/** The servers we generate and publish face anonymous requests: none that cannot be read may stop them. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect as dial, createServer } from "node:net";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { generate, installCommand, VERSIONS } from "../src/setup/generate.mjs";
import { rulesSchema } from "../src/setup/rules.mjs";
import { CLIENT_ID, CLIENT_SECRET } from "./fake-issuer.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const work = mkdtempSync(here("./tmp-"));
const children = [];
after(() => {
  for (const c of children) c.kill();
  rmSync(work, { recursive: true, force: true });
});

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/** bytes as they are: fetch and http.request would refuse to send these */
const raw = (port, text, { cut = false } = {}) =>
  new Promise((resolve) => {
    let got = "";
    const s = dial(port, "localhost", () => { // some of them listen on "localhost", which is ::1 on some machines
      s.write(text);
      if (cut) setTimeout(() => s.destroy(), 100);
    });
    s.setTimeout(3000, () => s.destroy());
    s.on("data", (d) => (got += d));
    s.on("error", () => {});
    s.on("close", () => resolve(got));
  });

const answers = {
  version: 1, site: { name: "Shop", origin: "https://shop.example" }, messages: [{ type: "welcome", text: "Welcome.", fields: {} }], actions: [], limits: { per_person_per_hour: 1, per_person_per_day: 1 },
};
function generated(stack) {
  const dir = join(work, stack);
  for (const [name, content] of Object.entries(generate(rulesSchema.parse({ ...answers, stack })).files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return join(dir, "server.mjs");
}
const servers = {
  "generated node": { script: () => generated("node"), session: "/api/connect/session", post: "/api/connect/exchange", large: true, quiet: true },
  "generated express": { script: () => generated("express"), session: "/api/connect/session", post: "/api/connect/exchange", large: true, quiet: true },
  "published example": { script: () => here("../examples/connect-agent/server.mjs"), session: "/", post: "/exchange" },
  "local site": { script: () => here("../server.mjs"), session: "/api/demo/session", post: "/api/demo/start", env: { SITE_ORIGIN: "http://localhost" } },
  "kit site": { script: () => here("../../examples/site.mjs"), session: "/agent/jwks.json", post: "/mcp" },
  "kit provider": { script: () => here("../../examples/provider.mjs"), session: "/.well-known/openid-configuration", post: "/agents/alan/a2a" },
};

for (const [name, s] of Object.entries(servers)) {
  test(`${name}: requests that cannot be read do not stop it`, async () => {
    const port = await freePort();
    const child = spawn(process.execPath, [s.script()], { env: { PATH: process.env.PATH, PORT: String(port), TWOYOO_CLIENT_ID: CLIENT_ID, TWOYOO_CLIENT_SECRET: CLIENT_SECRET, ...s.env } });
    children.push(child);
    let errors = "";
    child.stderr.on("data", (d) => (errors += d));
    await once(child.stdout, "data");
    const head = (line, more = "") => `${line} HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n${more}\r\n`;

    assert.match(await raw(port, head("GET //")), /^HTTP\/1\.1 [2345]\d\d /, "GET //");
    assert.match(await raw(port, head("GET ///x?y")), /^HTTP\/1\.1 [2345]\d\d /, "GET ///x");
    assert.match(await raw(port, `${head(`GET ${s.session}`, "Content-Type: text/plain\r\nContent-Length: 4\r\n")}body`), /^HTTP\/1\.1 200 /, "GET with a body");
    await raw(port, `${head(`POST ${s.post}`, "Content-Type: application/json\r\nContent-Length: 1000\r\n")}{"code"`, { cut: true });
    if (s.large) assert.match(await raw(port, `${head(`POST ${s.post}`, "Content-Type: application/json\r\nContent-Length: 70000\r\n")}${"x".repeat(70_000)}`), /^HTTP\/1\.1 413 /, "too large");
    if (s.quiet) assert.equal(errors, "", "nothing a stranger sends fills the log");
    await raw(port, head("OPTIONS *"));
    await raw(port, head(`TRACE ${s.post}`));

    assert.equal((await fetch(`http://localhost:${port}${s.session}`)).status, 200, "still there");
    assert.equal(child.exitCode, null);
  });
}

test("what we tell people to install is exact, and is what these tests ran with", () => {
  const lock = JSON.parse(readFileSync(here("../package-lock.json"), "utf8")).packages;
  for (const [name, version] of Object.entries(VERSIONS)) assert.equal(lock[`node_modules/${name}`].version, version, `${name}: update VERSIONS in src/setup/generate.mjs`);
  assert.equal(installCommand("node"), `npm install --save-exact @twoyoo/connect@${VERSIONS["@twoyoo/connect"]} zod@${VERSIONS.zod}`);
  assert.match(installCommand("express"), / express@\d+\.\d+\.\d+$/);
  assert.equal(generate(rulesSchema.parse({ ...answers, stack: "nextjs" })).install, installCommand("nextjs"));
  for (const [name, version] of Object.entries(JSON.parse(readFileSync(here("../examples/connect-agent/package.json"), "utf8")).dependencies)) assert.equal(version, VERSIONS[name], `${name} in the example`);
});
