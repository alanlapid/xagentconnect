// The data for one task (proposal 0008): what a site may ask for, what a value may be, and what an answer may hold. Both
// sides read with the same rules. This file is the same in both starter kits; a test compares them.
export const DATA = "agent_data_request", DATA_VERSION = "1", MAX_REQUEST = 24 * 1024;

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), own = (o, k) => Object.hasOwn(o, k);
const only = (o, names) => Object.keys(o).find(k => !names.includes(k));
/** One line that hides nothing: no control, invisible or direction-changing character, and no space but the plain one. */
const isLine = (v, most) => typeof v === "string" && v.trim() !== "" && [...v].length <= most && !/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(v);
/** Names of secrets and of payments. A request with one of them is refused whole. */
const REFUSED = /^(current-password|new-password|one-time-code|webauthn|cc-.*|transaction-.*)$/;
const LIMITS = { text: ["max_length"], integer: ["minimum", "maximum"], date: [], time: [], choice: ["choices"], boolean: [], email: [], tel: [] };

function datumProblem(d, more, what) {
  if (!isObject(d)) return `${what} is not an object`;
  if (typeof d.type !== "string" || !own(LIMITS, d.type)) return `${what}: type`;
  const other = only(d, ["type", "label", ...more, ...LIMITS[d.type]]); if (other !== undefined) return `${what}: an unknown member`;
  if (!isLine(d.label, 80)) return `${what}: label`;
  if (own(d, "max_length") && !(Number.isInteger(d.max_length) && d.max_length >= 1 && d.max_length <= 200)) return `${what}: max_length`;
  for (const k of ["minimum", "maximum"]) if (own(d, k) && !Number.isSafeInteger(d[k])) return `${what}: ${k}`;
  if (d.minimum > d.maximum) return `${what}: minimum and maximum`;
  if (d.type === "choice" && !(Array.isArray(d.choices) && d.choices.length >= 2 && d.choices.length <= 12 && d.choices.every(c => isLine(c, 60)) && new Set(d.choices).size === d.choices.length)) return `${what}: choices`;
  return null;
}
function itemProblem(d, n) {
  const what = `item ${n + 1}`, bad = datumProblem(d, ["name", "purpose", "required", "less"], what); if (bad) return bad;
  if (typeof d.name !== "string" || !/^[a-z0-9_-]{1,40}$/.test(d.name)) return `${what}: name`;
  if (REFUSED.test(d.name)) return `${what}: ${d.name} may not be asked for`;
  if (!isLine(d.purpose, 200)) return `${what}: purpose`;
  if (own(d, "required") && typeof d.required !== "boolean") return `${what}: required`;
  return own(d, "less") ? datumProblem(d.less, [], `${what}: less`) : null;
}
/** What is wrong with the authorization_details of a request, or null. One wrong thing refuses all of it (section 4). */
export function requestProblem(details) {
  if (!Array.isArray(details) || details.length !== 1 || !isObject(details[0]) || details[0].type !== DATA) return `one entry, of the type ${DATA}`;
  const [r] = details; if (r.version !== DATA_VERSION) return "version";
  if (only(r, ["type", "version", "task", "items"]) !== undefined) return "an unknown member";
  if (!isLine(r.task, 80)) return "task";
  if (!Array.isArray(r.items) || r.items.length < 1 || r.items.length > 10) return "items: 1 to 10";
  for (const [n, d] of r.items.entries()) { const bad = itemProblem(d, n); if (bad) return bad; }
  return new Set(r.items.map(d => d.name)).size === r.items.length ? null : "items: a name is there twice";
}
const DAY_OF = v => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v); if (!m) return false; const t = new Date(`${v}T00:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v; };
const IS = {
  text: (v, d) => isLine(v, d.max_length ?? 200),
  integer: (v, d) => Number.isSafeInteger(v) && v >= (d.minimum ?? -Infinity) && v <= (d.maximum ?? Infinity),
  date: v => typeof v === "string" && DAY_OF(v), time: v => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
  choice: (v, d) => d.choices.includes(v), boolean: v => typeof v === "boolean",
  email: v => isLine(v, 200) && /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+$/.test(v), tel: v => typeof v === "string" && /^[0-9 +()-]{1,40}$/.test(v) && /\d/.test(v),
};
/** Is this a value of that item, or of its coarser form? */
export const isValue = (datum, value) => IS[datum.type](value, datum);
/** The form of an item that was named, or undefined if it has none. */
export const formOf = (item, form) => form === "full" ? item : form === "less" ? item.less : undefined;

/** What a site takes from the token response: a Map from name to { form, value }, or null. All of it or nothing (section 7). */
export function readAnswer(request, details) {
  const [a] = Array.isArray(details) && details.length === 1 ? details : [];
  if (!isObject(a) || a.type !== DATA || a.version !== DATA_VERSION || only(a, ["type", "version", "data"]) !== undefined || !isObject(a.data)) return null;
  const given = new Map();
  for (const [name, x] of Object.entries(a.data)) {
    const item = request.items.find(d => d.name === name), datum = item && isObject(x) && formOf(item, x.form);
    if (!datum || only(x, ["form", "value"]) !== undefined || !isValue(datum, x.value)) return null;
    given.set(name, { form: x.form, value: x.value });
  }
  return given;
}
