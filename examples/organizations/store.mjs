// State in one JSON file, replaced whole, and each document in a file of its own. One process only.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function write(path, data) {
  const file = openSync(`${path}.tmp`, "w", 0o600);
  // writeFileSync writes all of it or throws: a full disk never replaces a good file with half of one.
  try { writeFileSync(file, data); fsyncSync(file); } finally { closeSync(file); }
  renameSync(`${path}.tmp`, path);
  const directory = openSync(dirname(path), "r");
  try { fsyncSync(directory); } finally { closeSync(directory); }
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
