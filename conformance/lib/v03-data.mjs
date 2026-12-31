// What a run can see of the data for one task (proposal 0008, a draft for 0.3) at a provider. The checker is the site: it
// asks for invented things, so nothing real has to leave. A site keeps its part inside: vectors are for that.
import { schema } from "./context.mjs";
import { validate } from "./validate.mjs";
import { randomToken } from "./jwt.mjs";

const S = "0008", DRAFT = "../drafts/v0.3/schemas/", TYPE = "agent_data_request", isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** Does this provider say that it has it (0008, 3)? */
export const offersData = m => Array.isArray(m.authorization_details_types_supported) && m.authorization_details_types_supported.includes(TYPE);

/** Without a connection: the two members of the metadata, and what the address says to somebody without a key. */
export async function checkData(c, m) {
  if (!offersData(m)) return;
  const wrong = validate(schema(`${DRAFT}data-provider-members`), m).slice(0, 4);
  if (!c.ok(S, `a provider that lists ${TYPE} publishes pushed_authorization_request_endpoint`, !wrong.length, wrong.join("; "))) return;
  const name = "pushed_authorization_request_endpoint refuses a request without client authentication";
  try { const r = await c.request(m.pushed_authorization_request_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `client_id=${encodeURIComponent(`https://${randomToken(6).toLowerCase().replace(/[^a-z]/g, "x")}.invalid/.well-known/agent-client/client.json`)}` });
    c.ok(S, name, [400, 401].includes(r.status) && typeof r.json?.error === "string", `status ${r.status}`, r.status === 429 ? "WARN" : "FAIL"); } catch (e) { c.broke(S, name, e); }
}

const item = (more = {}) => ({ name: "name", type: "text", label: "Name", purpose: "To see that it arrives", ...more });
const detail = (more = {}) => ({ type: TYPE, version: "1", task: "A test of the conformance checker", items: [item()], ...more });
/** Requests with one fault each: every rule of section 4 that a program can break. */
const FAULTS = () => [
  ["version 2", detail({ version: "2" })], ["no task", detail({ task: undefined })], ["a task of 81 characters", detail({ task: "x".repeat(81) })], ["a task of two lines", detail({ task: "One\nTwo" })],
  ["no items", detail({ items: [] })], ["11 items", detail({ items: Array.from({ length: 11 }, (_, n) => item({ name: `item-${n}` })) })], ["a name twice", detail({ items: [item(), item({ label: "Again" })] })],
  ...["current-password", "one-time-code", "webauthn", "cc-number", "transaction-amount"].map(name => [`the refused name ${name}`, detail({ items: [item({ name })] })]), ["a refused name beside a good one", detail({ items: [item(), item({ name: "cc-csc", required: false })] })],
  ["a name in capitals", detail({ items: [item({ name: "Name" })] })], ["an unknown type", detail({ items: [item({ type: "password" })] })], ["no purpose", detail({ items: [item({ purpose: undefined })] })], ["a purpose of 201 characters", detail({ items: [item({ purpose: "x".repeat(201) })] })],
  ["a label that changes the direction of the text", detail({ items: [item({ label: "Name\u202e" })] })], ["an invisible character in a label", detail({ items: [item({ label: "Na\u200bme" })] })], ["a choice with one option", detail({ items: [item({ type: "choice", choices: ["One"] })] })],
  ["a minimum over the maximum", detail({ items: [item({ type: "integer", minimum: 5, maximum: 4 })] })], ["max_length 201", detail({ items: [item({ max_length: 201 })] })], ["a less form without a label", detail({ items: [item({ less: { type: "text" } })] })],
  ["an unknown member of an item", detail({ items: [item({ [`x-${randomToken(4)}`]: true })] })], ["an unknown member", detail({ [`x-${randomToken(4)}`]: true })],
].map(([what, d]) => [what, JSON.stringify([d])]).concat([["two objects", JSON.stringify([detail(), detail()])], ["no list", JSON.stringify(detail())], ["no JSON", "none"]]);

/**
 * push(authorization_details, { id, auth }): a pushed request of a site of this check, right in everything else.
 * ids: { good, bare, open }: a site with a privacy notice, one without, and one without a key. auth(kind): faulty client authentication.
 */
export async function checkRequests(c, { push, ids, faultyAuth }) {
  const told = r => `status ${r.status}, error ${r.json?.error}`, good = JSON.stringify([detail()]); let busy = false;
  const refused = (r, ...errors) => [400, 401].includes(r.status) && typeof r.json?.error === "string" && r.json.request_uri === undefined && (!errors.length || errors.includes(r.json.error));
  const each = async (name, tries, ok) => { const wrong = []; let slow = false; for (const [what, send] of tries) { const r = await send(); if (r.status === 429) slow = busy = true; else if (!ok(r)) wrong.push(`${what}: ${told(r)}`); }
    c.ok(S, name, !wrong.length && !slow, wrong.join("; ") || "the provider answered 429, so not all of them were seen", wrong.length ? "FAIL" : "WARN"); };
  // The good one goes first: without it a refusal says nothing about its fault.
  const first = await push(good, { id: ids.good }); if (first.status === 429) { c.lacks("data"); c.skip(S, "requests for the data of one task", "the provider answered 429: run the check again later"); return false; }
  if (!c.ok(S, "a pushed request for the data of one task is taken with 201 and a request_uri", first.status === 201 && typeof first.json?.request_uri === "string" && first.json.request_uri !== "" && Number.isInteger(first.json.expires_in) && first.json.expires_in > 0, `${told(first)}; the refusals would prove nothing`)) return false;
  await each("a request that breaks a rule is refused whole with invalid_authorization_details", FAULTS().map(([what, d]) => [what, () => push(d, { id: ids.good })]), r => refused(r, "invalid_authorization_details"));
  await each("a request of a site without policy_uri is refused", [["no privacy notice", () => push(good, { id: ids.bare })]], r => refused(r));
  await each("a request of a site that did not authenticate with its key is refused", [["a public client", () => push(good, { id: ids.open, auth: {} })], ["no assertion", () => push(good, { id: ids.good, auth: {} })], ...faultyAuth().map(([what, auth]) => [`an assertion ${what}`, () => push(good, { id: ids.good, auth })])], r => refused(r));
  if (busy) c.lacks("rate-limited"); return true;
}

/** What the person is asked to give. The words are new in every run, so that they can be looked for wherever they must not be. */
export function wanted() {
  const word = `Test ${randomToken(8).replace(/[^A-Za-z]/g, "x")}`, zone = `Zone ${randomToken(8).replace(/[^A-Za-z]/g, "x")}`;
  const items = [item(), item({ name: "guests", type: "integer", label: "Guests", purpose: "To see a number", minimum: 1, maximum: 9 }), item({ name: "check-place", label: "Street", purpose: "To see the shorter form", less: { type: "text", label: "Only the zone" } }), item({ name: "tel", type: "tel", label: "Phone", purpose: "To see that it stays off", required: false })];
  return { items, details: JSON.stringify([detail({ items })]), secrets: [word, zone], expected: { name: { form: "full", value: word }, guests: { form: "full", value: 3 }, "check-place": { form: "less", value: zone } },
    text: `Name: ${word}\nGuests: 3\nStreet: choose to give less, only the zone: ${zone}\nPhone: leave it off, as it is` };
}
/** Is one of these texts in here, plainly or inside a JWT? */
export const leaks = (secrets, ...where) => where.filter(v => v !== undefined && v !== null).some(v => { const text = typeof v === "string" ? v : JSON.stringify(v), parts = text.match(/[A-Za-z0-9_-]{16,}/g) ?? [];
  return [text, (() => { try { return decodeURIComponent(text.replace(/\+/g, " ")); } catch { return ""; } })(), ...parts.map(p => Buffer.from(p, "base64url").toString("utf8"))].some(t => secrets.some(s => t.includes(s))); });

/** The token response of a connection that gave data (0008, 6). want: what wanted() made. */
export function checkAnswer(c, answer, want) {
  const list = answer.authorization_details, wrong = validate(schema(`${DRAFT}data-answer`), list ?? null).slice(0, 4);
  if (!c.ok(S, "the token response has the data in form: one object with type, version and data", !wrong.length, wrong.join("; "))) { c.lacks("data"); return; }
  const data = list[0].data, given = schema(`${DRAFT}data-given`), bad = [];
  for (const [name, v] of Object.entries(data)) { const asked = want.items.find(i => i.name === name); if (!asked) { bad.push(`${name} was not asked for`); continue; }
    const e = validate(given, v); if (e.length) { bad.push(`${name}: ${e[0]}`); continue; } const form = v.form === "less" ? asked.less : asked;
    if (!form) bad.push(`${name} has no shorter form`); else if (form.type === "integer" ? !(Number.isSafeInteger(v.value) && v.value >= form.minimum && v.value <= form.maximum) : typeof v.value !== "string") bad.push(`${name} is not of its type`); }
  c.ok(S, "it has only items that the site asked for, each with a value of its type", !bad.length, bad.join("; "));
  // The run cannot tell a person who typed something else from a provider that changed it: no pass, and no fault.
  const as = Object.entries(want.expected).filter(([k, v]) => !(isObject(data[k]) && data[k].form === v.form && data[k].value === v.value)).map(([k]) => k), more = Object.hasOwn(data, "tel") ? ["tel, which was to stay off"] : [];
  if (!c.ok(S, "the values are those that the page asked for, and the optional item stayed off", !as.length && !more.length, `different: ${[...as, ...more].join(", ")}. If the owner did what the page said, the provider changed it. This run cannot tell which, so this part counts as not done: repeat it`, "WARN")) c.lacks("data");
}
