import test from "node:test";
import assert from "node:assert/strict";
import { play } from "../run.mjs";

test("the demo of rules, a hold, the ways out and an appeal, from start to end", { timeout: 60_000 }, async () => { const lines = []; await play({ log: l => lines.push(l) }); assert.equal(lines.length, 10); });
