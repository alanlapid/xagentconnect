/** Writes what the website serves from providers/: the list inside site/directory.html, site/directory/index.json and the logos. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DAY, load, ROOT } from "./state.mjs";
import { RULES } from "./names.mjs";

const ORIGIN = "https://xagentconnect.com";
const START = "<!-- directory:start -->", END = "<!-- directory:end -->";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const until = (s) => new Date(Date.parse(s.failingSince) + RULES.delistAfterDays * DAY).toISOString();
const NOTE = "Optional public directory. A provider does not need to be here for its agents to connect: the domain in a handle already names its provider. Order is alphabetical and nobody pays to appear.";

export function publish(root = ROOT) {
  const { entries, status, logos } = load(root);
  const listed = entries.filter((e) => status[e.domain]).sort((a, b) => a.name.localeCompare(b.name, "en") || (a.domain < b.domain ? -1 : 1));
  const out = `${root}site/directory`;
  rmSync(`${out}/logos`, { recursive: true, force: true });
  mkdirSync(`${out}/logos`, { recursive: true });
  for (const f of ["provider.schema.json", "directory.css"]) copyFileSync(`${root}directory/${f}`, `${out}/${f}`);
  for (const e of listed) if (logos.includes(e.domain)) copyFileSync(`${root}providers/logos/${e.domain}.png`, `${out}/logos/${e.domain}.png`);

  const index = listed.map((e) => {
    const s = status[e.domain];
    return { domain: e.domain, name: e.name, description: e.description, website: e.website, contact: e.contact, ...(logos.includes(e.domain) && { logo: `${ORIGIN}/directory/logos/${e.domain}.png` }),
      status: s.state, listed: s.listed, last_checked: s.checked, last_passed: s.passed, ...(s.connection && { connection_tested: s.connection }), ...(s.state === "attention" && { failing_since: s.failingSince, listed_until: until(s) }), checks: s.counts };
  });
  writeFileSync(`${out}/index.json`, `${JSON.stringify({ version: 1, note: NOTE, page: `${ORIGIN}/directory`, entry_schema: `${ORIGIN}/directory/provider.schema.json`, providers: index }, null, 2)}\n`);

  const item = (e) => {
    const s = status[e.domain], bad = s.state === "attention";
    const logo = logos.includes(e.domain) ? `<img src="/directory/logos/${e.domain}.png" alt="" width="56" height="56" loading="lazy">` : `<span class="initial" aria-hidden="true">${esc([...e.name][0].toUpperCase())}</span>`;
    return `<li>${logo}<div><h3 id="p-${e.domain.replaceAll(".", "-")}"><a href="${esc(e.website)}" rel="nofollow ugc noopener noreferrer"><bdi>${esc(e.name)}</bdi></a></h3><p class="dom">${e.domain}</p><p><bdi>${esc(e.description)}</bdi></p>`
      + `<p class="state${bad ? " attention" : ""}">${bad ? `Automated checks not passing since ${day(s.failingSince)}. Listed until ${day(until(s))} unless they pass again.` : `Automated checks passed on ${day(s.passed)}.`}${s.connection ? ` Real connection tested on ${day(s.connection)}.` : ""}</p></div></li>`;
  };
  const list = listed.length ? `<ul class="dirlist">${listed.map(item).join("")}</ul>` : '<p class="dirempty">The directory is open. The first providers to pass the checks appear here.</p>';
  const page = `${root}site/directory.html`;
  if (!existsSync(page)) return listed.length;
  const html = readFileSync(page, "utf8"), a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < a) throw new Error("site/directory.html has no place for the list: run python3 build.py");
  writeFileSync(page, html.slice(0, a + START.length) + list + html.slice(b));
  return listed.length;
}
