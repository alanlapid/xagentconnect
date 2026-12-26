// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. A reverse proxy in front of the shop (draft 5.1) with the first layer.
// Layer 1, here: which software is calling (Web Bot Auth).
// Layer 2, unchanged in ../demo/site.mjs behind it: which person, and what permission (xAgentConnect call token).
// A request to /mcp runs only if both hold. Neither one stands in for the other.
import http from "node:http";
import { createVerifier } from "./wba.mjs";
import { decodeJwt } from "../../conformance/lib/jwt.mjs";
import { readBody, json } from "../demo/web.mjs";

const ACCEPT = 'sig1=("@method" "@authority" "@target-uri" "content-digest" "authorization" "signature-agent";key="sig1");created;expires;keyid;nonce;tag="web-bot-auth"';

/**
 * software: the shop's own list, { "<Signature-Agent URL>": { name, providers: ["<issuer>"] } }.
 *   It is this demo's local policy: neither specification says which software may act for which provider.
 * upstream: the shop's port. accounts: the shop's connections, read only to name the person in the log.
 */
export function createGate({ site, upstream, software, fetchDirectory, accounts, now, record = () => {} }) {
  const verifier = createVerifier({ fetchDirectory, now });

  function forward(req, res, body, done) {
    const headers = { ...req.headers, ...(body ? { "content-length": body.length } : {}) };
    delete headers["transfer-encoding"];
    const up = http.request({ host: "127.0.0.1", port: upstream(), path: req.url, method: req.method, headers }, r => {
      res.writeHead(r.statusCode, r.headers);
      done?.(r.statusCode);
      r.pipe(res);
    });
    up.on("error", () => res.headersSent ? res.end() : json(res, 502));
    res.on("close", () => up.destroy());
    if (body) up.end(body); else req.pipe(up);
  }

  async function handle(req, res) {
    const path = new URL(req.url, site).pathname;
    if (path !== "/mcp" && path !== "/whoami") return forward(req, res); // people's pages are not gated
    const body = await readBody(req, 64 * 1024);
    const results = await verifier.verify({ method: req.method, url: site + req.url, headers: req.headers, body }, { strict: true });
    const ok = results.find(r => r.outcome === "verified");
    const refuse = (status, error, reason, headers) => {
      record({ path, software: ok?.software ?? null, status, refused: reason });
      json(res, status, { error, reason }, headers);
    };
    if (!ok) {
      // "unverified" may be a passing fault (keys out of reach), so it is not reported as the caller's fault (xAgentConnect 2.3).
      const first = results[0];
      if (first.reason === "the key directory could not be read") return refuse(503, "temporarily_unavailable", first.reason, { "retry-after": "5" });
      return refuse(403, "software_not_identified", first.reason, { "accept-signature": ACCEPT });
    }
    const entry = Object.hasOwn(software, ok.software) ? software[ok.software] : undefined;
    if (!entry) return refuse(403, "software_not_allowed", "this shop does not accept that software");
    // Layer 1 alone ends here: the shop knows the software, and no person.
    if (path === "/whoami") return json(res, 200, { software: ok.software, name: entry.name, person: null, permission: null });

    // The token is only read here to apply the shop's list. The shop behind verifies it (8.3).
    let claimed, call;
    try { claimed = decodeJwt(/^Bearer (.+)$/.exec(req.headers.authorization)[1]).claims; } catch { claimed = undefined; }
    if (claimed && !entry.providers.includes(claimed.iss)) return refuse(403, "software_not_allowed", "that software may not call for this provider");
    try { call = JSON.parse(body); } catch { call = undefined; }
    forward(req, res, body, status => {
      const account = status === 200 ? accounts.get(JSON.stringify([claimed?.iss, claimed?.sub])) : undefined;
      const line = { path, software: ok.software, status, person: account?.handle ?? null, permission: account ? "agent:act" : null,
        method: call?.method, tool: call?.method === "tools/call" ? call.params?.name : undefined, approval: account ? claimed.approval_id : undefined };
      record(line);
      if (account && line.tool) account.log.push(`Called by ${entry.name} (${ok.software}) for ${account.handle}: ${line.tool}, approval ${line.approval}.`);
    });
  }

  return http.createServer((req, res) => handle(req, res).catch(() => res.headersSent ? res.end() : json(res, 400)));
}
