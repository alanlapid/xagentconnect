#!/usr/bin/env node
// Signing keys of a provider. The file it writes holds private keys: keep it in your secret manager, never in the repository.
//   node bin/keys.mjs create keys.json
//   node bin/keys.mjs rotate keys.json https://agents.example     publishes a new key; it signs two hours later
//   node bin/keys.mjs retire keys.json <kid>                      removes a key that no longer signs
//   node bin/keys.mjs compromise keys.json <kid>                  removes a stolen key and all it endorsed
//   node bin/keys.mjs list keys.json
// The secrets.json of standalone/ works in place of keys.json: only its key ring changes.
// After any change, give the new file to every instance of your provider.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { compromise, createKeyRing, newKey, retire, rotate } from "../src/keys.mjs";

const [command, file, value] = process.argv.slice(2);
const whole = () => JSON.parse(readFileSync(file, "utf8")), read = () => { const v = whole(); return v.keyRing ?? v; };
const save = ring => { createKeyRing(ring); const v = whole(); writeFileSync(`${file}.new`, JSON.stringify(v.keyRing ? { ...v, keyRing: ring } : ring, null, 2) + "\n", { mode: 0o600, flag: "wx" }); renameSync(`${file}.new`, file); };
try {
  if (!file) throw new Error("usage: keys.mjs create|rotate|retire|compromise|list <file> [issuer or kid]");
  if (command === "create") writeFileSync(file, JSON.stringify({ keys: [newKey()], endorsements: [] }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  else if (command === "rotate") { if (!/^https:\/\/[^/]+$/.test(value ?? "")) throw new Error("rotate needs your issuer, for example https://agents.example"); save(await rotate(read(), value)); }
  else if (command === "retire") save(retire(read(), value));
  else if (command === "compromise") save(compromise(read(), value));
  else if (command !== "list") throw new Error(`unknown command ${command}`);
  const ring = read(), current = createKeyRing(ring).current().kid;
  for (const k of ring.keys) console.log(`${k.kid}  ${k.kid === current ? "signs now" : k.activeFrom > Date.now() ? `signs from ${new Date(k.activeFrom).toISOString()}` : "published, no longer signs"}`);
} catch (e) { console.error(e.code === "EEXIST" ? `${file} exists already (or a change was interrupted: look for ${file}.new)` : e.message); process.exitCode = 1; }
