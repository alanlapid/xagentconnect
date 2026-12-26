#!/usr/bin/env node
// The signing keys of your site. The file holds private keys: keep it in your secret manager, never in the repository.
//   node bin/keys.mjs create site-keys.json
//   node bin/keys.mjs add site-keys.json          publishes a new key, which does not sign yet
//   node bin/keys.mjs use site-keys.json <kid>    signs with that key, an hour or more after it was published
//   node bin/keys.mjs remove site-keys.json <kid>
//   node bin/keys.mjs list site-keys.json
// The first key of the file signs. After any change, give the new file to every instance of your site.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { newKey } from "../src/jose.mjs";

const [command, file, kid] = process.argv.slice(2);
const read = () => JSON.parse(readFileSync(file, "utf8")).keys;
const save = (to, keys) => writeFileSync(to, JSON.stringify({ keys }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
const change = keys => { save(`${file}.new`, keys); renameSync(`${file}.new`, file); };
const known = keys => { const k = keys.find(x => x.kid === kid); if (!k) throw new Error("no such key"); return k; };
try {
  if (!file) throw new Error("usage: keys.mjs create|add|use|remove|list <file> [kid]");
  if (command === "create") save(file, [newKey()]);
  else if (command === "add") change([...read(), newKey()]);
  else if (command === "use") { const keys = read(), k = known(keys); change([k, ...keys.filter(x => x !== k)]); }
  else if (command === "remove") { const keys = read(); if (keys[0] === known(keys)) throw new Error("that key signs now: use another one first"); change(keys.filter(x => x.kid !== kid)); }
  else if (command !== "list") throw new Error(`unknown command ${command}`);
  read().forEach((k, i) => console.log(`${k.kid}  ${i ? "published" : "signs now"}`));
} catch (e) { console.error(e.code === "EEXIST" ? `${file} exists already (or a change was interrupted: look for ${file}.new)` : e.message); process.exitCode = 1; }
