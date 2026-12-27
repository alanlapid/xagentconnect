// The playbook of a site (proposal 0007, section 4): what it may start with a connected agent, and within which limits.
// This file is the same in both starter kits; a test compares them. Everything in a playbook is the site's own claim.

export const VERSION = "1", MAX_PLAYBOOK = 16 * 1024;
/** What code can hold a site to, whatever its playbook says. */
export const MOST = { days: 14, keepDays: 30 };
export const IF_IGNORED = ["nothing_changes", "site_decides"];

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const line = (v, max) => typeof v === "string" && !!v.trim() && [...v].length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(v) && v.isWellFormed();
const whole = (v, from, to) => Number.isSafeInteger(v) && v >= from && v <= to;
/** Are there more than n levels of objects and arrays? */
const deeper = (v, n) => v !== null && typeof v === "object" && (n === 0 || Object.values(v).some(x => deeper(x, n - 1)));
export const isCategory = v => typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v);
/** The name of a datum. It may have "-", so that the autocomplete names of HTML fit, such as given-name. */
export const isDatumName = v => typeof v === "string" && /^[a-z0-9_-]{1,40}$/.test(v);
/** The autocomplete names of HTML that are cards, payments, passwords or codes, with "-" or "_". A question under one
 *  of them is never turned on. Code cannot know them all: the person still reads every question. */
const SECRET_NAME = /(?:^|[_-])(?:(?:cc(?:[_-]|num|csc|cvc|cvv|exp)|transaction[_-])|(?:cvc|cvv|csc|pin)(?:[_-]|$))|password|one[_-]?time[_-]?code/;
export const isSecretName = v => SECRET_NAME.test(v);
export const isTool = v => typeof v === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(v);
export const isSummary = v => line(v, 200);

/** What is wrong with the kind of a datum, or null. */
function kindProblem(d) {
  if (!isObject(d) || !line(d.label, 80)) return "a datum needs a label of at most 80 characters";
  if (d.type === "text") return d.max_length === undefined || whole(d.max_length, 1, 200) ? null : "max_length goes from 1 to 200";
  if (d.type === "integer") return [d.minimum, d.maximum].every(v => v === undefined || Number.isSafeInteger(v)) && !(d.minimum > d.maximum) ? null : "minimum and maximum are whole numbers";
  if (d.type === "choice") return Array.isArray(d.choices) && d.choices.length >= 2 && d.choices.length <= 12 && d.choices.every(v => line(v, 60)) && new Set(d.choices).size === d.choices.length ? null : "choices has 2 to 12 different texts of at most 60 characters";
  return ["date", "time", "email", "tel", "boolean"].includes(d.type) ? null : "the type of a datum is text, integer, boolean, date, time, email, tel or choice";
}

/** What is wrong with a value for this kind of datum, or null. */
export function valueProblem(d, v) {
  if (d.type === "integer") return whole(v, d.minimum ?? Number.MIN_SAFE_INTEGER, d.maximum ?? Number.MAX_SAFE_INTEGER) ? null : "a whole number within the limits is expected";
  if (d.type === "boolean") return typeof v === "boolean" ? null : "yes or no is expected";
  if (typeof v !== "string") return "a text is expected";
  if (d.type === "text") return line(v, d.max_length ?? 200) ? null : `one line of at most ${d.max_length ?? 200} characters is expected`;
  if (d.type === "choice") return d.choices.includes(v) ? null : "one of the choices is expected";
  if (d.type === "email") return v.length <= 254 && /^[\w.!#$%&'*+/=?^`{|}~-]{1,64}@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(v) ? null : "an email address such as ana@mail.example is expected";
  if (d.type === "tel") return /^\+[1-9]\d{6,14}$/.test(v) ? null : "a phone number with + and its country, without spaces, such as +34600000000, is expected";
  if (d.type === "time") return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : "a time such as 20:30 is expected";
  const t = /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(`${v}T00:00:00Z`) : NaN;
  return !Number.isNaN(+t) && t.toISOString().startsWith(v) ? null : "a date such as 2027-01-31 is expected";
}

function entryProblem(e) {
  if (!isCategory(e.category)) return "category has 1 to 40 lower case letters, digits or _";
  if (!line(e.title, 80)) return "title is one line of at most 80 characters";
  const l = e.limits;
  if (l !== undefined && !(isObject(l) && ["pending", "per_day", "max_days"].every(k => l[k] === undefined || whole(l[k], 1, 1000)))) return "limits holds pending, per_day and max_days, whole numbers from 1";
  if (e.move === "propose") {
    if (!line(e.reason, 200)) return "reason says in one line of at most 200 characters why the person gets it";
    return Array.isArray(e.tools) && e.tools.length > 0 && e.tools.length <= 10 && e.tools.every(isTool) && new Set(e.tools).size === e.tools.length ? null : "tools names 1 to 10 of your actions";
  }
  if (e.move === "ask") {
    if (!line(e.purpose, 200) || !line(e.benefit, 200)) return "purpose and benefit are lines of at most 200 characters";
    if (!whole(e.max_keep_days, 1, MOST.keepDays)) return `max_keep_days goes from 1 to ${MOST.keepDays}`;
    if (!isDatumName(e.datum?.name)) return "datum.name has 1 to 40 lower case letters, digits, _ or -";
    return kindProblem(e.datum) ?? (e.datum.less === undefined ? null : kindProblem(e.datum.less));
  }
  return null;
}

/** What is wrong with a playbook, or null. A move that is not known here is no error: it is never offered to anybody. */
export function playbookProblem(doc, clientId) {
  if (!isObject(doc)) return "a playbook is a JSON object";
  if (deeper(doc, 16)) return "it has more than 16 levels"; // also in members nobody knows: what walks through it later must not run out of stack
  if (doc.playbook_version !== VERSION) return `playbook_version is "${VERSION}"`;
  if (doc.client_id !== clientId) return "client_id is not the one of this site";
  if (!isCategory(doc.sector)) return "sector has 1 to 40 lower case letters, digits or _";
  if (!line(doc.objective, 280)) return "objective is one line of at most 280 characters";
  if (!Array.isArray(doc.moves) || !doc.moves.length || doc.moves.length > 20 || !doc.moves.every(isObject)) return "moves is a list of 1 to 20 objects";
  const seen = new Set();
  for (const [i, e] of doc.moves.entries()) {
    if (!["inform", "ask", "propose"].includes(e.move)) continue;
    const problem = entryProblem(e); if (problem) return `moves[${i}]: ${problem}`;
    if (seen.has(keyOf(e))) return `moves[${i}]: ${e.move} twice for the same category`; seen.add(keyOf(e));
  }
  return Buffer.byteLength(JSON.stringify(doc)) > MAX_PLAYBOOK ? "it is larger than 16 KB" : null;
}
export const keyOf = e => `${e.move}:${e.category}`;
/** The moves of a good playbook that this version knows. */
export const known = doc => doc.moves.filter(e => ["inform", "ask", "propose"].includes(e.move));
