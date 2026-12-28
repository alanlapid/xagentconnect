// A validator for the small subset of JSON Schema 2020-12 that ../../schemas uses.
// It throws on a keyword it does not know, so a schema cannot silently stop being checked.
const KNOWN = new Set(["$schema", "$id", "title", "$comment", "type", "required", "properties", "const", "enum", "pattern", "items",
  "contains", "minContains", "maxContains", "minItems", "maxItems", "minimum", "maximum", "minLength", "maxLength", "allOf", "anyOf", "not", "additionalProperties"]);

const kind = v => v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;

export function validate(schema, value, at = "$") {
  for (const k of Object.keys(schema)) if (!KNOWN.has(k)) throw new Error(`unsupported schema keyword: ${k}`);
  const errors = [], t = kind(value), s = schema;
  const bad = m => errors.push(`${at}: ${m}`);
  if (s.type !== undefined) {
    const types = [].concat(s.type);
    if (!types.includes(t) && !(t === "integer" && types.includes("number"))) { bad(`expected ${types.join(" or ")}, got ${t}`); return errors; }
  }
  if (s.const !== undefined && value !== s.const) bad(`must be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(value)) bad(`must be one of ${JSON.stringify(s.enum)}`);
  if (typeof value === "string") {
    if (s.pattern && !new RegExp(s.pattern, "u").test(value)) bad(`does not match ${s.pattern}`);
    if (s.minLength !== undefined && [...value].length < s.minLength) bad("too short");
    if (s.maxLength !== undefined && [...value].length > s.maxLength) bad("too long");
  }
  if (typeof value === "number" && s.minimum !== undefined && value < s.minimum) bad("below minimum");
  if (typeof value === "number" && s.maximum !== undefined && value > s.maximum) bad("above maximum");
  if (t === "array") {
    if (s.minItems !== undefined && value.length < s.minItems) bad("too few items");
    if (s.maxItems !== undefined && value.length > s.maxItems) bad("too many items");
    if (s.items) value.forEach((v, i) => errors.push(...validate(s.items, v, `${at}[${i}]`)));
    if (s.contains) {
      const n = value.filter(v => validate(s.contains, v).length === 0).length;
      const min = s.minContains ?? 1, max = s.maxContains ?? Infinity;
      if (n < min || n > max) bad(`has ${n} items matching ${JSON.stringify(s.contains.const ?? s.contains.properties)}`);
    }
  }
  if (t === "object") {
    if (![undefined, false].includes(s.additionalProperties)) throw new Error("additionalProperties can only be false");
    if (s.additionalProperties === false) for (const k of Object.keys(value)) if (!Object.hasOwn(s.properties ?? {}, k)) bad(`"${k}" is not a member of it`);
    for (const k of s.required ?? []) if (!Object.hasOwn(value, k)) bad(`missing "${k}"`);
    for (const [k, sub] of Object.entries(s.properties ?? {})) if (Object.hasOwn(value, k)) errors.push(...validate(sub, value[k], `${at}.${k}`));
  }
  for (const sub of s.allOf ?? []) errors.push(...validate(sub, value, at));
  if (s.anyOf && !s.anyOf.some(sub => validate(sub, value, at).length === 0)) bad("matches none of the allowed shapes");
  if (s.not && validate(s.not, value, at).length === 0) bad("matches a forbidden shape");
  return errors;
}
