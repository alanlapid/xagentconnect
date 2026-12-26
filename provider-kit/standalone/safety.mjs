// What makes a self-hosted provider unsafe to run, and a look from this machine at what it exposes.
// server.mjs refuses to start on any of the first two lists; `server.mjs check` shows all three.
import net from "node:net";
import { statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { normalizeHandle } from "../src/handle.mjs";

const loopback = host => host === "localhost" || host === "[::1]" || host === "::1" || (net.isIP(host) === 4 && host.startsWith("127."));
const urlOf = text => { try { return new URL(text); } catch { return null; } };

/** Every setting that is not safe, in words. An empty list: nothing known against them. */
export function settingProblems(env) {
  const list = [], need = (ok, what) => { if (!ok) list.push(what); };
  const issuer = (env.XAC_ISSUER ?? "").replace(/\/$/, ""), u = urlOf(issuer), host = u?.hostname.replace(/^\[|\]$/g, "") ?? "";
  need(u?.protocol === "https:" && u.origin === issuer && !net.isIP(host) && host.includes(".") && !host.endsWith(".localhost"), "XAC_ISSUER: an https address with a domain name and nothing after it, for example https://agent.alan.example");
  let handle = false; try { handle = !!normalizeHandle(env.XAC_HANDLE ?? "").handle; } catch { /* reported below */ }
  need(handle, "XAC_HANDLE: a handle, for example alan@alan.example");
  need(env.PORT === undefined || (/^\d{1,5}$/.test(env.PORT) && +env.PORT >= 1 && +env.PORT <= 65535), "PORT: a number from 1 to 65535");
  need([undefined, "", "0", "1"].includes(env.XAC_TRUST_PROXY), "XAC_TRUST_PROXY: 1, or leave it out");
  need(loopback(env.XAC_LISTEN ?? "127.0.0.1") || env.XAC_PRIVATE_PORT === "1", "XAC_LISTEN: this address takes connections from other machines, without TLS. Leave it out, or, if only your proxy can reach the port (a container, a firewall), say so with XAC_PRIVATE_PORT=1");
  for (const name of ["XAC_NOTIFY_URL", "XAC_DRAFT_URL"]) {
    if (!env[name]) continue;
    const a = urlOf(env[name]);
    need(a?.protocol === "https:" || (a?.protocol === "http:" && (loopback(a.hostname) || env.XAC_ADAPTER_PLAIN_HTTP === "1")), `${name}: https, or http on this machine. It carries your token${name === "XAC_DRAFT_URL" ? " and the texts of messages" : ""}. On a private network that you trust, set XAC_ADAPTER_PLAIN_HTTP=1`);
  }
  need(env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NODE_TLS_REJECT_UNAUTHORIZED=0 turns off the check of certificates: remove it");
  return list;
}

/** Data that other users of this machine can read or change. Windows has no such modes, so nothing is looked at there. */
export function fileProblems(folder, { platform = process.platform } = {}) {
  if (platform === "win32") return [];
  const list = [];
  for (const [name, mode] of [["", "700"], ["secrets.json", "600"], ["provider.db", "600"], ["provider.db-wal", "600"], ["provider.db-shm", "600"]]) {
    const path = name ? join(folder, name) : folder;
    let s; try { s = statSync(path); } catch (e) { if (e.code !== "ENOENT") list.push(`${path}: cannot be looked at (${e.code})`); continue; }
    if (s.mode & 0o077) list.push(`${path}: other users of this machine have access. Run: chmod ${mode} ${path}`);
  }
  return list;
}

/** { status, text } of one GET without following redirects, or null if nothing answers. */
async function httpGet(url) {
  try {
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    const chunks = []; let size = 0;
    for await (const c of r.body ?? []) { chunks.push(c); if ((size += c.length) > 64 * 1024) break; }
    return { status: r.status, text: Buffer.concat(chunks).toString("latin1") };
  } catch { return null; }
}
const addressesOfThisMachine = () => Object.values(networkInterfaces()).flat().filter(a => a && !a.internal && !a.address.startsWith("fe80:")).map(a => a.address);

/**
 * Looks at a running provider from this machine. Answers [{ level: "fail" | "warn" | "ok", text }]. It reads only.
 * It cannot see what the internet sees: a firewall or a router may open or close more than shows from here.
 */
export async function exposureProblems(env, folder, { get = httpGet, addresses = addressesOfThisMachine() } = {}) {
  const found = [], say = (level, text) => found.push({ level, text });
  for (const text of [...settingProblems(env), ...fileProblems(folder)]) say("fail", text);
  const issuer = urlOf((env.XAC_ISSUER ?? "").replace(/\/$/, ""));
  if (issuer?.protocol !== "https:") return found;
  const port = Number(env.PORT ?? 4000), listen = env.XAC_LISTEN ?? "127.0.0.1", meta = "/.well-known/openid-configuration";
  const ours = r => { try { return r?.status === 200 && JSON.parse(r.text).issuer === issuer.origin; } catch { return false; } };
  const at = a => `http://${a.includes(":") ? `[${a}]` : a}:${port}`;

  const local = ["0.0.0.0", "::"].includes(listen) ? "127.0.0.1" : listen;
  const running = ours(await get(at(local) + meta));
  if (!running) say("warn", `The program does not answer at ${at(local)}. Start it and run this check again: what it listens on was not looked at.`);
  const open = [];
  for (const a of addresses) if (ours(await get(at(a) + meta))) open.push(at(a));
  if (open.length) say(env.XAC_PRIVATE_PORT === "1" ? "warn" : "fail", `The port answers without TLS at ${open.join(", ")}. Only your proxy may reach it: check the firewall.`);
  else if (running) say("ok", "The port does not answer on the network addresses of this machine.");

  if (ours(await get(issuer.origin + meta))) say("ok", `${issuer.origin} answers over https with this issuer.`);
  else say("fail", `${issuer.origin}${meta} does not answer over https with this issuer. Some networks cannot reach their own public address: then look from outside.`);
  if (ours(await get(`http://${issuer.hostname}${meta}`))) say("fail", `http://${issuer.hostname} serves the provider without TLS. Redirect it to https, or close port 80.`);
  if (port !== 80 && port !== 443 && ours(await get(`http://${issuer.hostname}:${port}${meta}`))) say("fail", `Port ${port} of ${issuer.hostname} answers without TLS. Close it to everything but your proxy.`);

  let handleHost; try { handleHost = normalizeHandle(env.XAC_HANDLE).host; } catch { /* reported above */ }
  for (const host of new Set([issuer.host, handleHost].filter(Boolean))) for (const path of ["/secrets.json", "/data/secrets.json", "/provider.db", "/data/provider.db"]) {
    const r = await get(`https://${host}${path}`);
    if (r?.status === 200 && /"pairwiseSecret"|^SQLite format 3/.test(r.text)) say("fail", `https://${host}${path} hands out your data. Take it offline now, then change the signing key: whoever read it can act as your provider.`);
  }

  const setup = await get(`${issuer.origin}/account/setup`);
  if (setup?.status === 200 && setup.text.includes("Create your account")) say("warn", "No account is made yet. Make it now: until then, whoever reads the code in your logs can.");
  return found;
}
