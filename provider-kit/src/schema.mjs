// Tool definitions and arguments (sections 8.1 and 8.2 rule 6): JSON Schema 2020-12 as tools use it, with bounded work.
// A definition that uses anything else is dropped when the list arrives, so that nothing is ever half checked.
import { compile } from "./regex.mjs";
import { isStorable } from "./store.mjs";

const NOTES = new Set(["$schema", "$comment", "title", "description", "default", "examples", "format", "deprecated", "readOnly", "writeOnly", "contentEncoding", "contentMediaType"]);
const COMPILE = 50_000; // steps of building patterns, for one tool: the bad patterns of one take nothing from another, and a list has 50 tools
const SCHEMAS = 1000; // schemas in one definition with each $ref written out (proposal 0013, section 9)
const WORK = 20_000; // steps of checking one set of arguments: at least what 0013, section 9 asks, counted no higher than twice as it counts
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const kind = v => v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
const size = v => Number.isInteger(v) && v >= 0;
export const same = (a, b) => {
  if (kind(a) !== kind(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObject(a)) { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(x => Object.hasOwn(b, x) && same(a[x], b[x])); }
  return a === b;
};
/** The same text for the same JSON value, whatever the order of its members. */
export const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : v !== null && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v);
const TYPES = ["null", "boolean", "object", "array", "number", "string", "integer"];

