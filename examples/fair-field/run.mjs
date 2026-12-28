#!/usr/bin/env node
// Rules, a hold, the ways out and an appeal, on this machine: node examples/fair-field/run.mjs plays both sides and tells
// each step. With --stay it only starts them, for you to use in a browser. See README.md.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { startDev, HANDLE, ISSUER } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape } from "../../provider-kit/test/person.mjs";
import { ORIGIN, startRestaurant } from "./restaurant.mjs";

export async function startAll({ port, sitePort, now, onError } = {}) {
  const at = sitePort ?? await freePort();
  const dev = await startDev({ port: port ?? await freePort(), now, onError, sites: { [ORIGIN]: `http://localhost:${at}` }, experimental: { field: true, messageProofs: true } });
  const site = await startRestaurant({ port: at, now, providers: { [ISSUER]: dev.browserOrigin } }).catch(async e => { await dev.close(); throw e; });
  return { dev, site, close: async () => { await site.close(); await dev.close(); } };
}

/** The whole story, with a person who has a software passkey. log: gets a line for each step. */
export async function play({ log = console.log } = {}) {
  let clock = 0; const all = await startAll({ now: () => Date.now() + clock }), { dev, site } = all, person = browser(), P = `${dev.browserOrigin}/connections`, S = site.browserOrigin, wait = ms => new Promise(done => setTimeout(done, ms));
  const until = async (what, fn) => { for (let n = 0; n < 200; n++) { const v = await fn(); if (v) return v; await wait(25); } throw new Error(`it did not happen: ${what}`); };
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } });
    await person.go(S); const consent = await person.go(`${S}/agent/connect`, { form: { handle: HANDLE } }); await person.submit(consent);
    const [c] = await until("the connection", async () => { const l = await dev.provider.connections.list("owner"); return l.length && (await dev.provider.actions.tools("owner", l[0].id)).length ? l : null; });
    log("1. Connected with Connect Agent. The restaurant publishes its rule: at most two open bookings.");
    const act = async (tool, args) => { const { id } = await dev.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool, args, instruction: `${tool} ${Object.values(args)}` }); const page = await person.go(`${P}/proposals/${id}`); await person.submit(page); return { page: page.text, ...await until("an answer", async () => { const p = await dev.provider.actions.get("owner", id); return p.status === "approved" ? null : p; }) }; };
    for (const day of ["2027-03-05", "2027-03-06"]) { const r = await act("book_table", { day }); assert.equal(r.status, "sent"); assert.match(r.page, /At most two open bookings/); }
    log("2. Two bookings, each approved with a passkey. The rule was on the screen before approving.");
    assert.equal((await act("book_table", { day: "2027-03-07" })).status, "site_error"); assert.equal(site.bookings.size, 2);
    const [hold] = await dev.provider.holds.list("owner"); assert.equal(hold.state, "shown"); assert.equal(hold.inForce, true); assert.match((await person.go(`${P}/holds`)).text, /cancel_booking still works/);
    await assert.rejects(dev.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool: "book_table", args: { day: "2027-03-08" }, instruction: "another" }), { status: 409 });
    log(`3. The third one is held until ${hold.until}, with a signed notice, case ${hold.caseId}. Booking is no longer offered.`);
    assert.equal((await act("cancel_booking", { booking: "R-1" })).status, "sent"); assert.equal(site.bookings.size, 1);
    log("4. Cancelling works all the same, through the agent.");
    await person.go(`${S}/note`, { form: {} }); const [m] = await until("the message", async () => { const l = await dev.provider.messages.list("owner"); return l.length ? l : null; }); assert.match((await person.go(`${P}/messages/${m.id}`)).text, /Signed by this site/);
    log("5. Messages go on, and each one is signed by the restaurant.");
    await person.go(`${S}/agent/disconnect`, { form: {} }); assert.equal(await until("the end", async () => (await dev.provider.connections.list("owner")).length === 0), true);
    const stranger = browser(), taken = await stranger.go(`${S}/agent/appeals`, { form: { do: "object", case_id: hold.caseId, text: "The third one was to change the second." } }), code = unescape(/<strong>([\w-]+)<\/strong>/.exec(taken.text)[1]);
    log("6. Disconnected. From another browser, without an account or an agent, the person objects with the number of the case.");
    const team = browser(); await team.go(S); await team.go(`${S}/staff/enter`, { form: {} }); assert.match((await team.go(`${S}/staff`)).text, /to change the second/);
    await team.go(`${S}/staff/answer`, { form: { case: hold.caseId, outcome: "lifted", reason: "Right: it was a change." } });
    const seen = await stranger.go(`${S}/agent/appeals`, { form: { do: "look", case_id: hold.caseId, code } }); assert.match(seen.text, /Right: it was a change/);
    log("7. A person of the restaurant answers and lifts it. The answer is signed, and the person reads it with their code.");
    await person.submit(await person.go(`${S}/agent/connect`, { form: { handle: HANDLE } })); const [again] = await until("the connection", async () => { const l = await dev.provider.connections.list("owner"); return l.length && (await dev.provider.actions.tools("owner", l[0].id)).length ? l : null; }); c.id = again.id;
    assert.equal((await act("book_table", { day: "2027-03-07" })).status, "sent"); assert.equal((await dev.provider.holds.list("owner")).filter(h => h.inForce).length, 0);
    log("8. Connected again: booking works.");
    const held = async () => (await dev.provider.holds.list("owner")).filter(h => h.inForce).length;
    assert.equal((await act("book_table", { day: "2027-03-08" })).status, "site_error"); assert.equal(await held(), 0);
    log("9. One more is over the limit. It is refused, and nobody is held: an old booking never counts for a second hold.");
    assert.equal((await act("cancel_booking", { booking: "R-2" })).status, "sent"); assert.equal((await act("book_table", { day: "2027-03-09" })).status, "sent"); assert.equal((await act("book_table", { day: "2027-03-10" })).status, "site_error"); assert.equal(await held(), 1);
    clock += 25 * 3600_000; assert.equal(await held(), 0); assert.ok((await dev.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool: "book_table", args: { day: "2027-03-10" }, instruction: "book 2027-03-10" })).id);
    log("10. With new bookings over the limit there is a new hold. A day later it ended by itself, and booking is offered again.");
    return hold;
  } finally { await all.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (!process.argv.includes("--stay")) { await play(); console.log("All of it happened on this machine, with test keys."); }
  else {
    const { dev, site } = await startAll({ port: 4000, sitePort: 3000 });
    console.log(`For development, on this machine only. Ctrl+C to stop.

1. Open ${dev.browserOrigin}/account/setup and type this code:  ${dev.code}
2. Open ${site.browserOrigin} and press Connect Agent. Your agent is ${HANDLE}
3. At ${dev.browserOrigin}/ask ask for three bookings: the third one is held.
4. ${dev.browserOrigin}/connections/holds says why, how to leave and how to object. ${site.browserOrigin}/staff answers.`);
  }
}
