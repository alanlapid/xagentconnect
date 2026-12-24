// Requests to addresses that somebody else chose (specification, section 10.1): https only, every address the name
// resolves to must be public, the connection goes to an address that was checked, no redirects, one deadline for
// everything, and a size limit. The starter kit and the checker each carry this file; npm test keeps them identical.
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const blocked = new BlockList(), global6 = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.31.196.0", 24], ["192.52.193.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["192.175.48.0", 24],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) blocked.addSubnet(net, bits, "ipv4");
// 2001::/23 holds Teredo and 2002::/16 is 6to4: both embed an IPv4 address.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["2620:4f:8000::", 48], ["3fff::", 20]]) blocked.addSubnet(net, bits, "ipv6");
global6.addSubnet("2000::", 3, "ipv6");

/** Global unicast only. Loopback, link-local, private, multicast, IPv4-mapped and NAT64 forms are all outside it. */
export function isPublicAddress(address) {
  const v = isIP(address);
  if (v === 4) return !blocked.check(address, "ipv4");
  return v === 6 && global6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}

const failure = (code, message) => Object.assign(new Error(message), { code });

/**
 * Fetches one URL. Answers { status, headers (a Headers), text, json (undefined if it is not JSON), size }.
 * Throws an error with a code: not_https, not_public, too_large, timeout, or the system's own (ENOTFOUND, ECONNRESET...).
 * onText(piece, headers): gets each new piece of the text, once; reading stops when it returns true. A server may leave
 * an event stream open.
 */
export async function safeFetch(url, { method = "GET", headers = {}, body, timeout = 10_000, limit = 256 * 1024, onText, lookup = dnsLookup, request = httpsRequest } = {}) {
  const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, "");
  if (u.protocol !== "https:") throw failure("not_https", "refused: not an https URL");
  if (u.username || u.password) throw failure("not_https", "refused: the URL holds credentials");
  let timer, req, late = false;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { late = true; const e = failure("timeout", `no complete answer in ${timeout / 1000} s`); reject(e); req?.destroy(e); }, timeout);
  });
  const answer = async () => {
    const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true, verbatim: true });
    if (late) throw failure("timeout", "the name did not resolve in time");
    // One private address among public ones is enough to refuse: which one would be used is not ours to guess.
    if (!found.length || !found.every(a => isPublicAddress(a.address))) throw failure("not_public", `refused: ${host} does not resolve to public addresses only`);
    return new Promise((resolve, reject) => {
      req = request(u, { method, agent: false, headers: { "user-agent": "xagentconnect/0.1", "accept-encoding": "identity", ...headers },
        // The addresses just checked, and no second look at the DNS.
        lookup: (_name, o, cb) => o.all ? cb(null, found) : cb(null, found[0].address, found[0].family) }, res => {
        const chunks = [], decoder = new TextDecoder(); let size = 0, over = false;
        const h = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2) try { h.append(res.rawHeaders[i], res.rawHeaders[i + 1]); } catch { /* a header no one can read */ }
        const finish = () => {
          if (over) return;
          over = true;
          const text = Buffer.concat(chunks).toString("utf8");
          let json; try { json = JSON.parse(text); } catch { /* the caller sees undefined */ }
          resolve({ status: res.statusCode, headers: h, text, json, size });
        };
        res.on("data", c => {
          if (over) return;
          if ((size += c.length) > limit) return req.destroy(failure("too_large", `the answer is larger than ${Math.floor(limit / 1024)} KB`));
          chunks.push(c);
          if (onText?.(decoder.decode(c, { stream: true }), h)) { finish(); req.destroy(); }
        });
        res.on("end", finish);
        res.on("aborted", () => { if (!over) reject(failure("ECONNRESET", "the connection was lost")); });
        res.on("error", e => { if (!over) reject(e); });
      });
      req.on("error", reject);
      req.end(body);
    });
  };
  const work = answer();
  work.catch(() => {}); // the deadline may have answered first
  try { return await Promise.race([deadline, work]); } finally { clearTimeout(timer); }
}