function pointer(root, ref) {
  if (typeof ref !== "string" || !/^#(\/|$)/.test(ref)) throw new Error("only references inside the schema");
  let v = root;
  for (const part of ref.slice(1).split("/").slice(1)) {
    const k = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
    if (v === null || typeof v !== "object" || !Object.hasOwn(v, k)) throw new Error("a reference leads nowhere");
    v = v[k];
  }
  return v;
}

/**
 * Reads each part of a definition once: every keyword known, no cycles, patterns compiled, and not too many schemas once
 * each $ref is written out. Throws if it cannot be checked in full.
 */
export function prepare(root, budget = { left: COMPILE }) {
  const patterns = new Map(), refs = new Map(), open = new Set(), done = new Map();
  /** Answers how many schemas there are from here on, with each $ref written out. */
  const walk = (s, depth) => {
    if (typeof s === "boolean") return 1;
    if (!isObject(s) || depth > 32) throw new Error("not a schema");
    if (open.has(s)) throw new Error("a reference leads back to itself");
    if (done.has(s)) return done.get(s);
    open.add(s); let all = 1;
    const sub = v => { all += walk(v, depth + 1); }, list = v => { if (!Array.isArray(v) || !v.length) throw new Error("not a list of schemas"); v.forEach(sub); };
    for (const [k, v] of Object.entries(s)) {
      if (NOTES.has(k)) continue;
      const good = {
        type: () => { const t = [].concat(v); return t.length > 0 && t.every(x => TYPES.includes(x)); },
        enum: () => Array.isArray(v), const: () => true,
        properties: () => isObject(v) && (Object.values(v).forEach(sub), true), $defs: () => isObject(v) && (Object.values(v).forEach(sub), true),
        required: () => Array.isArray(v) && v.every(x => typeof x === "string"),
        additionalProperties: () => (sub(v), true), items: () => (sub(v), true), not: () => (sub(v), true), prefixItems: () => (list(v), true),
        allOf: () => (list(v), true), anyOf: () => (list(v), true), oneOf: () => (list(v), true),
        $ref: () => { const to = pointer(root, v); refs.set(v, to); sub(to); return true; },
        pattern: () => typeof v === "string" && !!patterns.set(v, patterns.get(v) ?? compile(v, budget)),
        minLength: () => size(v), maxLength: () => size(v), minItems: () => size(v), maxItems: () => size(v), minProperties: () => size(v), maxProperties: () => size(v),
        uniqueItems: () => typeof v === "boolean",
        minimum: () => Number.isFinite(v), maximum: () => Number.isFinite(v), exclusiveMinimum: () => Number.isFinite(v), exclusiveMaximum: () => Number.isFinite(v),
        multipleOf: () => Number.isFinite(v) && v > 0,
      };
      if (!Object.hasOwn(good, k) || !good[k]()) throw new Error(`the keyword ${k} is not supported here`);
    }
    if (all > SCHEMAS) throw new Error("too many schemas");
    open.delete(s); done.set(s, all); return all;
  };
  walk(root, 0);
  return { patterns, refs };
}

/**
 * multipleOf, for numbers as they are in JSON.parse (binary64). Two whole numbers: no remainder. Any other: the quotient
 * is finite, is not zero for a number that is not, and is a whole number but for the rounding of the two decimals and of
 * the division itself. So 19.99 is a multiple of 0.01, and 0.015 is not.
 */
export function isMultiple(v, of) {
  if (Number.isInteger(v) && Number.isInteger(of)) return v % of === 0;
  const q = v / of; return Number.isFinite(q) && (q !== 0 || v === 0) && Math.abs(q - Math.round(q)) <= Math.abs(q) * 2 ** -51;
}

/**
 * The first problem with these arguments, or null. Members that no part of the schema declares are refused at any
 * depth, also where the schema itself would let them through (8.2 rule 6). That rule only ever refuses: a part of `not` or
 * `oneOf` that fails by it alone still fits by JSON Schema (proposal 0013, section 9).
 */
export function problemWith(root, value) {
  let patterns, refs, work = 0;
  const spend = n => { if ((work += n) > WORK) throw new Error("too much to check"); };
  /** The same text for the same JSON value, made once for each object; its length is what looking at the value costs. */
  const texts = new WeakMap(), sets = new WeakMap(), textOf = v => {
    if (v === null || typeof v !== "object") return typeof v === "number" ? String(v) : JSON.stringify(v);
    let t = texts.get(v); if (t === undefined) texts.set(v, t = Array.isArray(v) ? `[${v.map(textOf)}]` : `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${textOf(v[k])}`)}}`);
    return t;
  };
  const setOf = (list, f = x => x) => { let s = sets.get(list); if (!s) sets.set(list, s = new Set(list.map(f))); return s; };
  /** Problems go up as text; `known` collects the members that a matching part of the schema declares. If it is null, this is JSON Schema alone. */
  const check = (s, v, at, known) => {
    // A schema costs one step, and one more for each 100 characters of the value that it looks at.
    spend(1 + (typeof v === "string" ? v.length : textOf(v).length) / 100);
    if (s === true) return null;
    if (s === false) return `${at}: not allowed`;
    const t = kind(v), types = s.type === undefined ? null : Array.isArray(s.type) ? [...setOf(s.type)] : [s.type];
    if (types && !types.some(x => x === t || (x === "integer" && t === "number" && Number.isInteger(v)))) return `${at}: expected ${types.join(" or ")}`;
    if (s.const !== undefined && textOf(s.const) !== textOf(v)) return `${at}: not the allowed value`;
    if (s.enum && !setOf(s.enum, textOf).has(textOf(v))) return `${at}: not one of the allowed values`;
    if (t === "string") {
      const n = [...v].length;
      if (n < (s.minLength ?? 0)) return `${at}: too short`;
      if (n > (s.maxLength ?? Infinity)) return `${at}: too long`;
      if (s.pattern !== undefined) { const matches = patterns.get(s.pattern); spend(n * matches.cost / 1000); if (!matches(v)) return `${at}: not in the expected format`; }
    }
    if (t === "number") {
      if (!Number.isFinite(v)) return `${at}: not a number`;
      if (v < (s.minimum ?? -Infinity) || v <= (s.exclusiveMinimum ?? -Infinity)) return `${at}: too small`;
      if (v > (s.maximum ?? Infinity) || v >= (s.exclusiveMaximum ?? Infinity)) return `${at}: too large`;
      if (s.multipleOf && !isMultiple(v, s.multipleOf)) return `${at}: not a multiple of ${s.multipleOf}`;
    }
    if (t === "array") {
      if (v.length < (s.minItems ?? 0)) return `${at}: too few`;
      if (v.length > (s.maxItems ?? Infinity)) return `${at}: too many`;
      if (s.uniqueItems && new Set(v.map(textOf)).size < v.length) return `${at}: repeated values`;
      const first = s.prefixItems ?? [];
      for (let i = 0; i < v.length; i++) {
        const rule = i < first.length ? first[i] : s.items;
        if (rule === undefined) continue;
        known?.add(i);
        const p = full(rule, v[i], `${at}[${i}]`, !known);
        if (p) return p;
      }
    }
    if (t === "object") {
      const keys = Object.keys(v);
      if (keys.length < (s.minProperties ?? 0) || keys.length > (s.maxProperties ?? Infinity)) return `${at}: wrong number of members`;
      for (const k of s.required ? setOf(s.required) : []) if (!Object.hasOwn(v, k)) return `${at}: "${k}" is missing`;
      for (const k of keys) {
        const declared = isObject(s.properties) && Object.hasOwn(s.properties, k), rule = declared ? s.properties[k] : s.additionalProperties;
        if (rule === undefined || (rule === true && !declared)) continue; // `true` as additionalProperties declares nothing
        known?.add(k);
        const p = full(rule, v[k], `${at}.${k}`, !known);
        if (p) return p;
      }
    }
    if (s.$ref !== undefined) { const p = check(refs.get(s.$ref), v, at, known); if (p) return p; }
    for (const x of s.allOf ?? []) { const p = check(x, v, at, known); if (p) return p; }
    if (s.anyOf) {
      const passed = s.anyOf.map(x => { const k = known && new Set(); return check(x, v, at, k) === null ? { k } : null; }).filter(Boolean);
      if (!passed.length) return `${at}: matches none of the allowed forms`;
      for (const { k } of passed) for (const x of k ?? []) known.add(x);
    }
    if (s.oneOf) {
      // Counted by JSON Schema alone; then the one that fits has to declare what it holds. Both passes cost their steps.
      const fits = s.oneOf.filter(x => check(x, v, at, null) === null);
      if (fits.length !== 1) return `${at}: matches ${fits.length ? "more than one" : "none"} of the allowed forms`;
      if (known) { const p = check(fits[0], v, at, known); if (p) return p; }
    }
    if (s.not !== undefined && check(s.not, v, at, null) === null) return `${at}: a form that is not allowed`;
    return null;
  };
  /** A value on its own: check it, then refuse what nobody declared, unless it is asked of JSON Schema alone. */
  const full = (s, v, at, plain = false) => {
    const known = plain ? null : new Set(), p = check(s, v, at, known);
    if (p || plain) return p;
    const extra = isObject(v) ? Object.keys(v).find(k => !known.has(k)) : Array.isArray(v) ? v.findIndex((x, i) => !known.has(i) && x !== null && typeof x === "object") : undefined;
    if (extra !== undefined && extra !== -1) return `${at}: "${extra}" is not declared`;
    return null;
  };
  try { ({ patterns, refs } = prepare(root)); return full(root, value, "arguments"); } catch (e) { return e.message; }
}

/** Levels of nested objects and arrays; the value itself is level 1. Stops counting past the limit. */
export const depth = (v, limit = 17) => v === null || typeof v !== "object" ? 0 : limit === 0 ? 1 : 1 + Object.values(v).reduce((n, x) => Math.max(n, depth(x, limit - 1)), 0);

/** JSON whose objects have no key twice. JSON.parse would silently keep the last one (8.2 rule 6). */
export function parseStrict(text) {
  const value = JSON.parse(text), stack = [];
  for (const m of String(text).matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const top = stack.at(-1), t = m[0];
    if (t === "{") stack.push({ keys: new Set(), key: true });
    else if (t === "[") stack.push({});
    else if (t === "}" || t === "]") stack.pop();
    else if (t === ",") { if (top.keys) top.key = true; }
    else if (t === ":") top.key = false;
    else if (top?.keys && top.key) { const k = JSON.parse(t); if (top.keys.has(k)) throw new Error("an object has the same key twice"); top.keys.add(k); }
  }
  return value;
}

const KB = 1024, bytes = v => Buffer.byteLength(typeof v === "string" ? v : JSON.stringify(v));
/** What one tool may hold, and all the tools of one connection. Fifty tools with the largest schemas of the specification fit. */
export const TOOL_LIMITS = { title: 300, description: 8 * KB, schema: 16 * KB, annotations: 2 * KB, all: 1024 * KB };
const optional = v => v === undefined || v === null;

/**
 * The tools of a list that may be offered to the owner (8.1): the first 50, each name once, each part within its limit.
 * Only the parts the kit shows, checks or compares are kept.
 */
export function usableTools(tools, allowed = () => true) {
  const names = new Map(); let total = 0;
  for (const t of tools) names.set(t?.name, (names.get(t?.name) ?? 0) + 1);
  const read = t => {
    if (!isObject(t) || typeof t.name !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(t.name) || names.get(t.name) !== 1 || !isObject(t.inputSchema)) return;
    if (![t.title, t.description].every(v => optional(v) || typeof v === "string") || ![t.outputSchema, t.annotations].every(v => optional(v) || isObject(v))) return;
    if ((t.title?.length ?? 0) > TOOL_LIMITS.title || (t.description?.length ?? 0) > TOOL_LIMITS.description || [t.inputSchema, t.outputSchema, t.annotations].some(v => v && depth(v) > 16)) return;
    const { name, title, description, inputSchema, outputSchema, annotations } = t, kept = { name, title, description, inputSchema, outputSchema, annotations }, text = JSON.stringify(kept);
    if (bytes(description ?? "") > TOOL_LIMITS.description || bytes(inputSchema) > TOOL_LIMITS.schema || bytes(outputSchema ?? "") > TOOL_LIMITS.schema || bytes(annotations ?? "") > TOOL_LIMITS.annotations) return;
    if (JSON.stringify(inputSchema).includes('"x-mcp-header"') || !isStorable(text) || total + bytes(text) > TOOL_LIMITS.all) return;
    prepare(inputSchema);
    if (allowed(t) !== true) return;
    total += bytes(text);
    return kept;
  };
  return tools.slice(0, 50).map(t => { try { return read(t); } catch { return undefined; } }).filter(Boolean);
}
