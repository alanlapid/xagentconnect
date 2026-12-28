import test from "node:test";
import assert from "node:assert/strict";
import { play, startAll } from "../run.mjs";
import { HANDLE } from "../../../provider-kit/dev/server.mjs";
import { browser } from "../../../provider-kit/test/person.mjs";

test("the demo of rules, a hold, the ways out and an appeal, from start to end", { timeout: 60_000 }, async () => { const lines = []; await play({ log: l => lines.push(l) }); assert.equal(lines.length, 10); });

test("when the owner ends the connection at the provider, the restaurant says that it ended and offers the button again", { timeout: 60_000 }, async () => {
  const { dev, site, close } = await startAll({ onError() {} }), person = browser(), S = site.browserOrigin;
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); await person.go(S); await person.submit(await person.go(`${S}/agent/connect`, { form: { handle: HANDLE } }));
    const before = (await person.go(S)).text; assert.match(before, /Connected: <b>/); assert.doesNotMatch(before, /<connect-agent/);
    const [c] = await dev.provider.connections.list("owner"); await dev.provider.connections.end("owner", c.id);
    assert.notEqual((await person.go(`${S}/note`, { form: {} })).status, 200); // the site learns of it when it writes
    const after = (await person.go(S)).text; assert.doesNotMatch(after, /Connected:|Write to my agent/); assert.match(after, /the connection ended\. Connect it again/); assert.match(after, /<connect-agent action="\/agent\/connect">/);
    await person.submit(await person.go(`${S}/agent/connect`, { form: { handle: HANDLE } })); const again = (await person.go(S)).text; assert.match(again, /Connected: <b>/); assert.doesNotMatch(again, /the connection ended/);
  } finally { await close(); }
});
