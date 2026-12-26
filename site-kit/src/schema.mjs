// The arguments of an action, checked again here: the provider's check is the provider's word. A small part of JSON
// Schema 2020-12. A definition that uses anything else is refused when your site starts, so nothing is half checked.
const NOTES = new Set(["title", "description", "default", "examples", "format", "$comment"]);
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const isPlain = v => v === null || ["string", "number", "boolean"].includes(typeof v);
const count = v => Number.isInteger(v) && v >= 0;

const RULES = {
  object: { properties: v => isObject(v), required: v => Array.isArray(v) && v.every(x => typeof x === "string"), additionalProperties: v => v === false },
  array: { items: v => isObject(v), minItems: count, maxItems: count },
  string: { enum: v => Array.isArray(v) && v.length > 0 && v.every(isPlain), const: isPlain, pattern: v => typeof v === "string" && !!new RegExp(v, "u"), minLength: count, maxLength: count },
  number: { enum: v => Array.isArray(v) && v.length > 0 && v.every(isPlain), const: isPlain, minimum: Number.isFinite, maximum: Number.isFinite },
  boolean: { const: isPlain },
};
RULES.integer = RULES.number;

/** What is wrong with a definition, or null. */
export function schemaProblem(s, at = "inputSchema", level = 1) {
  if (!isObject(s)) return `${at}: a schema is an object`;
  if (level > 8) return `${at}: too many levels`;
  const rules = Object.hasOwn(RULES, s.type) ? RULES[s.type] : null;
  if (!rules) return `${at}: type must be one of ${Object.keys(RULES).join(", ")}`;
  for (const [k, v] of Object.entries(s)) {
    if (k === "type" || NOTES.has(k)) continue;
    let good = false; try { good = Object.hasOwn(rules, k) && rules[k](v); } catch { /* a pattern that does not compile */ }
    if (!good) return `${at}: ${k} cannot be used like this here`;
  }
  if (s.type === "object") {
    if (s.additionalProperties !== false) return `${at}: additionalProperties must be false, so that nothing undeclared gets through`;
    for (const k of s.required ?? []) if (!Object.hasOwn(s.properties ?? {}, k)) return `${at}: "${k}" is required and not declared`;
    for (const [k, v] of Object.entries(s.properties ?? {})) { const p = schemaProblem(v, `${at}.${k}`, level + 1); if (p) return p; }
  }
  if (s.type === "array") return s.items ? schemaProblem(s.items, `${at}[]`, level + 1) : `${at}: items is missing`;
  return null;
}

/** What is wrong with these arguments, or null. */
export function argumentProblem(s, v, at = "arguments") {
  if (s.type === "object") {
    if (!isObject(v)) return `${at}: expected an object`;
    const props = s.properties ?? {};
    for (const k of s.required ?? []) if (!Object.hasOwn(v, k)) return `${at}: "${k}" is missing`;
    for (const k of Object.keys(v)) { if (!Object.hasOwn(props, k)) return `${at}: there is a member that is not declared`; const p = argumentProblem(props[k], v[k], `${at}.${k}`); if (p) return p; }
    return null;
  }
  if (s.type === "array") {
    if (!Array.isArray(v)) return `${at}: expected a list`;
    if (v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) return `${at}: wrong number of items`;
    for (let i = 0; i < v.length; i++) { const p = argumentProblem(s.items, v[i], `${at}[${i}]`); if (p) return p; }
    return null;
  }
  // JSON.parse makes 1e999 infinite and rounds integers past 2^53: what runs would not be what the owner approved.
  if (s.type === "integer" ? !Number.isSafeInteger(v) : typeof v !== s.type || v === Infinity || v === -Infinity) return `${at}: expected ${s.type}`;
  if ((s.enum && !s.enum.includes(v)) || (s.const !== undefined && s.const !== v)) return `${at}: not an allowed value`;
  if (s.type === "string") {
    const n = [...v].length;
    if (n < (s.minLength ?? 0) || n > (s.maxLength ?? Infinity)) return `${at}: wrong length`;
    if (s.pattern !== undefined && !new RegExp(s.pattern, "u").test(v)) return `${at}: not in the expected format`;
  }
  if (typeof v === "number" && (v < (s.minimum ?? -Infinity) || v > (s.maximum ?? Infinity))) return `${at}: out of range`;
  return null;
}
