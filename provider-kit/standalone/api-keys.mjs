// server.mjs key add | list | remove: one key for each of your agents. See "A local API" in ../README.md.
import { parseArgs } from "node:util";
import { createApiKeys } from "../src/local-api.mjs";

const USAGE = `key add <name> [--may read,prepare,draft,end] [--agents you@your.example] [--sites shop=shop.example] [--tools hold_order] [--days 90] [--per-hour 20]
key list
key remove <name>`;

export async function keyCommand(args, { store, ownerId, say = console.log }) {
  const keys = createApiKeys({ store }), { values: v, positionals: [what, name, extra] } = parseArgs({ args, allowPositionals: true, options: Object.fromEntries(["may", "agents", "sites", "tools", "days", "per-hour"].map(o => [o, { type: "string" }])) });
  const list = t => t?.split(",").map(x => x.trim());
  if (extra !== undefined) throw new Error(USAGE);
  if (what === "add" && name) {
    const key = await keys.add({ ownerId, name, may: list(v.may), agents: list(v.agents), sites: v.sites === undefined ? undefined : Object.fromEntries(list(v.sites).map(s => { const at = s.indexOf("="); return [s.slice(0, Math.max(at, 0)), s.slice(at + 1)]; })), tools: list(v.tools),
      days: v.days === undefined ? undefined : Number(v.days), perHour: v["per-hour"] === undefined ? undefined : Number(v["per-hour"]) });
    say(`The key of ${name}. It is shown once:\n${key}`);
  } else if (what === "list" && !name) {
    const all = await keys.list(ownerId); if (!all.length) say("No keys.");
    for (const k of all) say(`${k.name}: ${k.may.join(", ")}; agents ${k.agents?.join(", ") ?? "all"}; sites ${k.sites ? Object.entries(k.sites).map(e => e.join("=")).join(", ") : "all"}; actions ${k.tools?.join(", ") ?? "all"}; until ${new Date(k.until).toISOString().slice(0, 10)}`);
  } else if (what === "remove" && name) say(await keys.remove(ownerId, name) ? `${name} has no key any more.` : `There was no key named ${name}.`);
  else throw new Error(USAGE);
}
