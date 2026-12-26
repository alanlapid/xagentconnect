// The settings of server.mjs that turn something on: more handles, actions and the local API. All are off by default,
// and a value that cannot be understood stops the program instead of being read as something weaker.
import net from "node:net";
import { normalizeHandle } from "../src/handle.mjs";
import { isPublicAddress } from "../src/safe-fetch.mjs";

const list = v => (v ?? "").split(",").map(x => x.trim()).filter(Boolean);
const loopback = a => a === "::1" || (net.isIP(a) === 4 && a.startsWith("127."));

/** { handles, allowTool, api }. allowTool: undefined while actions are off. api: { port, listen } or undefined. */
export function readOptions(env) {
  const wrong = [], need = (ok, what) => { if (!ok) wrong.push(what); return ok; };

  const handles = [];
  for (const h of list(env.XAC_MORE_HANDLES)) { let n; try { n = normalizeHandle(h).handle; } catch { /* reported */ } if (need(n, `XAC_MORE_HANDLES: "${h}" is not a handle`)) handles.push(n); }

  // Named one by one, because a site can add an action whenever it wants.
  const allowed = list(env.XAC_ACTIONS), everything = allowed.length === 1 && allowed[0] === "all";
  if (!everything) for (const a of allowed) need(/^[a-z0-9.-]+(:\d+)?\/([A-Za-z0-9_.-]{1,64}|\*)$/.test(a), `XAC_ACTIONS: "${a}" is not host/action, host/* or all`);
  const allowTool = allowed.length ? ({ host, tool }) => everything || allowed.includes(`${host}/*`) || allowed.includes(`${host}/${tool.name}`) : undefined;

  let api;
  if (env.XAC_API_PORT !== undefined) {
    const port = Number(env.XAC_API_PORT), listen = env.XAC_API_LISTEN ?? "127.0.0.1";
    need(/^\d{1,5}$/.test(env.XAC_API_PORT) && port >= 1 && port <= 65535 && port !== Number(env.PORT ?? 4000), "XAC_API_PORT: a number from 1 to 65535, and not the port of the provider");
    if (need(net.isIP(listen), "XAC_API_LISTEN: an IP address") && !loopback(listen)) {
      need(["0.0.0.0", "::"].includes(listen) || !isPublicAddress(listen), "XAC_API_LISTEN: never an address of the internet");
      need(env.XAC_API_PRIVATE_PORT === "1", "XAC_API_LISTEN: other machines could reach the local API, without TLS. If only your orchestrator can (a private network, a firewall), say so with XAC_API_PRIVATE_PORT=1");
    }
    api = { port, listen };
  } else need(env.XAC_API_LISTEN === undefined, "XAC_API_LISTEN: set XAC_API_PORT too");

  if (env.XAC_PROPOSE_URL) {
    let u; try { u = new URL(env.XAC_PROPOSE_URL); } catch { /* reported */ }
    need(u?.protocol === "https:" || (u?.protocol === "http:" && (u.hostname === "localhost" || loopback(u.hostname.replace(/^\[|\]$/g, "")) || env.XAC_ADAPTER_PLAIN_HTTP === "1")), "XAC_PROPOSE_URL: https, or http on this machine. It carries your token and your instructions. On a private network that you trust, set XAC_ADAPTER_PLAIN_HTTP=1");
  }
  if (wrong.length) throw new Error(`Not starting:\n${wrong.map(w => `  - ${w}`).join("\n")}`);
  return { handles, allowTool, api };
}
