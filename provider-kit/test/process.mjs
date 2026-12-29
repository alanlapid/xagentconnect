// One process of a provider or of a site that runs as several, on a store that they share. processes.test.mjs starts them, and
// has each kill itself, as kill -9 does, after one write or another. Not a test by itself.
import { appendFileSync } from "node:fs";
import { createPostgresStore, POSTGRES_SCHEMA } from "../src/store.mjs";
import { createKeyRing } from "../src/index.mjs";

/** where: { file } for SQLite, or { url, schema, driver } for Postgres. */
export async function openStore(where, now) {
  if (where.file) return (await import("../standalone/sqlite-store.mjs")).createSqliteStore(where.file, { now });
  const pg = (await import(where.driver ?? "pg")).default, pool = new pg.Pool({ connectionString: where.url, options: `-c search_path=${where.schema}`, max: 6 }); pool.on("error", () => {});
  if (where.make) { await pool.query(`create schema ${where.schema}`); await pool.query(POSTGRES_SCHEMA); }
  return { ...createPostgresStore((text, params) => pool.query(text, params), { now }), close: () => pool.end() };
}

if (process.env.XAC_PROCESS) {
  const o = JSON.parse(process.env.XAC_PROCESS); let clock = o.clock, left = Infinity; const now = () => Date.now() + clock;
  process.on("message", m => { if (m.clock !== undefined) clock = m.clock; if (m.dieAfter !== undefined) left = m.dieAfter; process.send({ done: m.id }); }); process.on("disconnect", () => process.exit());
  const real = await openStore(o.where, now), store = { ...real };
  // Counted once it is written: what comes after it never happens in this process.
  for (const k of ["create", "replace", "take", "count"]) store[k] = async (...a) => { const v = await real[k](...a); if (v !== false && v !== null && --left <= 0) process.kill(process.pid, "SIGKILL"), await new Promise(() => {}); return v; };
  const onError = (e, where) => process.send({ error: `${where}: ${e.message}` }); let served;
  if (o.role === "provider") {
    const { startProvider } = await import("../../examples/mandates/provider.mjs"), team = o.team ? (await import("../../examples/teams/run.mjs")).TEAM.provider : {}, session = r => /(?:^|; )session=(\w+)-([\w-]+)/.exec(r.headers.get("cookie") ?? "");
    served = await startProvider({ people: o.people, sites: o.sites, now, store, keys: createKeyRing({ keys: [o.key], endorsements: [] }, { now }), pairwiseSecret: o.secret, onError, ...team,
      local: { browserOrigin: o.browserOrigin, origins: o.sites }, auth: { owner: async r => { const s = session(r); return s ? { id: s[1], session: s[2] } : null; }, signInUrl: () => "/enter", passkeys: async id => o.people[id]?.passkeys ?? [], recovering: async () => false },
      wrap: next => (req, res) => { const as = req.url.startsWith("/enter") && new URL(req.url, "http://x").searchParams.get("as"); return as ? void res.writeHead(200, { "set-cookie": `session=${as}-only; HttpOnly; SameSite=Lax; Path=/` }).end("Signed in.") : next(req, res); } });
  } else {
    const { startCharger } = await import("../../examples/mandates/charger.mjs"), { rulesFile } = await import("../../site-kit/src/index.mjs");
    served = await startCharger({ providers: o.providers, now, store, keys: [o.key], onError, ...(o.team ? (await import("../../examples/teams/run.mjs")).TEAM.site : {}), local: { browserOrigin: o.browserOrigin, origins: o.providers }, field: { rules: [rulesFile({ origin: o.origin, draft: { exit_tools: ["cancel_charger"], exit_url: `${o.origin}/account`, rules: [] }, now: o.since })], staff: () => null }, // one file for all of them
      after: async (name, { approvalId }) => { appendFileSync(o.effects, `${name} ${approvalId}\n`); } });
  }
  process.send({ port: Number(new URL(served.browserOrigin).port) });
}
