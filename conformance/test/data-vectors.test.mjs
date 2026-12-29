// The vectors and schemas of proposal 0008. The reader here follows the text of sections 4 and 6: the published schemas,
// and by hand what they cannot say. It exists to check the vectors, not to be used. Then both kits read the same cases.
import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "../lib/validate.mjs";
import { fits, read, schemas as all } from "./v03-reader.mjs";
import * as provider from "../../provider-kit/src/data-rules.mjs";
import * as site from "../../site-kit/src/data-rules.mjs";

const { cases } = JSON.parse(read("drafts/v0.3/vectors/data-cases.json")), of = kind => cases.filter(c => c.kind === kind);
const hides = s => /[\u00a0\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufe00-\ufe0f\ufeff]|[\u0000-\u001f\u007f-\u009f]/.test(s) || !s.isWellFormed();
const texts = v => typeof v === "string" ? [v] : v !== null && typeof v === "object" ? Object.values(v).flatMap(texts) : []; // the schemas say how long a line is, and not that a choice is there once

const requested = d => fits("data-request", d) && !texts(d).some(hides) && new Set(d[0].items.map(i => i.name)).size === d[0].items.length && d[0].items.flatMap(i => [i, i.less ?? {}]).every(i => !(i.minimum > i.maximum) && new Set(i.choices).size === (i.choices ?? []).length);
const RULE = { text: (v, d) => typeof v === "string" && [...v].length <= (d.max_length ?? 200) && v.trim() !== "" && !hides(v), integer: (v, d) => Number.isSafeInteger(v) && !(v < d.minimum) && !(v > d.maximum), date: v => /^\d{4}-\d\d-\d\d$/.test(v) && new Date(Date.UTC(...v.split("-").map((n, i) => n - (i === 1)))).toISOString().startsWith(v),
  time: v => /^\d\d:\d\d$/.test(v) && v < "24:00" && v.slice(3) < "60", choice: (v, d) => d.choices.indexOf(v) >= 0, boolean: v => v === true || v === false, email: v => v.length <= 200 && v.split("@").length === 2 && !/[\s,;<>]/.test(v) && !v.startsWith("@") && !v.endsWith("@"), tel: v => v.length <= 40 && /\d/.test(v) && !/[^\d +()-]/.test(v) };
const answered = (r, d) => fits("data-answer", d) && Object.entries(d[0].data).every(([name, x]) => { if (!fits("data-given", x)) return false; const i = r.items.filter(i => i.name === name)[0], as = x.form === "less" ? i?.less : i; return as !== undefined && RULE[as.type](x.value, as); });

test("0008: each case, read from the text and from the schemas", () => {
  for (const { id, name, input: x } of of("request")) assert.equal(requested(x.authorization_details), cases.find(c => c.id === id).expected.accepted, `${id}: ${name}`);
  for (const c of of("value")) assert.equal(RULE[c.input.datum.type](c.input.value, c.input.datum), c.expected.accepted, `${c.id}: ${c.name}`);
  for (const c of of("answer")) assert.equal(answered(c.input.request, c.input.authorization_details), c.expected.accepted, `${c.id}: ${c.name}`);
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length); for (const k of ["request", "value", "answer"]) for (const yes of [true, false]) assert.ok(of(k).some(c => c.expected.accepted === yes));
});
for (const [who, kit] of Object.entries({ provider, site })) test(`0008: each case, read by the ${who} kit`, () => {
  for (const c of of("request")) assert.equal(kit.requestProblem(c.input.authorization_details) === null, c.expected.accepted, `${c.id}: ${c.name}`);
  for (const c of of("value")) assert.equal(kit.isValue(c.input.datum, c.input.value), c.expected.accepted, `${c.id}: ${c.name}`);
  for (const c of of("answer")) assert.equal(kit.readAnswer(c.input.request, c.input.authorization_details) !== null, c.expected.accepted, `${c.id}: ${c.name}`);
});
test("0008: the examples of the proposal fit the schemas", () => {
  const [ask, answer] = [...read("proposals/0008-data-for-one-task.md").matchAll(/```json\n([\s\S]*?)```/g)].map(m => JSON.parse(`{${m[1]}}`).authorization_details);
  assert.deepEqual(validate(all["data-request"], ask), []); assert.deepEqual(validate(all["data-answer"], answer), []); assert.notEqual(site.readAnswer(ask[0], answer), null);
});
