#!/usr/bin/env node
// A case from the complaint to the decision of an arbiter, on this machine: node examples/fair-field/case.mjs plays all
// three sides and tells each step. The story without an arbiter is in run.mjs.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { HANDLE, ISSUER, startDev } from "../../provider-kit/dev/server.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { browser, freePort, unescape } from "../../provider-kit/test/person.mjs";
import { createArbiter, startArbiter } from "./arbiter.mjs";
import { ORIGIN, startRestaurant } from "./restaurant.mjs";

const ARBITER = "https://arbiter.example", CLIENT = `${ORIGIN}/.well-known/agent-client/client.json`;

export async function playCase({ log = console.log } = {}) {
  const at = await freePort(), key = newKey(), { entry } = createArbiter({ id: ARBITER, name: "Example Arbiter", url: `${ARBITER}/`, interest: "None. It is a test.", sites: [CLIENT], key });
  const dev = await startDev({ port: await freePort(), sites: { [ORIGIN]: `http://localhost:${at}` }, experimental: { field: true, messageProofs: true } }), site = await startRestaurant({ port: at, providers: { [ISSUER]: dev.browserOrigin }, arbiter: entry });
  const court = await startArbiter({ port: await freePort(), id: ARBITER, key, sites: [CLIENT], origins: { [ORIGIN]: site.browserOrigin, [ISSUER]: dev.browserOrigin } });
  const person = browser(), team = browser(), judge = browser(), P = `${dev.browserOrigin}/connections`, S = site.browserOrigin, A = court.browserOrigin, wait = ms => new Promise(done => setTimeout(done, ms));
  const until = async (what, fn) => { for (let n = 0; n < 200; n++) { const v = await fn(); if (v) return v; await wait(25); } throw new Error(`it did not happen: ${what}`); };
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); await person.go(S); await person.submit(await person.go(`${S}/agent/connect`, { form: { handle: HANDLE } }));
    const [c] = await until("the connection", async () => { const l = await dev.provider.connections.list("owner"); return l.length && (await dev.provider.actions.tools("owner", l[0].id)).length ? l : null; });
    const act = async (tool, args) => { const { id } = await dev.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool, args, instruction: `${tool} ${Object.values(args)}` }); await person.submit(await person.go(`${P}/proposals/${id}`)); return until("an answer", async () => { const p = await dev.provider.actions.get("owner", id); return p.status === "approved" ? null : p; }); };
    for (const day of ["2027-03-05", "2027-03-06", "2027-03-07"]) await act("book_table", { day });
    const [hold] = await dev.provider.holds.list("owner"); assert.equal(hold.inForce, true); log("1. The third booking is held. The rules of the restaurant name an arbiter, with its keys and what it says of its own interest.");
    await person.go(`${S}/agent/appeals`, { form: { do: "object", case_id: hold.caseId, text: "The third one was to change the second." } }); await team.go(S); await team.go(`${S}/staff/enter`, { form: {} });
    await team.go(`${S}/staff/answer`, { form: { case: hold.caseId, outcome: "upheld", reason: "There were three." } }); log("2. The person objects, and the restaurant says no, with its signature.");
    await act("cancel_booking", { booking: "R-1" }); const holds = await person.go(`${P}/holds`); assert.match(holds.text, /did not agree/); const link = unescape(/href="([^"]*\/file)"/.exec(holds.text)[1]);
    const ready = await person.go(new URL(link, P).href); assert.match(ready.text, /What is not/); const mine = (await person.submit(ready)).text.trim(); assert.ok(!Buffer.from(mine.split(".")[1], "base64url").toString().includes("change the second"));
    assert.match((await person.go(`${A}/give`, { form: { file: mine } })).text, /We have it/); log("3. With a passkey, the person downloads the file that their provider signed, and gives it to the arbiter. It has hashes and dates, and no words of theirs.");
    await judge.go(A); await judge.go(`${A}/enter`, { form: {} }); const open = async () => { const l = await judge.go(`${A}/cases`); return judge.go(new URL(unescape(/href="(\/case[^"]*)"/.exec(l.text)[1]), A).href); };
    assert.match((await open()).text, /call [\w-]+: one side says so/); const theirs = (await team.go(`${S}/staff/file`, { form: { case: hold.caseId } })).text.trim(); await judge.go(`${A}/give`, { form: { file: theirs } });
    const seen = await open(); assert.match(seen.text, /call [\w-]+: a third party can check it/); assert.match(seen.text, /Files of: the provider and the site/); log("4. The restaurant gives its file too, with the call that the provider signed. Now the arbiter can check it without believing either side.");
    await judge.submit(seen, { change: { reason: "The person was changing a booking.", outcome: "lifted" } }); assert.match((await open()).text, /Decided by noa: lifted. The site: taken. The provider: taken./); log("5. A person at the arbiter lifts the hold and signs it. The decision goes to both sides, to the addresses that they publish.");
    const [after] = await dev.provider.holds.list("owner"); assert.deepEqual([after.inForce, after.decision, after.opposed], [false, "lifted", true]); assert.match((await person.go(`${P}/holds`)).text, /There are opposed decisions/);
    assert.equal((await act("book_table", { day: "2027-03-08" })).status, "sent"); log("6. Booking works again at once. The two opposed decisions are both kept and both shown.");
    return { mine, theirs, hold: after };
  } finally { await court.close(); await site.close(); await dev.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) { await playCase(); console.log("All of it happened on this machine, with test keys."); }
