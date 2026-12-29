// State in one JSON file, replaced whole, and each document in a file of its own. One process only.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { join } from "node:path";

function write(path, data) {
  const file = openSync(`${path}.tmp`, "w", 0o600);
  try { writeSync(file, data); fsyncSync(file); } finally { closeSync(file); }
  renameSync(`${path}.tmp`, path);
}

export function fileStore(directory) {
  mkdirSync(join(directory, "documents"), { recursive: true, mode: 0o700 });
  const state = join(directory, "state.json");
  return {
    load() {
      try { return JSON.parse(readFileSync(state, "utf8")); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; } // a damaged state stops the start
    },
    save: value => write(state, JSON.stringify(value)),
    keep: (id, bytes) => write(join(directory, "documents", id), bytes),
    bytes: id => readFileSync(join(directory, "documents", id)),
  };
}
