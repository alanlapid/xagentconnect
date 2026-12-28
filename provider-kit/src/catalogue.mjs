// What an agent of the owner may ask for (proposal 0005, section 5): a list that YOU write after you have read a tool of a
// site, with closed values only. There is no type for free text, on purpose: a text is where an injected instruction or
// somebody's private data would travel. Nothing in here is copied from the site.
import { sha256 } from "./jose.mjs";
import { stable } from "./schema.mjs";

const SAFE = /^[A-Za-z0-9_.-]{1,64}$/, KEY = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** One line that a person can read, with no control or invisible character. */
const isLine = (v, max) => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= max && !/(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(v);
const isArgument = v => SAFE.test(v) && v !== "__proto__";
const isConstant = v => typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))) || (typeof v === "string" && v.length <= 200);

/** What a definition of a tool is, for a review: name, title, description, both schemas and annotations. Any change gives another one, but not the order of the members: some databases (jsonb) do not keep it. */
export const toolHash = ({ name, title, description, inputSchema, outputSchema, annotations }) => sha256(stable([name, title ?? null, description ?? null, inputSchema, outputSchema ?? null, annotations ?? null]));

function valueProblem(name, p) {
  if (!KEY.test(name)) return "a value has a name of 1 to 32 lower-case letters, digits, _ and -";
  if (!isObject(p) || !isLine(p.label, 80)) return `${name}: label is one line of at most 80 characters, written by you`;
  const extra = Object.keys(p).find(k => !["label", "help", "type", "to", "optional", "choices", "min", "max", "decimals"].includes(k)); if (extra) return `${name}: ${extra} is not a member of a value`;
  if (p.help !== undefined && !isLine(p.help, 300)) return `${name}: help is one line of at most 300 characters`;
  if (p.to !== undefined && !isArgument(p.to)) return `${name}: to is the name of an argument of the tool`;
  if (p.optional !== undefined && typeof p.optional !== "boolean") return `${name}: optional is true or false`;
  if (p.type === "boolean") return null;
  if (p.type === "choice") return isObject(p.choices) && Object.keys(p.choices).length >= 1 && Object.keys(p.choices).length <= 100 && Object.entries(p.choices).every(([k, v]) => KEY.test(k) && isConstant(v)) ? null : `${name}: choices gives a word of yours for each value that the site takes, for example { monthly: "MONTHLY" }`;
  if (p.type !== "integer" && p.type !== "number") return `${name}: type is choice, integer, number or boolean. Free text is not possible (0005, section 5)`;
  const fits = p.type === "integer" ? Number.isSafeInteger : Number.isFinite;
  if (!fits(p.min) || !fits(p.max) || p.min > p.max) return `${name}: min and max are needed`;
  // A number with many digits is a way to write a text.
  if (p.type === "number" && !(Number.isInteger(p.decimals) && p.decimals >= 1 && p.decimals <= 4)) return `${name}: decimals is 1 to 4`;
  return null;
}

/** Every problem with a catalogue, in words. */
export function catalogueProblems(list) {
  if (!Array.isArray(list) || !list.length || list.length > 200) return ["starts.catalogue: 1 to 200 actions that you have reviewed"];
  const out = [], seen = new Set();
  list.forEach((e, i) => {
    const no = why => out.push(`starts.catalogue[${i}]: ${why}`);
    if (!isObject(e)) return no("an object is expected");
    let site; try { site = new URL(e.site); } catch { /* reported below */ }
    if (site?.protocol !== "https:" || site.href !== e.site) no("site is the client_id of the site");
    if (!isLine(e.name, 40)) no("name is what you call the site, in at most 40 characters");
    if (!SAFE.test(e.tool ?? "")) no("tool is the name of the action at the site");
    if (!/^[A-Za-z0-9_-]{43}$/.test(e.hash ?? "")) no("hash is toolHash() of the definition that you reviewed");
    if (!isLine(e.label, 80)) no("label is one line of at most 80 characters, written by you");
    if (e.help !== undefined && !isLine(e.help, 300)) no("help is one line of at most 300 characters");
    const extra = Object.keys(e).find(k => !["site", "name", "tool", "hash", "label", "help", "values", "fixed"].includes(k)); if (extra) no(`${extra} is not a member of an action`);
    const values = isObject(e.values ?? {}) ? Object.entries(e.values ?? {}) : null, fixed = isObject(e.fixed ?? {}) ? Object.entries(e.fixed ?? {}) : null;
    if (!values || values.length > 20) no("values is an object of at most 20 values"); else for (const [k, p] of values) { const why = valueProblem(k, p); if (why) no(why); }
    if (!fixed || !fixed.every(([k, v]) => isArgument(k) && isConstant(v))) no("fixed gives constants: texts of at most 200 characters, numbers or booleans");
    if (values && fixed) { const names = [...fixed.map(([k]) => k), ...values.map(([k, p]) => p?.to ?? k)]; if (new Set(names).size !== names.length) no("two values go to the same argument"); }
    const id = JSON.stringify([e.site, e.tool, e.label]); if (seen.has(id)) no("the same action twice with the same label"); seen.add(id);
  });
  return out;
}

/** The arguments for the site, or null if any value is not one of the closed ones. Nothing is corrected or completed. */
export function argumentsOf(entry, values) {
  const spec = entry.values ?? {}; if (!isObject(values) || Object.keys(values).some(k => !Object.hasOwn(spec, k))) return null;
  const args = { ...entry.fixed };
  for (const [name, p] of Object.entries(spec)) {
    if (!Object.hasOwn(values, name)) { if (p.optional) continue; return null; }
    const v = values[name];
    if (p.type === "choice") { if (typeof v !== "string" || !Object.hasOwn(p.choices, v)) return null; args[p.to ?? name] = p.choices[v]; continue; }
    if (p.type === "boolean" ? typeof v !== "boolean" : typeof v !== "number" || Object.is(v, -0) || !(v >= p.min && v <= p.max) || (p.type === "integer" ? !Number.isSafeInteger(v) : Number(v.toFixed(p.decimals)) !== v)) return null;
    args[p.to ?? name] = v;
  }
  return args;
}
/** Has every argument that the tool needs a place in this entry? */
export const covers = (entry, schema) => { const given = new Set([...Object.keys(entry.fixed ?? {}), ...Object.entries(entry.values ?? {}).filter(([, p]) => !p.optional).map(([k, p]) => p.to ?? k)]); return (Array.isArray(schema?.required) ? schema.required : []).every(k => given.has(k)); };
/** What a model may see of an entry. The names at the site stay here. */
export const shownOf = entry => ({ label: entry.label, ...(entry.help ? { help: entry.help } : {}), values: Object.fromEntries(Object.entries(entry.values ?? {}).map(([k, p]) => [k, { label: p.label, ...(p.help ? { help: p.help } : {}), type: p.type, ...(p.optional ? { optional: true } : {}),
  ...(p.type === "choice" ? { choices: Object.keys(p.choices) } : p.type === "boolean" ? {} : { min: p.min, max: p.max, ...(p.decimals ? { decimals: p.decimals } : {}) }) }])) });
