/**
 * A read-only look at a public site, safe against SSRF: https on port 443 only, a public DNS name,
 * every resolved address public, the connection pinned to a validated address, no redirects, size and
 * time limits. Nothing the site sends is passed on: the result holds only our own sentences.
 */
import { lookup as dnsLookup, Resolver } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20], ["2620:4f:8000::", 48]]) blocked.addSubnet(net, bits, "ipv6");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address) {
  const v = isIP(address);
  if (v === 4) return !blocked.check(address, "ipv4");
  // only global unicast: this leaves out loopback, link-local, private, mapped and NAT64 forms
  return v === 6 && global6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

export function publicUrl(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (u.protocol !== "https:" || u.port || u.username || u.password || isIP(host)) return null;
  if (!host.includes(".") || host.endsWith(".") || /\.(local|localhost|internal|home\.arpa|onion)$/.test(host)) return null;
  u.hash = "";
  return u;
}

/**
 * Addresses of a name, asked over the network. The system resolver runs on Node's thread pool, where a few name
 * servers that never answer would hold up every other name lookup of the function, the demo's sign-in among them.
 */
export async function resolveName(host, _options, resolver = new Resolver({ timeout: 2000, tries: 2 })) {
  const [v4, v6] = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
  const found = [...(v4.value ?? []).map((address) => ({ address, family: 4 })), ...(v6.value ?? []).map((address) => ({ address, family: 6 }))];
  if (!found.length) throw new Error("not_found");
  return found;
}

export async function safeGet(url, { lookup = dnsLookup, request = httpsRequest, timeout = 5000, limit = 512 * 1024, agent = "xagentconnect-verify/1" } = {}) {
  // one deadline for all of it: a name server that never answers counts too
  let timer, req, late = false;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      late = true;
      const error = new Error("timeout");
      reject(error);
      req?.destroy(error);
    }, timeout);
  });
  const answer = async () => {
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (late) throw new Error("timeout");
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw new Error("not_public");
    const pinned = addresses[0];
    return new Promise((resolve, reject) => {
      req = request(
        url,
        {
          method: "GET",
          agent: false,
          headers: { "user-agent": agent, accept: "text/html,application/json" },
          lookup: (_h, o, cb) => (o.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family)),
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on("data", (c) => {
            if ((size += c.length) > limit) return req.destroy(new Error("too_large"));
            chunks.push(c);
          });
          res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks), get text() { return this.bytes.toString("utf8"); } }));
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.end();
    });
  };
  try {
    return await Promise.race([deadline, answer()]);
  } finally {
    clearTimeout(timer);
  }
}

const HEAD_LIMIT = 64 * 1024;
const SPACE = /\s/;
const ENTITIES = { "&#39;": "'", "&#x27;": "'", "&apos;": "'", "&quot;": '"', "&#34;": '"', "&amp;": "&" };

/**
 * The policies in the page's own <meta http-equiv="Content-Security-Policy"> tags. The page is a
 * stranger's: only its head, within the first 64 KB, is read, in one pass that never goes back, so the
 * work grows with the length of the text whatever it holds.
 */
