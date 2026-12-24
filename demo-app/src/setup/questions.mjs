/** The decisions that are the owner's, asked one at a time. Stateless: the caller passes the answers. */
import * as z from "zod";
import { actionSchema, limitsSchema, messageSchema, originSchema, problems, rulesSchema, STACKS } from "./rules.mjs";

export const QUESTIONS = [
  { id: "stack", ask: "What is your website's server built with?", why: "It decides the code. A site with no server of its own (a site builder or static pages) needs a small server function first.", schema: z.enum(STACKS), default: "node", format: `one of ${STACKS.join(", ")}` },
  { id: "site_name", ask: "What name should people see when your site asks to connect?", why: "Shown in the twoyoo window and on messages, marked as a third-party app.", schema: z.string().min(1).max(60), default: "My website", format: "text, at most 60 characters" },
  { id: "origin", ask: "What is your site's address? For a first test, http://localhost:3000 is fine.", why: "Redirects and domain proof are tied to it. Actions need a public https address.", schema: originSchema, default: "http://localhost:3000", format: "origin with no path" },
  {
    id: "messages",
    ask: "Which events should send a message to a connected person's agent? Start with a welcome.",
    why: "Each message is a fixed sentence you write now, with typed blanks. Nothing else can be sent.",
    schema: z.array(messageSchema).min(1).max(10),
    default: [{ type: "welcome", text: "You are connected. We will only write about your account.", fields: {} }],
    format: 'list of {"type":"order_shipped","text":"Order {order} shipped.","fields":{"order":{"type":"code","max":20}}}. Field types: choice(values), integer(min,max), boolean, date, code(max)',
  },
  {
    id: "actions",
    ask: "Should the person's agent be able to ask your site to do something? None is a good start.",
    why: "Each action waits for the person's approval. For anything hard to undo, set confirm_on_site so your own page finishes it.",
    schema: z.array(actionSchema).max(10),
    default: [],
    format: 'list of {"name":"cancel_order","title":"Cancel an order","kind":"write","input":{"order":{"type":"code","max":20}},"output":{},"confirm_on_site":true}',
  },
  { id: "limits", ask: "How many messages may one person receive, per hour and per day?", why: "A low limit keeps people connected. twoyoo's own ceiling is 20 an hour and 100 a day.", schema: limitsSchema, default: { per_person_per_hour: 3, per_person_per_day: 10 }, format: '{"per_person_per_hour":3,"per_person_per_day":10}' },
];

export const rulesFrom = (a) => ({
  version: 1,
  site: { name: a.site_name, origin: a.origin },
  stack: a.stack,
  messages: a.messages,
  actions: a.actions,
  limits: a.limits,
});

export function summarize(r) {
  return [
    `${r.site.name} at ${r.site.origin}, ${r.stack}.`,
    ...r.messages.map((m) => `Message "${m.type}": ${m.text}`),
    ...(r.actions.length ? r.actions.map((a) => `Action "${a.title}" (${a.kind}), approval always${a.confirm_on_site ? ", then confirmation on your site" : ""}.`) : ["No actions."]),
    `At most ${r.limits.per_person_per_hour} messages an hour and ${r.limits.per_person_per_day} a day to one person.`,
  ];
}

export function nextQuestion(answers = {}) {
  for (const [n, q] of QUESTIONS.entries()) {
    const given = Object.hasOwn(answers, q.id);
    const parsed = given ? q.schema.safeParse(answers[q.id]) : null;
    if (parsed?.success) continue;
    return {
      done: false,
      step: `${n + 1} of ${QUESTIONS.length}`,
      question: { id: q.id, ask: q.ask, why: q.why, safe_default: q.default, answer_format: q.format },
      ...(given ? { rejected: problems(parsed.error) } : {}),
      how: `Ask the owner this one question in your own words, offering the default. Then call next_question again with all answers so far plus "${q.id}".`,
    };
  }
  const rules = rulesSchema.safeParse(rulesFrom(answers));
  if (!rules.success) return { done: false, rejected: problems(rules.error), how: "Fix these answers with the owner and call next_question again." };
  return {
    done: true,
    rules: rules.data,
    summary_for_owner: summarize(rules.data),
    how: "Show the owner the summary. When they agree, call generate_code with these rules.",
  };
}
