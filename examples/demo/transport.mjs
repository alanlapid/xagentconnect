// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE.
// The protocol identifiers are real-looking https URLs (https://provider.test, https://shop.test).
// Nothing is resolved through DNS and nothing leaves this machine: the only requests that can be made
// are to the origins registered here, each of which is a plain-HTTP server on this machine: the two demo
// origins and, if you start the demo with --site or --provider, the one you are developing.
// This breaks the specification's HTTPS and address rules (10.1) on purpose. See README.md.
const LIMIT = 256 * 1024;

export function createTransport() {
  const origins = new Map();
  const find = url => {
    const u = new URL(url);
    const entry = origins.get(u.origin);
    if (!entry) throw new Error(`demo transport refuses ${u.origin}: not one of the demo origins`);
    return { u, entry };
  };
  return {
    add(origin, port, browserHost) { origins.set(origin, { local: `http://127.0.0.1:${port}`, browser: `http://${browserHost}:${port}` }); },
    /** Where a browser should go for a logical URL. */
    browserUrl(url) { const { u, entry } = find(url); return entry.browser + u.pathname + u.search; },
    /** done(text): stop reading once it returns true. A server may leave an event stream open after its answer. */
    async fetch(url, { timeout = 10_000, done, ...init } = {}) {
      const { u, entry } = find(url);
      const res = await fetch(entry.local + u.pathname + u.search, { redirect: "manual", signal: AbortSignal.timeout(timeout), ...init });
      const chunks = []; let size = 0;
      for await (const c of res.body ?? []) { if ((size += c.length) > LIMIT) throw new Error("response too large"); chunks.push(c); if (done?.(Buffer.concat(chunks).toString("utf8"), res)) break; }
      const text = Buffer.concat(chunks).toString("utf8");
      let json; try { json = JSON.parse(text); } catch {}
      return { status: res.status, headers: res.headers, text, json };
    },
  };
}
