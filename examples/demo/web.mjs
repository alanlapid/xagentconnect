// DEMONSTRATION ONLY. Small HTTP and HTML helpers. No protocol logic lives here.
import { randomBytes } from "node:crypto";

export const rand = (n = 24) => randomBytes(n).toString("base64url");

export const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Text with every invisible, control or bidirectional character written as a visible escape (spec 8.2 rule 2). */
export const visible = v => String(v).replace(/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`);

const STYLE = `body{font:15px/1.5 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1rem;color:#111;background:#fff}
.banner{background:#7a1f00;color:#fff;padding:.5rem .8rem;border-radius:4px;font-weight:600}
section{border:1px solid #ccc;border-radius:6px;padding:.2rem 1rem 1rem;margin:1rem 0}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.3rem .5rem;text-align:left;vertical-align:top}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f4f4;padding:.5rem;margin:.3rem 0}
input[type=text],select,textarea{font:inherit;width:100%;box-sizing:border-box;padding:.3rem}
button{font:inherit;padding:.4rem .9rem;margin:.4rem .4rem 0 0}mark{background:#ffd84d}.muted{color:#555}`;

export const page = (who, title, body, script = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} (demo ${esc(who)})</title><style>${STYLE}</style></head><body>
<p class="banner">DEMONSTRATION of xAgentConnect v0.1. Not production-safe. No real AI, no real accounts, no real orders.</p>
<p class="muted">${esc(who)}</p><h1>${esc(title)}</h1>${body}${script ? '<script src="/webauthn.js"></script>' : ""}</body></html>`;

export async function readBody(req, limit = 256 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { if ((size += c.length) > limit) throw Object.assign(new Error("request too large"), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}

export const cookies = req => Object.fromEntries((req.headers.cookie ?? "").split(";").map(p => p.trim().split("=")).filter(p => p.length === 2));
export const setCookie = (res, name, value) => res.setHeader("set-cookie", `${name}=${value}; HttpOnly; SameSite=Lax; Path=/`);

export function send(res, status, body = "", type = "text/html; charset=utf-8", headers = {}) {
  res.writeHead(status, {
    "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff",
    // "same-origin" rather than "no-referrer": with the latter, browsers send "Origin: null" on form posts.
    "referrer-policy": "same-origin", "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    ...headers,
  });
  res.end(body);
}
export const json = (res, status, value, headers) => send(res, status, value === undefined ? "" : JSON.stringify(value), "application/json", headers);
export const redirect = (res, location) => send(res, 303, "", "text/plain", { location });
