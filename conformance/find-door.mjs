#!/usr/bin/env node
// Looks for the door of a site (proposal 0012, a module of v0.2). Node 20 or later, no dependencies. See README.md.
//   node conformance/find-door.mjs shop.example [--version 0.1] [--json] [--map https://host=http://localhost:PORT]
// Exit code: 0 there is a door, 1 there is none, 2 bad usage, 3 what is there is wrong or out of reach.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { findDoor } from "./lib/door.mjs";
import { printable } from "./lib/context.mjs";
import { safeFetch } from "./lib/safe-fetch.mjs";

export async function main(argv, { say = line => console.log(line), complain = line => console.error(line) } = {}) {
  const versions = [], map = {}; let host, json = false, r;
  try {
    for (let i = 0; i < argv.length; i++) {
      const name = argv[i], value = () => { if (argv[i + 1] === undefined) throw new Error(`${name} needs a value`); return argv[++i]; };
      if (name === "--json") json = true; else if (name === "--version") versions.push(value());
      else if (name === "--map") { const [from, to] = value().split("="); map[new URL(from).origin] = new URL(to).origin; }
      else if (name.startsWith("-") || host !== undefined) throw new Error(`unknown option ${name}`); else host = name;
    }
    if (host === undefined) throw new Error("find-door.mjs <host> [--version 0.1] [--json]");
    const mapped = async (url, init) => { const u = new URL(url), to = map[u.origin]; if (!to) return safeFetch(url, init); const x = await fetch(to + u.pathname, { headers: init.headers, redirect: "manual", signal: AbortSignal.timeout(init.timeout) }); return { status: x.status, headers: x.headers, text: await x.text() }; };
    r = await findDoor(host, { ...(versions.length ? { versions } : {}), fetch: mapped });
  } catch (e) { complain(printable(e.message)); return 2; }
  if (json) say(JSON.stringify(r, null, 2));
  else if (r.state === "door") say(`${r.host}\nOpen this page to connect your agent: ${r.address}${r.speaks ? "" : "\nThe site lists no version in common with yours, so the page opens and the connection does not start."}\nThe site publishes this address. That does not say that the site is safe, verified or approved by anybody.`);
  else say(r.state === "none" ? `No door at ${hosts(r)}.` : `Something is wrong at ${r.host}: ${printable(r.why)}.`);
  return { door: 0, none: 1, error: 3 }[r.state];
}
const hosts = r => [...new Set(r.tried.map(u => new URL(u).host))].join(" nor at ");

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
