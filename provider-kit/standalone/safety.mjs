// What makes a self-hosted provider unsafe to run, and a look from this machine at what it exposes. A new install is
// refused on any problem. One made before these rules keeps starting, with a warning, unless the problem is one of
// those marked `always`. `server.mjs check` shows everything and changes nothing.
import net from "node:net";
import { chmodSync, existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { normalizeHandle } from "../src/handle.mjs";
import { isPublicAddress } from "../src/safe-fetch.mjs";
import { readOptions } from "./options.mjs";

/** The version in which what an earlier install is only warned about stops it from starting. */
export const REFUSED_FROM = "0.1.0";
/** Written into secrets.json when the kit makes it. Data without it is from before these rules. */
export const RULES = 1;

const loopback = host => host === "localhost" || host === "[::1]" || host === "::1" || (net.isIP(host) === 4 && host.startsWith("127."));
/** One spelling for each address: "::0" is "::", "::ffff:0.0.0.0" is "0.0.0.0". A name stays as it is. */
export function canonical(address) {
  const a = String(address).replace(/%.*$/, "");
  if (net.isIP(a) !== 6) return a;
  const short = new URL(`http://[${a}]`).hostname.slice(1, -1), mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(short);
  if (!mapped) return short;
  const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}
const urlOf = text => { try { return new URL(text); } catch { return null; } };
const addressesOfThisMachine = () => Object.values(networkInterfaces()).flat().filter(a => a && !a.internal && !a.address.startsWith("fe80:")).map(a => a.address);

/** "existing": this folder holds the data of a provider that ran before these rules. Everything else is "new". */
export function installKind(folder) {
  try {
    const s = JSON.parse(readFileSync(join(folder, "secrets.json"), "utf8"));
    return typeof s.pairwiseSecret === "string" && Array.isArray(s.keyRing?.keys) && s.rules === undefined && existsSync(join(folder, "provider.db")) ? "existing" : "new";
  } catch { return "new"; }
}

/** Would plain http be served on an address of the public internet? A name, or nothing, can mean any address. */
function publicListen(listen, addresses) {
  const all = addresses ?? addressesOfThisMachine();
  const reached = listen === "0.0.0.0" ? all.filter(a => net.isIP(a) === 4) : net.isIP(listen) && listen !== "::" ? [listen] : all;
  return reached.some(isPublicAddress);
}

/** Every setting that is not safe: [{ text, always }]. An empty list: nothing known against them. */
export function settingProblems(env, { addresses } = {}) {
  const list = [], need = (ok, text, always = false) => { if (!ok) list.push({ text, always }); };
  const issuer = (env.XAC_ISSUER ?? "").replace(/\/$/, ""), u = urlOf(issuer), host = u?.hostname.replace(/^\[|\]$/g, "") ?? "", https = u?.protocol === "https:" && u.origin === issuer;
  need(https && !net.isIP(host) && host.includes(".") && !host.endsWith(".localhost"), "XAC_ISSUER: an https address with a domain name and nothing after it, for example https://agent.alan.example", !https);
  let handle = false; try { handle = !!normalizeHandle(env.XAC_HANDLE ?? "").handle; } catch { /* reported below */ }
  need(handle, "XAC_HANDLE: a handle, for example alan@alan.example", true);
  const port = Number(env.PORT ?? 4000);
  need(env.PORT === undefined || (/^\d{1,5}$/.test(env.PORT) && port >= 1 && port <= 65535), "PORT: a number from 1 to 65535", !(Number.isInteger(port) && port >= 0 && port <= 65535));
  need([undefined, "", "0", "1"].includes(env.XAC_TRUST_PROXY), "XAC_TRUST_PROXY: 1, or leave it out. This value counts as left out");
  const listen = canonical(env.XAC_LISTEN ?? "127.0.0.1");
  if (!loopback(listen) && env.XAC_PRIVATE_PORT !== "1") need(false, "XAC_LISTEN: this address takes connections from other machines, without TLS. Leave it out, or, if only your proxy can reach the port (a container, a firewall), say so with XAC_PRIVATE_PORT=1", publicListen(listen, addresses));
  for (const name of ["XAC_NOTIFY_URL", "XAC_DRAFT_URL"]) {
    if (!env[name]) continue;
    const a = urlOf(env[name]);
    need(a?.protocol === "https:" || (a?.protocol === "http:" && (loopback(a.hostname) || env.XAC_ADAPTER_PLAIN_HTTP === "1")), `${name}: https, or http on this machine. It carries your token${name === "XAC_DRAFT_URL" ? " and the texts of messages" : ""}. On a private network that you trust, set XAC_ADAPTER_PLAIN_HTTP=1`);
  }
  need(env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NODE_TLS_REJECT_UNAUTHORIZED=0 turns off the check of certificates, so anyone on the way can pose as a site: remove it. For a certificate of your own, use NODE_EXTRA_CA_CERTS", true);
  return list;
}

const DATA = ["secrets.json", "provider.db", "provider.db-wal", "provider.db-shm", "provider.db-journal"];

/** Data that other users of this machine can read or change. Windows has no such modes, so nothing is looked at there. */
export function fileProblems(folder, { platform = process.platform } = {}) {
  if (platform === "win32") return [];
  const list = [];
  for (const name of ["", ...DATA]) {
    const path = name ? join(folder, name) : folder;
    let s; try { s = statSync(path); } catch (e) { if (e.code !== "ENOENT") list.push(`${path}: cannot be looked at (${e.code})`); continue; }
    if (s.mode & 0o077) list.push(`${path}: other users of this machine have access. Run: chmod ${name ? "600" : "700"} ${path}`);
  }
  return list;
}

/**
 * Takes that access away, only where it cannot hurt anything else: files of the kit that are this user's own and no
 * link, and the folder if it holds nothing but them. Answers { fixed, left }, both in words.
 */
export function repairFiles(folder, { platform = process.platform, uid = process.getuid?.() } = {}) {
  const fixed = [];
  if (platform !== "win32") {
    for (const name of [...DATA, ""]) {
      const path = name ? join(folder, name) : folder;
      try {
        const s = name ? lstatSync(path) : statSync(path);
        if (!(s.mode & 0o077) || s.uid !== uid || (name ? !s.isFile() : readdirSync(folder).some(f => f !== "lost+found" && !DATA.includes(f)))) continue;
        const mode = name ? 0o600 : 0o700;
        chmodSync(path, mode); fixed.push(`${path}: permissions changed from ${(s.mode & 0o777).toString(8)} to ${mode.toString(8)}`);
        if (name === "secrets.json" && s.mode & 0o044) fixed.push(`${path}: other users could read it until now, so your keys may have been read. Change the signing key: stop the provider, then run xac-keys rotate ${path} <your issuer>. If you think the key was taken, use xac-keys compromise instead (xac-keys list shows its kid)`);
      } catch { /* what could not be done shows below */ }
    }
  }
  return { fixed, left: fileProblems(folder, { platform }) };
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

/** The port of the local API: only your agents may reach it. Without a key it answers 401, and that is how it is known. */
async function localApiProblems(env, issuer, { get, addresses, say }) {
  const port = Number(env.XAC_API_PORT);
  if (!/^\d{1,5}$/.test(env.XAC_API_PORT ?? "") || port < 1 || port > 65535) return; // off, or reported above
  const listen = canonical(env.XAC_API_LISTEN ?? "127.0.0.1"), path = "/v1/me";
  const api = r => r?.status === 401 && r.text.includes('"invalid_key"');
  const at = a => `http://${a.includes(":") ? `[${a}]` : a}:${port}`;
  const local = ["0.0.0.0", "::"].includes(listen) ? "127.0.0.1" : listen;
  const running = api(await get(at(local) + path));
  if (!running) say("warn", `The local API does not answer at ${at(local)}. Start the program and run this check again: what it listens on was not looked at.`);
  const open = [];
  for (const a of addresses) if (api(await get(at(a) + path))) open.push(at(a));
  if (open.length) say(env.XAC_API_PRIVATE_PORT === "1" && !addresses.some(a => isPublicAddress(a) && open.includes(at(a))) ? "warn" : "fail", `The local API answers without TLS at ${open.join(", ")}. Only your agents may reach it: check the firewall.`);
  else if (running) say("ok", "The local API does not answer on the network addresses of this machine.");
  if (issuer?.protocol !== "https:") return;
  for (const url of [issuer.origin, `http://${issuer.hostname}:${port}`, `https://${issuer.hostname}:${port}`])
    if (api(await get(url + path))) say("fail", `${url} hands out the local API. Take it off your proxy and close port ${port}.`);
}

/**
 * Looks at a running provider from this machine. Answers [{ level: "fail" | "warn" | "ok", text }]. It reads only.
 * It cannot see what the internet sees: a firewall or a router may open or close more than shows from here.
 */
export async function exposureProblems(env, folder, { get = httpGet, addresses = addressesOfThisMachine() } = {}) {
  const found = [], say = (level, text) => found.push({ level, text });
  const earlier = installKind(folder) === "existing", until = ` (this install starts anyway; refused from ${REFUSED_FROM})`;
  for (const { text, always } of settingProblems(env, { addresses })) say(earlier && !always ? "warn" : "fail", earlier && !always ? text + until : text);
  for (const text of fileProblems(folder)) say(earlier ? "warn" : "fail", earlier ? `${text} (the next start does it where that is safe)` : text);
  // What turns on more handles, actions and the local API: a value that stops the start shows here too.
  try { readOptions(env, { addresses }); } catch (e) { if (!e.problems) throw e; for (const text of e.problems) say("fail", text); }
  const issuer = urlOf((env.XAC_ISSUER ?? "").replace(/\/$/, ""));
  await localApiProblems(env, issuer, { get, addresses, say });
  if (issuer?.protocol !== "https:") return found;
  const port = Number(env.PORT ?? 4000), listen = canonical(env.XAC_LISTEN ?? "127.0.0.1"), meta = "/.well-known/openid-configuration";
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
