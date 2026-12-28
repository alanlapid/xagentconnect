// The schemas that every provider of 0.2 takes for an action: the common set of proposal 0013, section 9. A schema outside
// it is not wrong, but a provider may leave the action out, and no answer says so. Look before you offer it.
// This file is the same in the website kit and in the checker; a test compares them.
const NOTES = new Set(["$schema", "$comment", "title", "description", "default", "examples", "format", "deprecated", "readOnly", "writeOnly", "contentEncoding", "contentMediaType"]);
const TYPES = ["null", "boolean", "object", "array", "number", "string", "integer"], DIALECT = /^https?:\/\/json-schema\.org\/draft\/2020-12\/schema#?$/;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), whole = v => Number.isInteger(v) && v >= 0, number = v => typeof v === "number" && Number.isFinite(v);
const levels = (v, left = 17) => v === null || typeof v !== "object" ? 0 : left === 0 ? 1 : 1 + Object.values(v).reduce((n, x) => Math.max(n, levels(x, left - 1)), 0);
/** The limits of the section. */
export const PATTERN = { length: 1000, elements: 400, groups: 5, all: 4000 }, SIZES = { title: 300, description: 8192, annotations: 2048, schema: 16 * 1024, all: 1024 * 1024 };
const DEEP = 32;
/** The schemas of one inputSchema, with each $ref written out. */
export const SCHEMAS = 1000;

/** How many elements a pattern has, with its repeats written out, and {0} counted like {1}. Throws, saying why, if it is outside the set. */
export function patternSize(source) {
  const p = [...source]; let i = 0; const out = why => { throw new Error(why); };
  if (p.length > PATTERN.length) out(`it has more than ${PATTERN.length} characters`);
  const hex = n => { const h = p.slice(i, i += n).join(""); if (h.length !== n || !/^[0-9a-f]+$/i.test(h)) out("a character code is not complete"); return parseInt(h, 16); };
  /** After a backslash: the code of one character, or null for a class such as \d. */
  const escape = inClass => {
    const c = p[i++]; if (c === undefined) out("it ends in a backslash");
    if (/[dDwWsS]/.test(c)) return null;
    if (Object.hasOwn({ n: 1, r: 1, t: 1, f: 1, v: 1 }, c)) return { n: 10, r: 13, t: 9, f: 12, v: 11 }[c];
    if (c === "x") return hex(2);
    if (c === "u" && p[i] === "{") { const end = p.indexOf("}", i), h = p.slice(i + 1, end).join(""); if (end < 0 || !/^[0-9a-f]{1,6}$/i.test(h) || parseInt(h, 16) > 0x10ffff) out("a character code is not complete"); i = end + 1; return parseInt(h, 16); }
    if (c === "u") { const n = hex(4); return n >= 0xd800 && n <= 0xdfff ? out("half of a character: write it whole, or as \\u{...}") : n; }
    return /[\^$\\.*+?()[\]{}|/]/.test(c) || (inClass && c === "-") ? c.codePointAt(0) : out(`\\${c}`);
  };
  const charClass = () => {
    if (p[i] === "^") i++;
    const one = () => i >= p.length ? out("a class has no end") : p[i] === "\\" ? (i++, escape(true)) : p[i++].codePointAt(0);
    while (p[i] !== "]") { const a = one(); if (p[i] === "-" && p[i + 1] !== "]" && p[i + 1] !== undefined) { i++; const b = one(); if (a === null || b === null || a > b) out("a range that is not from one character to a later one"); } }
    i++; return 1;
  };
  const atom = deep => {
    const c = p[i++];
    if (c === "[") return charClass();
    if (c === "\\") { escape(false); return 1; }
    if (c === "(") {
      if (deep >= PATTERN.groups) out(`groups more than ${PATTERN.groups} deep`);
      if (p[i] === "?") { if (p[i + 1] !== ":") out(`(?${p[i + 1] ?? ""}`); i += 2; }
      if (p[i] === ")") out("an empty group");
      const n = either(deep + 1); if (p[i++] !== ")") out("a group has no end"); return n;
    }
    return /[*+?{}\])]/.test(c) ? out(`${c} without a backslash`) : 1;
  };
  const sequence = deep => {
    let sum = 0;
    while (i < p.length && p[i] !== "|" && p[i] !== ")") {
      const edge = p[i] === "^" || p[i] === "$", n = atom(deep), q = p[i];
      if (!q || !"*+?{".includes(q)) { sum += n; continue; }
      if (edge) out("a repeat of ^ or $");
      let min = q === "+" ? 1 : 0, max = q === "?" ? 1 : Infinity; i++;
      if (q === "{") { const end = p.indexOf("}", i), m = /^(\d{1,4})(,(\d{0,4}))?$/.exec(end < 0 ? "" : p.slice(i, end).join("")); if (!m) out("a count that is not {n}, {n,} or {n,m} of at most 4 digits"); i = end + 1; min = +m[1]; max = m[2] === undefined ? min : m[3] === "" ? Infinity : +m[3]; if (max < min) out("a count that goes down"); }
      if (max === 0) min = max = 1; // what is repeated no times is still read, and still repeated by the group around it
      if (p[i] === "?") i++;
      if (p[i] && "*+?{".includes(p[i])) out("a repeat of a repeat");
      sum += min * n + (max === Infinity ? n + 1 : (max - min) * (n + 1));
    }
    return sum;
  };
  const either = deep => { let sum = sequence(deep), more = 0; while (p[i] === "|") { i++; more++; sum += sequence(deep); } return more ? sum + more + 1 : sum; };
  const size = either(0); if (i !== p.length) out(") without a group");
  if (size > PATTERN.elements) out(`${size} elements with its repeats written out, and the set has ${PATTERN.elements}`);
  return size;
}

