#!/usr/bin/env node
// A machine that holds a mandate, from the command line (proposal 0016). The key is in the state file: keep it to yourself.
import { open, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createHolder, fileState } from "../src/holder.mjs";

const HELP = `xac-holder register https://provider.example CODE
xac-holder status
xac-holder use TOOL --purpose TEXT [--arguments '{"name":"value"}']
xac-holder resume              asks about a use that has no final answer
xac-holder settled PURPOSE     you looked at what became of a use that was unknown

--state FILE    where the key and the count are (${join("~", ".xac-holder.json")})`;
let values, args; try { ({ values, positionals: args } = parseArgs({ allowPositionals: true, options: { state: { type: "string" }, purpose: { type: "string" }, arguments: { type: "string" }, help: { type: "boolean", short: "h" } } })); } catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(2); }
const [what, ...rest] = args, file = values.state ?? join(homedir(), ".xac-holder.json"), lock = `${file}.lock`;
const run = {
  register: h => rest.length === 2 && h.register({ issuer: rest[0].replace(/\/$/, ""), code: rest[1] }).then(({ check }) => `Tell the owner these digits: ${check}`),
  status: h => rest.length === 0 && h.status().then(({ actions, ...s }) => JSON.stringify({ ...s, ...(actions ? { actions } : {}) }, null, 2)),
  use: h => rest.length === 1 && values.purpose && h.use({ tool: rest[0], arguments: JSON.parse(values.arguments ?? "{}"), purpose: values.purpose }).then(r => JSON.stringify(r)),
  resume: h => rest.length === 0 && h.resume().then(r => JSON.stringify(r)),
  settled: h => rest.length === 1 && h.settled(rest[0]).then(() => "Noted."),
}[what];
if (values.help || !run) { console.log(HELP); process.exit(values.help ? 0 : 2); }
let mine;
try {
  // Two at once would use a number twice, which the provider takes for a copied key.
  mine = await open(lock, "wx").catch(e => { throw e.code === "EEXIST" ? new Error(`another one is running. If none is, delete ${lock}`) : e; });
  const said = await run(createHolder({ state: fileState(file) })); if (said === false || said === undefined || said === "") { console.error(HELP); process.exitCode = 2; } else console.log(said);
} catch (e) { console.error(`${e.code ? `${e.code}: ` : ""}${e.message}`); process.exitCode = 1; }
finally { if (mine) { await mine.close(); await unlink(lock); } }
