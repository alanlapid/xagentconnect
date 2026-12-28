import test from "node:test";
import assert from "node:assert/strict";
import { playCase } from "../case.mjs";

test("the demo of a case, from the complaint to the decision of a test arbiter", { timeout: 60_000 }, async () => { const lines = []; await playCase({ log: l => lines.push(l) }); assert.equal(lines.length, 6); });
