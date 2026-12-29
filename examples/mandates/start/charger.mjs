// The device. Its key and its count are in the file charger.json: nobody else may read it.
//   node charger.mjs register CODE      node charger.mjs charge north 30      node charger.mjs status
import { createHolder, fileState } from "xagentconnect-provider-kit/holder";

const ISSUER = "https://provider.test", HERE = "http://localhost:4000";
/** For this machine only: the provider has no https address here. On a real device leave `send` out. */
const send = async (url, init) => { const r = await fetch(url.replace(ISSUER, HERE), { redirect: "error", ...init }); return { status: r.status, headers: r.headers, text: await r.text() }; };
const holder = createHolder({ state: fileState("charger.json"), send });

const [what, a, b] = process.argv.slice(2);
try {
  if (what === "register") console.log(`Type these digits at your provider: ${(await holder.register({ issuer: ISSUER, code: a })).check}`);
  else if (what === "status") console.log(JSON.stringify(await holder.status(), null, 2));
  // purpose: your own word for what this is for. The same purpose is never done twice when the first may have been done.
  else if (what === "charge") console.log(await holder.use({ tool: "reserve_charger", arguments: { station: a, minutes: Number(b) }, purpose: `charge ${new Date().toISOString()}` }));
  else console.log("register CODE, charge STATION MINUTES, or status");
} catch (e) { console.error(`${e.code ?? "error"}: ${e.message}`); process.exitCode = 1; }
