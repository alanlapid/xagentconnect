import { readdirSync, readFileSync } from "node:fs";

/** Paths answered by the function. Everything else is a static file of ../site. */
export const FUNCTION_PATHS = "^/(api/demo/[a-z]+|api/try/[a-z]+|api/twoyoo|api/mcp|api/lookup|twoyoo/callback|\\.well-known/twoyoo-client\\.json)$";

const site = (f) => new URL(`../../site/${f}`, import.meta.url);

/** build.py writes the policy of the pages, in a meta tag of each. The header repeats it, before a byte of the page is read, and adds what a meta tag cannot say. */
const POLICY = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(readFileSync(site("index.html"), "utf8"))[1];

export const STATIC_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": `${POLICY}; frame-ancestors 'none'`,
  // no page opens or answers to a window of another site: connecting is a redirect
  "cross-origin-opener-policy": "same-origin",
  // the demo creates and uses passkeys, on this origin only; the pages need nothing else of the device
  "permissions-policy": "publickey-credentials-create=(self), publickey-credentials-get=(self), accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=()",
};

/**
 * The button's script by version (connectagent.py). Any site may read it, so that `integrity` works from anywhere, and
 * once a version has a release date it is cached for good: until then the build may still change it. Exact paths: a
 * version that does not exist is never cached.
 */
const RELEASES = JSON.parse(readFileSync(new URL("../../brand/button/releases.json", import.meta.url), "utf8"));
/** Drawings are not pages: some official logos carry their own <style>, which the policy of the pages would switch off. */
const DRAWINGS = { src: "^/.*\\.svg$", headers: { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } };
/** Fonts carry a hash of their content in the name (site/fonts), so a name never means two files. */
const FONTS = { src: "^/fonts/[a-z-]+\\.[0-9a-f]{10}\\.woff2$", headers: { "cache-control": "public, max-age=31536000, immutable" } };
/** The provider directory, for tools and for pages of any site. Its logos are packed again by us: images and nothing else. */
const DIRECTORY = { src: "^/directory/(index\\.json|provider\\.schema\\.json|logos/[a-z0-9.-]+\\.png)$", headers: { "access-control-allow-origin": "*" } };
export const FILE_HEADERS = [DRAWINGS, FONTS, DIRECTORY, ...fileHeaders(RELEASES)];
export function fileHeaders(releases) {
  return releases.map(({ version, released }) => ({
    src: `^/button/v${version.replaceAll(".", "\\.")}/connect-agent\\.js$`,
    headers: { "access-control-allow-origin": "*", ...(released && { "cache-control": "public, max-age=31536000, immutable" }) },
  }));
}

/** The headers of a file, for the local server. */
export const headersOf = (path) => Object.assign({}, STATIC_HEADERS, ...FILE_HEADERS.filter((r) => new RegExp(r.src).test(path)).map((r) => r.headers));

/**
 * Every page has one address, without .html (/privacy, /demo, /developers/kit); the files keep it. Older addresses
 * (moved.json) redirect, except in Markdown: a tool that does not follow redirects still gets the text.
 */
const MOVED = JSON.parse(readFileSync(new URL("./moved.json", import.meta.url), "utf8"));
const PAGES = readdirSync(site("")).filter((f) => f.endsWith(".html")).map((f) => f.slice(0, -5)).filter((f) => !["index", "404", "developers"].includes(f) && !(f in MOVED)).join("|");
export const PAGE_ROUTES = [
  ...Object.entries(MOVED).flatMap(([old, now]) => [
    { src: `^/${old}(\\.html|/)?$`, status: 308, headers: { Location: `/${now}` } },
    { src: `^/${old}\\.md$`, dest: `/${now}.md` },
  ]),
  { src: "^/(developers(?:/[a-z-]+)?)(?:\\.html|/)$", status: 308, headers: { Location: "/$1" } },
  { src: "^/(developers(?:/[a-z-]+)?)$", dest: "/$1.html" },
  // each version of the specification has its folder (specification, section 2.1)
  { src: "^/(spec/(?:latest|\\d+\\.\\d+))/?$", dest: "/$1/index.html" },
  { src: "^/index(?:\\.html)?$", status: 308, headers: { Location: "/" } },
  { src: `^/(${PAGES})(?:\\.html|/)$`, status: 308, headers: { Location: "/$1" } },
  { src: `^/(${PAGES})$`, dest: "/$1.html" },
];

/** The same rules for the local server: { location } to redirect, or { path } of the file. */
export function route(path) {
  for (const r of PAGE_ROUTES) {
    const m = new RegExp(r.src).exec(path);
    if (!m) continue;
    const to = (r.dest ?? r.headers.Location).replace("$1", () => m[1]);
    return r.dest ? { path: to } : { location: to };
  }
  return { path };
}
