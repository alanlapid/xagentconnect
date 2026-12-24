/**
 * The site rules file: a closed schema. Everything a connected site may send or offer is listed here,
 * with typed fields. There is no free-text type, so nothing a visitor or a model writes can reach
 * anything that acts.
 */
import * as z from "zod";

const ID = /^[a-z0-9_]{1,40}$/;
const PLAIN = /^[^\u0000-\u001f\u007f<>\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]*$/;
const id = z.string().regex(ID, "use a-z, 0-9 and _, at most 40 characters");
const plain = (max) => z.string().min(1).max(max).regex(PLAIN, "no control characters or angle brackets");

export const STACKS = ["node", "express", "nextjs"];

export const fieldSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("choice"), values: z.array(z.string().regex(/^[A-Za-z0-9 _-]{1,30}$/)).min(1).max(20) }),
  z.strictObject({ type: z.literal("integer"), min: z.int(), max: z.int() }),
  z.strictObject({ type: z.literal("boolean") }),
  z.strictObject({ type: z.literal("date") }),
  z.strictObject({ type: z.literal("code"), max: z.int().min(1).max(64) }),
]);
const fields = (n) => z.record(id, fieldSchema).refine((f) => Object.keys(f).length <= n, `at most ${n} fields`);

export const messageSchema = z.strictObject({ type: id, text: plain(200), fields: fields(6).default({}) });
export const actionSchema = z.strictObject({
  name: id,
  title: plain(60),
  kind: z.enum(["read", "write"]),
  input: fields(8).default({}),
  output: fields(8).default({}),
  confirm_on_site: z.boolean().default(false),
});
export const limitsSchema = z.strictObject({ per_person_per_hour: z.int().min(1).max(20), per_person_per_day: z.int().min(1).max(100) });

export function isOrigin(v) {
  try {
    const u = new URL(v);
    if (u.origin !== v) return false;
    return u.protocol === "https:" ? u.port === "" && u.hostname.includes(".") : u.protocol === "http:" && u.hostname === "localhost";
  } catch {
    return false;
  }
}
export const originSchema = z.string().max(200).refine(isOrigin, "an https origin with no path (https://shop.example) or http://localhost:3000");

export const rulesSchema = z
  .strictObject({
    version: z.literal(1),
    site: z.strictObject({ name: plain(60), origin: originSchema }),
    stack: z.enum(STACKS),
    messages: z.array(messageSchema).min(1).max(10),
    actions: z.array(actionSchema).max(10),
    limits: limitsSchema,
  })
  .superRefine((r, ctx) => {
    const fail = (path, message) => ctx.addIssue({ code: "custom", path, message });
    const unique = (list, key, path) => new Set(list.map((x) => x[key])).size === list.length || fail(path, `${key} values must be different`);
    unique(r.messages, "type", ["messages"]);
    unique(r.actions, "name", ["actions"]);
    r.messages.forEach((m, i) => {
      const used = [...m.text.matchAll(/\{([^{}]*)\}/g)].map((x) => x[1]);
      for (const u of used) if (!Object.hasOwn(m.fields, u)) fail(["messages", i, "text"], `{${u.slice(0, 40)}} has no field`);
    });
    const all = [...r.messages.map((m) => m.fields), ...r.actions.flatMap((a) => [a.input, a.output])];
    for (const set of all) for (const f of Object.values(set)) if (f.type === "integer" && f.min > f.max) fail([], "an integer field has min above max");
    r.actions.forEach((a, i) => {
      if (a.confirm_on_site && Object.keys(a.output).length) fail(["actions", i, "output"], "leave output empty when confirm_on_site is true: the answer is fixed");
      if (!a.confirm_on_site && !Object.keys(a.output).length) fail(["actions", i, "output"], "name at least one typed output field");
    });
  });

/** What holds whatever the rules say. */
export const ALWAYS = [
  "The site sends only the messages listed, built from their fixed text and typed fields.",
  "Every action waits for the person's approval in twoyoo, including read actions.",
  "Payments are not available as actions.",
  "The site applies its own authorization to every action, and keys people on the signed identifier, never on the handle.",
  "An action marked confirm_on_site changes nothing until the person confirms on the site itself.",
];

export const problems = (error) => error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "rules"}: ${i.message}`);