function pointed(root, ref) {
  if (typeof ref !== "string" || !/^#(\/|$)/.test(ref)) return;
  let v = root;
  for (const part of ref.slice(1).split("/").slice(1)) { let k; try { k = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~"); } catch { return; } if (v === null || typeof v !== "object" || !Object.hasOwn(v, k)) return; v = v[k]; }
  return v;
}

/**
 * Why a provider may leave out an action with this inputSchema, or null if every provider of 0.2 takes it.
 * sizes, optional: gets the size of each pattern, for the limit of a whole list.
 */
export function commonSchemaProblem(root, sizes = new Map()) {
  if (!isObject(root) || root.type !== "object") return 'its type has to be "object"';
  if (levels(root) > 16) return "it has more than 16 levels"; // before anything that would go down all of them
  let text; try { text = JSON.stringify(root); } catch { return "it is not JSON"; }
  if (new TextEncoder().encode(text).length > SIZES.schema) return "it is larger than 16 KB";
  if (text.includes('"x-mcp-header"')) return "x-mcp-header";
  if (/(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f][0-9a-f]{2})/i.test(text)) return "a text in it has U+0000 or half of a character";
  if (root.$schema !== undefined && !DIALECT.test(root.$schema)) return "$schema names another dialect than JSON Schema 2020-12";
  const open = new Set(), done = new Map();
  /** From here on, with each $ref written out: how many schemas are one inside another, and how many there are. Each one is read once. */
  const walk = (s, at) => {
    if (typeof s === "boolean") return { deep: 1, all: 1 };
    if (!isObject(s)) throw new Error(`${at} is not a schema`);
    if (open.has(s)) throw new Error(`${at}: $ref leads back to itself`);
    if (done.has(s)) return done.get(s);
    open.add(s); let below = 0, all = 1;
    const sub = (v, k) => { const x = walk(v, `${at}.${k}`); below = Math.max(below, x.deep); all += x.all; return true; }, list = (v, k) => Array.isArray(v) && v.length > 0 && v.every((x, i) => sub(x, `${k}[${i}]`)), named = (v, k) => isObject(v) && Object.entries(v).every(([n, x]) => sub(x, `${k}.${n}`));
    const rules = {
      type: v => { const t = [].concat(v); return t.length > 0 && t.every(x => TYPES.includes(x)); }, enum: v => Array.isArray(v) && v.length > 0, const: () => true,
      properties: named, $defs: named, required: v => Array.isArray(v) && v.every(x => typeof x === "string"), additionalProperties: sub, items: sub, not: sub, prefixItems: list, allOf: list, anyOf: list, oneOf: list,
      $ref: v => { const to = pointed(root, v); if (to === undefined) throw new Error(`${at}: $ref does not lead to a place in the same schema`); return sub(to, "$ref"); },
      pattern: v => { if (typeof v !== "string") return false; try { sizes.set(v, patternSize(v)); } catch (e) { throw new Error(`${at}: pattern: ${e.message}`); } return true; },
      minLength: whole, maxLength: whole, minItems: whole, maxItems: whole, minProperties: whole, maxProperties: whole, uniqueItems: v => typeof v === "boolean",
      minimum: number, maximum: number, exclusiveMinimum: number, exclusiveMaximum: number, multipleOf: v => number(v) && v > 0,
    };
    for (const [k, v] of Object.entries(s)) {
      if (NOTES.has(k)) continue;
      if (!Object.hasOwn(rules, k)) throw new Error(`${at}: the keyword ${k} is not in the set`);
      if (!rules[k](v, k)) throw new Error(`${at}: ${k} is not written as JSON Schema asks`);
    }
    if (below + 1 > DEEP) throw new Error(`more than ${DEEP} schemas one inside another`);
    if (all > SCHEMAS) throw new Error(`more than ${SCHEMAS} schemas with each $ref written out`);
    const found = { deep: below + 1, all }; open.delete(s); done.set(s, found); return found;
  };
  try { walk(root, "inputSchema"); return null; } catch (e) { return e.message; }
}

/** The same for the actions of a list: [{ name, problem }], empty if every provider of 0.2 takes them all. */
export function commonToolProblems(tools) {
  // What nests too deep to be written as JSON is larger than any limit.
  const bytes = v => { try { return v === undefined || v === null ? 0 : new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v)).length; } catch { return Infinity; } };
  const found = [], sizes = []; let all = 0;
  for (const t of tools) {
    const own = new Map(), say = problem => { found.push({ name: t?.name, problem }); }; if (!isObject(t)) { say("it is not an object"); continue; }
    const problem = commonSchemaProblem(t.inputSchema, own); if (problem) say(problem);
    if ((t.title?.length ?? 0) > SIZES.title || bytes(t.description) > SIZES.description || bytes(t.annotations) > SIZES.annotations || bytes(t.outputSchema) > SIZES.schema || levels(t.outputSchema) > 16) say("its title, description, annotations or outputSchema is larger than the set has");
    else if (bytes(t) === Infinity && !problem) say("it is nested too deep to be written as JSON");
    if (bytes(t) !== Infinity) all += bytes(t); // one that cannot be measured has its own line, and says nothing of the others
    sizes.push(...own.values());
  }
  if (sizes.reduce((a, b) => a + b, 0) > PATTERN.all) found.push({ name: undefined, problem: `the patterns of the list have more than ${PATTERN.all} elements together` });
  if (all > SIZES.all) found.push({ name: undefined, problem: "the list is larger than 1 MB" });
  return found;
}
