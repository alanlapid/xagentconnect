#!/usr/bin/env node
// An xAgentConnect provider for one person, on a domain of their own, beside an agent they already run.
// Inbox only (specification, section 12.1): sites write, the owner reads and answers. See README.md in this folder.
import http from "node:http";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createProvider, createKeyRing, normalizeHandle } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random } from "../src/jose.mjs";
import { createAccount } from "./account.mjs";
import { exposureProblems, fileProblems, installKind, REFUSED_FROM, repairFiles, RULES, settingProblems } from "./safety.mjs";

/**
 * Everything put together, without a port. `local`: { origins, browserOrigin }, only to test on one machine.
 * extra(request, tools): routes of your own, asked last. See dev/server.mjs.
 */
export function createStandalone({ issuer, handle, name = "My agent", store, secrets, registrableDomain, adapter = {}, inboxOnly = true, local, development = false, now, clientIp, extra, onError }) {
  const origin = local?.browserOrigin ?? issuer, { handle: mine, host } = normalizeHandle(handle);
  let provider;
  // Notices of the account travel with the events of the kit: they wait in the store and are tried again.
  const notify = event => provider.notify(event);
  const layout = (title, body) => provider.layout(title, body);
  const account = createAccount({ store, origin, rpId: new URL(origin).hostname, name, handle: mine, now, secure: !local, notify, onError, layout, asset: "/connections/passkey.js" });
  provider = createProvider({ issuer, name, store, keys: createKeyRing(secrets.keyRing, { now }), pairwiseSecret: secrets.pairwiseSecret, registrableDomain, agents: account.agents, auth: account.auth,
    handleDomains: [host], onEvent: adapter.notify, draft: adapter.draft, inboxOnly, local, development, now, clientIp, onError });
  const own = async (request, form, ip) => (await account.fetch(request, form, { ip })) ?? (await extra?.(request, { form, provider, owner: account.auth.owner, layout, origin })) ?? null;
  async function listener(req, res) {
    await provider.node(req, res, async () => {
      let answer;
      try {
        const url = issuer + req.url, body = ["GET", "HEAD"].includes(req.method) ? {} : { body: req, duplex: "half" };
        const request = new Request(url, { method: req.method, headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]), ...body });
        answer = await own(request, async () => { let text = ""; for await (const c of request.body ?? []) if ((text += Buffer.from(c).toString("latin1")).length > 64 * 1024) throw new Error("too large"); return new URLSearchParams(text); }, clientIp?.(req) ?? req.socket.remoteAddress);
      } catch (e) { (onError ?? console.error)(e, "account"); answer = new Response("Something failed.", { status: 500 }); }
      answer ??= new Response(null, { status: 404 });
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      res.end(Buffer.from(await answer.arrayBuffer()));
    });
  }
  return { provider, account, listener };
}

/** The secrets of this provider: created once, readable by its user only. Whoever has this file can act as the provider. */
export function loadSecrets(folder) {
  const file = join(folder, "secrets.json");
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ rules: RULES, pairwiseSecret: random(48), keyRing: { keys: [newKey()], endorsements: [] } }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  return JSON.parse(readFileSync(file, "utf8"));
}

export async function publicSuffixes() {
  try { const { getDomain } = await import("tldts"); return host => getDomain(host, { allowPrivateDomains: true }); }
  catch { throw new Error("The package tldts is missing. Run: npm install"); }
}

async function main() {
  process.umask(0o077); // the data folder is for this user only
  const env = process.env, need = k => { if (!env[k]) throw new Error(`Set ${k}. See standalone/README.md`); return env[k]; };
  const issuer = need("XAC_ISSUER").replace(/\/$/, ""), handle = need("XAC_HANDLE"), folder = resolve(env.XAC_DATA ?? "data"), port = Number(env.PORT ?? 4000), listen = env.XAC_LISTEN ?? "127.0.0.1";
  if (process.argv[2] === "check") { // changes nothing
    const found = await exposureProblems(env, folder);
    for (const { level, text } of found) console.log(`${level.toUpperCase().padEnd(5)} ${text}`);
    console.log("This looks from this machine only. Look from another network too.");
    if (found.some(f => f.level === "fail")) process.exitCode = 1;
    return;
  }
  const refuse = list => { if (list.length) throw new Error(`Not starting, because this is not safe:\n${list.map(w => `  - ${w}`).join("\n")}`); };
  // Decided by the data that is there, never by a setting. An earlier install keeps starting where that exposes nothing.
  const earlier = installKind(folder) === "existing", problems = settingProblems(env);
  refuse(problems.filter(p => p.always || !earlier).map(p => p.text));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const files = earlier ? repairFiles(folder) : { fixed: [], left: fileProblems(folder) };
  if (!earlier) refuse(files.left);
  for (const done of files.fixed) console.warn(`${done.includes("may have been read") ? "WARNING" : "Fixed"}: ${done}`);
  const warnings = earlier ? [...problems.map(p => p.text), ...files.left] : [];
  if (warnings.length) console.warn(`\n!!! WARNING: not safe. It starts only because this install is older than these rules.\n!!! From version ${REFUSED_FROM} it will not start. To see it all: node ${process.argv[1]} check\n${warnings.map(w => `!!!   - ${w}`).join("\n")}\n`);
  const { createSqliteStore } = await import("./sqlite-store.mjs"), store = createSqliteStore(join(folder, "provider.db"));
  const adapter = await import(env.XAC_ADAPTER ? pathToFileURL(resolve(env.XAC_ADAPTER)).href : "./adapters/webhook.mjs");
  const { provider, account, listener } = createStandalone({ issuer, handle, name: env.XAC_NAME, store, secrets: loadSecrets(folder), registrableDomain: await publicSuffixes(), adapter,
    // Behind a reverse proxy of your own, the visitor's address is the last one it added.
    clientIp: env.XAC_TRUST_PROXY === "1" ? req => String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim() || req.socket.remoteAddress : undefined });
  if (process.argv[2] === "recover") { console.log(`Open ${issuer}/account/setup within an hour and type this code:  ${await account.recoveryCode()}`); return store.close(); }
  await new Promise((done, failed) => http.createServer(listener).once("error", failed).listen(port, listen, done));
  provider.start();
  setInterval(() => store.prune().catch(console.error), 3600_000).unref();
  console.log(`${handle} at ${issuer}, listening on ${listen}:${port}. Put your HTTPS proxy in front.`);
  const code = await account.setupCode();
  if (code) console.log(`First time: open ${issuer}/account/setup within an hour and type this code:  ${code}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main().catch(e => { console.error(e.message); process.exitCode = 1; });
