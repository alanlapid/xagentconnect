// Requests to this machine and to nowhere else. The connection always goes to 127.0.0.1, whatever a name resolves to.
import http from "node:http";

/** The URL, if it is http on this machine. Otherwise it throws: the battery has no option that turns this off. */
export function loopback(value) {
  const u = new URL(value);
  if (u.protocol !== "http:" || u.username || u.password || !/^(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)$/.test(u.hostname))
    throw new Error(`refusing ${u.origin}: the battery talks only to http://localhost or http://127.0.0.1`);
  return u;
}

/** Follows no redirect. Answers { status, headers, text, json }. */
export async function request(value, { method = "GET", headers = {}, body } = {}) {
  const u = loopback(value);
  const r = await new Promise((done, failed) => {
    const q = http.request({ host: "127.0.0.1", port: u.port || 80, path: u.pathname + u.search, method, agent: false, timeout: 30_000,
      headers: { ...headers, host: u.host, ...(body === undefined ? {} : { "content-length": Buffer.byteLength(body) }) } }, res => {
      const chunks = []; res.on("data", c => chunks.push(c)); res.on("error", failed);
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    q.on("timeout", () => q.destroy(new Error("no answer in 30 seconds"))); q.on("error", failed); q.end(body);
  });
  try { r.json = JSON.parse(r.text); } catch { /* not JSON */ }
  return r;
}
