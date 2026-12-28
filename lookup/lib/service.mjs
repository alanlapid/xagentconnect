/**
 * The lookup as a web answer, with limits, so that it cannot be used to hammer other people's servers: per caller, per
 * site asked about and in all, and one answer per domain kept for ten minutes. The counters and the cache live in the
 * memory of one instance: a first line, not a guarantee.
 */
import { createHash, randomBytes } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { safeFetch } from "../../conformance/lib/safe-fetch.mjs";
import { callerOf, createLimiter } from "../../demo-app/src/limit.mjs";
import { cleanDomain } from "./domain.mjs";
import { lookup } from "./lookup.mjs";

const HOUR = 60 * 60 * 1000, KEEP = 10 * 60 * 1000, MAX_KEPT = 500;
export const LIMITS = { caller: 20, site: 30, all: 600, running: 5 };

/** Many sites share a suffix (com.ar, github.io): under those, one more label tells them apart. */
export function siteOf(domain) {
  const labels = domain.split("."), [second, last] = labels.slice(-2);
  const shared = (last?.length === 2 && /^(ac|co|com|edu|gob|gov|net|org)$/.test(second)) || /^(github\.io|vercel\.app|pages\.dev|netlify\.app)$/.test(`${second}.${last}`);
  return labels.slice(shared ? -3 : -2).join(".");
}

/**
 * safeFetch with one resolution per name for a whole lookup, over the network and not on Node's thread pool: a name
 * server that never answers must not hold up the name lookups of the rest of the function.
 */
export function pinned({ resolver = new Resolver({ timeout: 2000, tries: 1 }), fetch = safeFetch } = {}) {
  const names = new Map();
  const resolve = async (host) => {
    const [v4, v6] = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    const found = [...(v4.value ?? []).map((address) => ({ address, family: 4 })), ...(v6.value ?? []).map((address) => ({ address, family: 6 }))];
    if (!found.length) throw Object.assign(new Error("the name did not resolve"), { code: "ENOTFOUND" });
    return found;
  };
  const lookup = (host) => { if (!names.has(host)) names.set(host, resolve(host)); return names.get(host); };
  return (url, options) => fetch(url, { ...options, lookup });
}

export function createLookupService({ now = () => Date.now(), run = (domain) => lookup(domain, { get: pinned() }), origin }) {
  const callers = createLimiter(now), sites = createLimiter(now), total = createLimiter(now, 1);
  const kept = new Map(), salt = randomBytes(32);
  let running = 0;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" } });

  return async function handle(req) {
    // POST from this site's own page: the domain stays out of address logs, and no other site can drive it from a browser
    if (req.method !== "POST" || req.headers.get("origin") !== origin || !(req.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "bad_request" }, 400);
    let domain = null;
    try {
      const text = await req.text();
      if (text.length <= 1024) domain = cleanDomain(JSON.parse(text)?.domain);
    } catch { /* answered below */ }
    if (!domain) return json({ error: "not_a_domain" }, 400);
    const who = createHash("sha256").update(salt).update(callerOf(req)).digest("base64url");
    if (!callers(who, LIMITS.caller, HOUR)) return json({ error: "rate_limited" }, 429);
    const old = kept.get(domain);
    if (old && old.until > now()) {
      try { return json(await old.answer); } catch { return json({ error: "lookup_failed" }, 502); }
    }
    if (running >= LIMITS.running) return json({ error: "busy" }, 429);
    // many names under one site count together
    if (!sites(siteOf(domain), LIMITS.site, HOUR) || !total("all", LIMITS.all, HOUR)) return json({ error: "rate_limited" }, 429);
    running++;
    const answer = Promise.resolve().then(() => run(domain)).finally(() => running--);
    kept.delete(domain);
    kept.set(domain, { until: now() + KEEP, answer });
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
    try { return json(await answer); } catch { kept.delete(domain); return json({ error: "failed" }, 502); }
  };
}
