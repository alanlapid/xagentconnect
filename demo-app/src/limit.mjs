/**
 * Fixed-window counters in server memory: bounded, per instance, lost on restart. This is the first
 * line only; twoyoo enforces its own limits per connection (20 messages an hour, 100 a day). When a
 * limiter is full the oldest window goes, so a counter that must hold gets a limiter of its own: keys
 * that callers can multiply never share one with it.
 */
import { isIP } from "node:net";

export function createLimiter(now, max = 5000) {
  const windows = new Map();
  /** true if this hit, worth `cost`, is allowed */
  return function hit(key, limit, windowMs, cost = 1) {
    const t = now();
    let w = windows.get(key);
    if (!w || w.until <= t) {
      windows.delete(key);
      w = { n: 0, until: t + windowMs };
      windows.set(key, w);
      if (windows.size > max) windows.delete(windows.keys().next().value);
    }
    if (w.n + cost > limit) return false;
    w.n += cost;
    return true;
  };
}

/** Who a limit counts: an IPv4 address, or the /64 of an IPv6 one, since one customer holds at least that. */
export function network(address) {
  const ip = address.trim().split("%")[0];
  if (isIP(ip) !== 6) return ip;
  // the URL parser writes every form of an address the same way
  const [head, tail] = new URL(`http://[${ip}]/`).hostname.slice(1, -1).split("::").map((p) => (p ? p.split(":") : []));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  if (groups.slice(0, 6).join() === "0,0,0,0,0,ffff") {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** The caller's network, from the headers the host's proxy sets (Vercel overwrites these). */
export const callerOf = (req) => network(req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "");
