// The rules file of a site (proposal 0010, section 4): what it holds a connection to, and the ways out. This file is the
// same in both starter kits; a test compares them. Everything in a rules file is the site's own claim.
import { parseIJson } from "./i-json.mjs";

export const HOLD = "agent-hold+jwt", DELEGATED = "agent-hold-delegated+jwt", DECISION = "agent-hold-decision+jwt", CASE_FILE = "agent-case-file+jwt", CASE_REQUEST = "agent-case-request+jwt";
/** Members of _meta: the holds in force and the decisions, in a list of tools, and the hold that stopped a call. */
export const HOLDS = "com.xagentconnect/holds", DECISIONS = "com.xagentconnect/hold-decisions", HELD = "com.xagentconnect/hold";
/** A member of _meta in a call: a random value, so that nobody finds the arguments from the hash of the body by trying them. */
export const NONCE = "com.xagentconnect/nonce";
export const MAX_RULES = 32 * 1024;
/** Hours: the longest hold that one decision makes, and the longest of all. A case is kept until 30 days after its hold ended. */
export const ALONE = 24, LONGEST = 336, CASE_DAYS = 30, ANSWER_HOURS = 72;
/** A file for the arbiter: its size, the size of a decision or a signed piece in it, and how many pieces. */
export const MAX_FILE = 96 * 1024, MAX_INSIDE = 4 * 1024, PIECES = 20;
/**
 * When a hold is over at the latest, and when its case is over for everybody, 30 days after that, in seconds (section 8).
 * notice: the claims of its hold. No rule allows more than 14 days, so an `until` further away does not keep a case longer.
 */
export const holdEnd = notice => Math.min(notice.until, notice.iat + LONGEST * 3600), caseEnd = notice => holdEnd(notice) + CASE_DAYS * 86400;
export const COUNTED = ["rate", "quantity", "repeat"], KINDS = [...COUNTED, "form", "conduct"];