export function metaPolicies(html) {
  const text = html.slice(0, HEAD_LIMIT);
  const lower = text.replace(/[A-Z]+/g, (s) => s.toLowerCase()); // letters of HTML names only: the length stays the same
  const found = [];
  let i = 0;
  /** just after the next `mark`; the end of the text if there is none */
  const after = (mark) => {
    const at = lower.indexOf(mark, i);
    return at < 0 ? text.length : at + mark.length;
  };
  const skip = (stop) => {
    const from = i;
    while (i < text.length && !stop(text[i])) i++;
    return from;
  };
  while ((i = after("<")) < text.length) {
    if (lower.startsWith("!--", i)) {
      i = after("-->");
      continue;
    }
    const name = lower.slice(skip((c) => SPACE.test(c) || c === "/" || c === ">"), i);
    if (name === "/head" || name === "body") break;
    const attributes = {};
    while (i < text.length && text[i] !== ">") {
      if (SPACE.test(text[i]) || text[i] === "/") {
        i++;
        continue;
      }
      const from = i++; // at least one character, even "="
      skip((c) => SPACE.test(c) || c === "/" || c === ">" || c === "=");
      const key = lower.slice(from, i);
      let value = "";
      skip((c) => !SPACE.test(c));
      if (text[i] === "=") {
        i++;
        skip((c) => !SPACE.test(c));
        const quote = text[i];
        if (quote === '"' || quote === "'") {
          const start = ++i;
          i = after(quote);
          value = text.slice(start, i - 1);
        } else {
          value = text.slice(skip((c) => SPACE.test(c) || c === ">"), i);
        }
      }
      if (name === "meta" && !Object.hasOwn(attributes, key)) attributes[key] = value;
    }
    if (i >= text.length) break; // the tag never ends
    if (["script", "style", "title", "noscript", "template"].includes(name)) i = after(`</${name}`);
    else if (attributes["http-equiv"]?.trim().toLowerCase() === "content-security-policy" && attributes.content) {
      found.push(attributes.content.replace(/&(?:#39|#x27|#34|apos|quot|amp);/gi, (e) => ENTITIES[e.toLowerCase()]));
    }
  }
  return found;
}

function policyAllows(res) {
  return [res.headers["content-security-policy"], ...metaPolicies(res.text)].filter(Boolean).every((policy) => {
    const d = Object.fromEntries(String(policy).split(";").map((p) => p.trim().split(/\s+/)).filter((p) => p[0]).map(([k, ...v]) => [k.toLowerCase(), v]));
    const scripts = d["script-src-elem"] ?? d["script-src"] ?? d["default-src"];
    const styles = d["style-src-elem"] ?? d["style-src"] ?? d["default-src"];
    return (!scripts || scripts.some((s) => s === "https://twoyoo.com" || s === "*" || s === "https:")) && (!styles || styles.includes("'unsafe-inline'"));
  });
}

export const AT_ONCE = 5;
let visiting = 0;

export async function verifySite(pageUrl, deps = {}) {
  const url = publicUrl(pageUrl);
  if (!url) return { ok: false, error: "Give a public https address on the default port. For localhost, run: curl -s http://localhost:3000/api/connect/session" };
  if (visiting >= AT_ONCE) return { ok: false, error: "Busy checking other sites. Try again in a moment." };
  visiting++;
  try {
    return await visit(url, deps);
  } finally {
    visiting--;
  }
}

async function visit(url, deps) {
  const checks = [];
  const check = (name, ok, fix) => checks.push(ok ? { name, result: "pass" } : { name, result: "fail", fix });
  const get = async (path) => {
    try {
      return await safeGet(new URL(path, url), { lookup: resolveName, ...deps });
    } catch {
      return null;
    }
  };
  const page = await get(url.href);
  check("The page answers 200 without a redirect", page?.status === 200, "Give the final https address of a public page that has the button.");
  if (page?.status === 200) {
    check("The page loads the button", /connect-button\.js|twoyoo\.com\/connect\.js|data-twoyoo-connect/.test(page.text), 'Add <span id="connect-agent"></span> and <script src="/connect-button.js"></script> to the page.');
    check("The Content-Security-Policy allows the button", policyAllows(page), "Allow script-src https://twoyoo.com and style-src-elem 'unsafe-inline'.");
  }
  const session = await get("/api/connect/session");
  let clientId;
  try {
    clientId = JSON.parse(session.text).button.clientId;
  } catch {}
  const valid = (v) => typeof v === "string" && /^tyc_[a-z2-7]{16}$/.test(v);
  check("The server issues button parameters", session?.status === 200 && valid(clientId), "Mount the handlers and set TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET in the server's environment.");
  const proof = await get("/.well-known/twoyoo-client.json");
  let proven;
  try {
    proven = JSON.parse(proof.text).client_id;
  } catch {}
  check("The domain proof file is served and matches", proof?.status === 200 && valid(proven) && (!clientId || proven === clientId), "Serve /.well-known/twoyoo-client.json with your client ID and no redirect, or use the DNS record.");
  return {
    ok: checks.every((c) => c.result === "pass"),
    checks,
    not_checked: ["The passkey confirmation and the first message: a person completes those.", "Your handlers, authorization and limits."],
  };
}
