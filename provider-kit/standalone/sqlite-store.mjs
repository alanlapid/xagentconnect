// The kit's store in one SQLite file, for a provider that runs on one machine. It needs node:sqlite (Node 22.13 or later).
import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createPostgresStore } from "../src/store.mjs";

const SCHEMA = `pragma journal_mode = wal; pragma busy_timeout = 5000;
create table if not exists xac_records (seq integer primary key autoincrement, kind text not null, id text not null, value text not null, version integer not null default 1,
  grp text, due_at integer, expires_at integer, unique (kind, id));
create index if not exists xac_records_grp on xac_records (kind, grp, seq desc);
create index if not exists xac_records_due on xac_records (kind, due_at) where due_at is not null;
create index if not exists xac_records_expires on xac_records (expires_at) where expires_at is not null;
create table if not exists xac_counters (key text primary key, n integer not null, until integer not null);`;

export function createSqliteStore(file, options) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  if (file !== ":memory:") chmodSync(file, 0o600);
  const statements = new Map();
  // The statements are the same as for Postgres, without its type marks. Each one is atomic.
  const store = createPostgresStore((text, params) => {
    let s = statements.get(text);
    if (!s) statements.set(text, s = db.prepare(text.replaceAll("::jsonb", "")));
    return s.all(Object.fromEntries(params.map((v, i) => [`$${i + 1}`, v])));
  }, options);
  return { ...store, close: () => db.close() };
}