export const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
export const line = (v, max) => typeof v === "string" && !!v.trim() && [...v].length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(v) && v.isWellFormed();
/** Text of somebody else, for a line of a report: nothing in it can move, hide or break what is around it. */
export const plain = (v, max = 600) => { const t = String(typeof v === "string" ? v : JSON.stringify(v)).replace(/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`).replace(/ {2,}/g, " "); return t.length > max ? `${t.slice(0, max)}… (cut)` : t; };
/** Has it no other member than these? What an arbiter reads is closed, down to what is signed inside (section 8.1). */
export const only = (o, names) => Object.keys(o).every(k => names.includes(k));
const whole = (v, from, to = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= from && v <= to;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?(Z|[+-]\d\d:\d\d)$/;
export const isTime = v => typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v));
export const isHash = v => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
export const isRuleId = v => typeof v === "string" && /^[a-z0-9-]{1,40}$/.test(v);
export const isTool = v => typeof v === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(v), listOf = (v, ok, max) => Array.isArray(v) && v.length <= max && v.every(ok) && new Set(v).size === v.length;
/** An address of this origin as it is written: another parser must not read another host in it. */
const own = (v, origin) => { try { const u = new URL(v); return typeof v === "string" && u.href === v && u.origin === origin && !/[?#]/.test(v) && !u.username && !u.password; } catch { return false; } };
const party = v => { try { const u = new URL(v); return typeof v === "string" && u.protocol === "https:" && u.origin === v; } catch { return false; } };
const key = k => isObject(k) && k.kty === "EC" && k.crv === "P-256" && isHash(k.x) && isHash(k.y) && k.d === undefined && typeof k.kid === "string" && !!k.kid && [undefined, "sig"].includes(k.use) && [undefined, "ES256"].includes(k.alg);
const keys = v => Array.isArray(v?.keys) && v.keys.length > 0 && v.keys.length <= 10 && v.keys.every(key) && new Set(v.keys.map(k => k.kid)).size === v.keys.length;
/**
 * What looks like a host, an address or a handle in the words of a rule: a rule is for everybody alike, so it names nobody.
 * It is only a look: "Node.js courses" has one too. So it is a doubt for whoever writes the file, and no reason not to read it.
 */
const NAMES = /:\/\/|@[\p{L}\d]|(?<![\p{L}\d.-])[\p{L}\d-]{2,}(\.[\p{L}\d-]{2,})*\.\p{L}{2,}(?![\p{L}\d])/u;
/** A member such as "allowed_providers" or "denylist". No reader would apply it, and the button takes any provider (v0.1, A.4). */
const LISTS = /provider|issuer|operator|(allow|deny|block)(ed)?_?list/i;

/** Is one of these hosts the other, or under it? Then the arbiter is of the house. That it is on another domain shows nothing. */
export const kindred = (a, b) => { const [x, y] = [a, b].map(v => `.${new URL(v).hostname}`); return x.endsWith(y) || y.endsWith(x); };

function ruleProblem(r, exits) {
  if (!isObject(r) || !isRuleId(r.id)) return "a rule has an id of 1 to 40 lower case letters, digits or -";
  const at = `rule ${r.id}`, other = Object.keys(r).find(k => LISTS.test(k)); if (other) return `${at}: ${other} would tell providers apart`;
  if (!KINDS.includes(r.kind)) return `${at}: kind is ${KINDS.join(", ")}`;
  if (!Array.isArray(r.tools) || !r.tools.length || !listOf(r.tools, isTool, 50)) return `${at}: tools names 1 to 50 actions, each once`;
  const exit = r.tools.find(t => exits.includes(t)); if (exit) return `${at}: ${exit} is an exit tool, and no rule may stop it`;
  if (!line(r.text, 200)) return `${at}: text is one line of at most 200 characters`;
  if (!["refuse", "hold"].includes(r.then)) return `${at}: then is refuse or hold`;
  if (COUNTED.includes(r.kind)) {
    if (!whole(r.limit, 0)) return `${at}: limit is a whole number from 0`;
    if (!["connection", "provider"].includes(r.per)) return `${at}: per is connection or provider`;
    if (r.kind !== "quantity" && !whole(r.window_seconds, 1)) return `${at}: window_seconds is a whole number from 1`;
  }
  return r.then === "hold" && !whole(r.max_hold_hours, 1, LONGEST) ? `${at}: max_hold_hours goes from 1 to ${LONGEST}` : null;
}

/** Does this arbiter sign with a key that is also in this list? Then it is not somebody else (section 7.1). The numbers are compared: base64url can write the same 32 bytes in four ways. */
export const sharesKey = (arbiter, keys) => { const bytes = v => typeof v === "string" ? Buffer.from(v, "base64url").toString("base64url") : v, point = k => `${bytes(k?.x)}.${bytes(k?.y)}`, theirs = (Array.isArray(keys) ? keys : []).map(point); return !!arbiter?.jwks?.keys?.some(k => theirs.includes(point(k))); };

/** { doc, doubt } for a good rules file, or { problem }, in words. doubt: what its author should look at. text: exactly what was served. */
export function readRules(text, clientId) {
  const no = problem => ({ problem }), origin = new URL(clientId).origin;
  if (Buffer.byteLength(text) > MAX_RULES) return no("it is larger than 32 KB");
  let d; try { d = parseIJson(text, 16); } catch (e) { return no(`it cannot be read: ${e.message}`); }
  if (!isObject(d)) return no("a rules file is a JSON object");
  const other = Object.keys(d).find(k => LISTS.test(k)); if (other) return no(`${other} would tell providers apart`);
  if (!whole(d.rules_version, 1)) return no("rules_version is a whole number from 1");
  if (d.client_id !== clientId) return no("client_id is not the one of this site");
  if (!isTime(d.valid_from)) return no("valid_from is a time of RFC 3339");
  if (!listOf(d.exit_tools, isTool, 50)) return no("exit_tools is a list of your actions, possibly empty");
  if (!own(d.exit_url, origin)) return no("exit_url is an address of this site, without query or fragment");
  if (d.appeal_url !== undefined && !own(d.appeal_url, origin)) return no("appeal_url is an address of this site, without query or fragment");
  if (!Array.isArray(d.rules) || d.rules.length > 50) return no("rules is a list of at most 50");
  for (const r of d.rules) { const p = ruleProblem(r, d.exit_tools); if (p) return no(p); }
  if (new Set(d.rules.map(r => r.id)).size !== d.rules.length) return no("two rules have one id");
  if (d.rules.some(r => r.then === "hold") && d.appeal_url === undefined) return no("a rule can hold, so appeal_url is needed");
  if (d.arbiter !== undefined && !(isObject(d.arbiter) && party(d.arbiter.id) && line(d.arbiter.name, 200) && typeof d.arbiter.url === "string" && URL.canParse(d.arbiter.url) && new URL(d.arbiter.url).protocol === "https:" && keys(d.arbiter.jwks) && (d.arbiter.interest === undefined || line(d.arbiter.interest, 200)) && (d.arbiter.files_url === undefined || own(d.arbiter.files_url, d.arbiter.id)))) return no("arbiter has id, name, url and jwks with public keys, and, if they are there, interest in one line and files_url with the origin of its id");
  if (d.arbiter?.id === origin) return no("the arbiter is not the site");
  if (d.arbiter && Array.isArray(d.signers) && d.signers.some(s => isObject(s) && sharesKey(d.arbiter, s.jwks?.keys))) return no("the arbiter has a key of one of the signers, so it is not somebody else");
  if (d.signers !== undefined && !(Array.isArray(d.signers) && d.signers.length <= 5 && d.signers.every(s => isObject(s) && party(s.id) && line(s.name, 200) && keys(s.jwks) && s.may?.length > 0 && listOf(s.may, isRuleId, 50) && isTime(s.until)) && new Set(d.signers.map(s => s.id)).size === d.signers.length)) return no("signers is a list of at most 5, each with id, name, jwks, may and until");
  if (d.earlier !== undefined && !(Array.isArray(d.earlier) && d.earlier.length <= 50 && d.earlier.every(e => isObject(e) && whole(e.rules_version, 1) && e.rules_version < d.rules_version && isHash(e.s256) && own(e.url, origin) && isTime(e.valid_until)) && new Set(d.earlier.map(e => e.rules_version)).size === d.earlier.length)) return no("earlier lists each version before this one once, with rules_version, s256, url and valid_until");
  const named = d.rules.find(r => NAMES.test(r.text)), kin = d.arbiter && d.arbiter.interest === undefined && kindred(d.arbiter.id, origin);
  const doubt = named ? `rule ${named.id}: text names an address or a host, and a rule is for everybody alike. Write it in other words: the kit cannot tell a name from what only looks like one` : kin ? "arbiter: it is on the domain of this site, so interest has to say what it is to you" : undefined;
  return { doc: d, ...(doubt ? { doubt } : {}) };
}
/** Hours that a hold may last (section 5): what one decision gives, or the rule's own limit once a second person confirmed it. */
export const longest = (rule, { person, confirmed } = {}) => person && confirmed ? rule.max_hold_hours : Math.min(ALONE, rule.max_hold_hours);
/** Until when a version of the rules counts, in milliseconds, as the newest file says; undefined while it is the newest (section 4). */
export function rulesEnd(newest, version) {
  if (version >= newest.rules_version) return undefined;
  const said = (newest.earlier ?? []).find(e => e.rules_version === version); return Date.parse(said ? said.valid_until : newest.valid_from);
}
