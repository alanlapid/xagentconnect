import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { ROOT } from "../lib/state.mjs";

export const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type, "latin1"), data]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(data.length); b.copy(o, 4); o.writeUInt32BE(crc32(b), b.length + 4); return o; };
export const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const ihdr = (w, h, colour = 6, depth = 8, interlace = 0) => { const b = Buffer.alloc(13); b.writeUInt32BE(w); b.writeUInt32BE(h, 4); b[8] = depth; b[9] = colour; b[12] = interlace; return chunk("IHDR", b); };
export const png = ({ w = 128, h = w, extra = [], tail = Buffer.alloc(0), raw = Buffer.alloc(h * (1 + w * 4)), head = ihdr(w, h) } = {}) => Buffer.concat([SIG, head, ...extra, chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)), tail]);

export const entry = (domain = "provider.example", more = {}) => ({ name: "Quiet Inbox", domain, website: `https://${domain}/`, description: "Personal agents for quiet people.", contact: `support@${domain}`, ...more });

export const T0 = Date.parse("2027-01-10T08:00:00Z");
/** The line that a maintainer records after a run with --connect. */
export const line = (domain, more = {}) => JSON.stringify({ report: "xagentconnect-conformance", reportVersion: 1, kind: "provider", provider: `https://${domain}`, environment: "public", verdict: "pass", missing: [], counts: { pass: 95, fail: 0, warn: 0, skip: 1 }, finishedAt: new Date(T0).toISOString(), tool: { name: "xac-check", version: "0.2.0" }, ...more });
const CONNECTED = ["provider.example", "loud.test", "first.test", "second.test", "quiet.test", "aaa.test", "blue.test", "cat.test"];

/** A copy of what the directory reads and writes, with nobody listed. connected: the domains whose real connection is recorded. */
export function workspace(connected = CONNECTED) {
  const root = `${mkdtempSync(join(tmpdir(), "xac-dir-"))}/`;
  for (const d of ["providers", "site"]) mkdirSync(root + d);
  cpSync(`${ROOT}directory`, `${root}directory`, { recursive: true });
  writeFileSync(`${root}providers/status.json`, "{}\n");
  writeFileSync(`${root}providers/decisions.json`, JSON.stringify({ blocked: [], distinct: [], connections: connected.map((domain) => ({ domain, tested: new Date(T0).toISOString() })) }));
  writeFileSync(`${root}site/directory.html`, "<p>top</p><!-- directory:start --><!-- directory:end --><p>end</p>");
  return root;
}

/** The internet: { "https://host/path": object | string | Buffer | { status, body } }. */
export const web = (files) => async (url) => {
  const f = files[url.href];
  if (f === undefined) throw new Error("ENOTFOUND");
  const body = f?.status ? f.body ?? "" : f;
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  return { status: f?.status ?? 200, headers: {}, bytes, text: bytes.toString("utf8") };
};
export const file = (d) => `https://${d}/.well-known/xagentconnect-provider.json`;
export const good = async () => ({ ran: true, verdict: "incomplete", passed: true, counts: { passed: 25, failed: 0, warnings: 1 }, failed: [] });
export const failing = async () => ({ ran: true, verdict: "fail", passed: false, counts: { passed: 20, failed: 1, warnings: 0 }, failed: [{ section: "4.2", name: "provider metadata is served", detail: "status 500" }] });
export const away = async () => ({ ran: true, verdict: "unreachable", unreachable: true, passed: false, counts: { passed: 3, failed: 1, warnings: 0 }, failed: [{ section: "4.2", name: "provider metadata is served", detail: "ETIMEDOUT" }] });
export const silent = async () => ({ ran: false });
