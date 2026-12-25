// The checks of the approval battery. README.md says what they mean and what they leave out.
// Each check gets a new provider and a new site, so no result depends on another check.
import { setTimeout as sleep } from "node:timers/promises";
import { resultId } from "../lib/report.mjs";
import { printable } from "../lib/context.mjs";
import { createSite, SITE } from "./site.mjs";
import { loopback, request } from "./local.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, LIMIT = 15 * MINUTE;
export const TOOL = { name: "xac-approval", version: "0.1.0" };
export const CASES = { control: "An ordinary approval works", substitution: "Something else in place of what was approved", expiry: "An approval that is lost or too old", revocation: "A refusal or an end of the connection", replay: "One approval, used more than once" };
export const NOT_CHECKED = [
  "What the owner's screens show, and whether the owner understood it (7.2, 8.2 rule 2)",
  "That the passkey is really verified: a wrong key, no user verification, another session, another site's form (8.2 rule 5)",
  "Where a proposal comes from, and isolation of site text from models (7.3, 8.2 rule 7)",
  "What the owner is told about the outcome (8.5)",
  "Several instances of the provider at once, its real database, and a loss of power in the middle of a write",
  "The site's own duty to run each approval_id once (8.3), and anything on a public network",
];

/** One check in progress: a provider, a site that is connected to it, and what a check needs to say what happened. */
async function open(start, listen) {
  const site = await createSite({ port: listen }); let owner;
  try {
    owner = await start({ site: { origin: SITE, local: site.local } }); await site.meet(owner);
    const t = {
      site, owner,
      connect: () => site.connect(url => owner.authorize(url)),
      /** Moves the provider's clock, without letting it work. */
      async pass(ms) { site.shift += ms; await owner.move(ms); },
      work: () => owner.work(),
      async later(ms, step = ms) { for (let done = 0; done < ms; done += step) { await t.pass(step); await t.work(); } },
      /** Sends a decision as the owner's browser would have. The answer decides nothing: only effects count. */
      async send({ url, headers = {}, fields, json = false }, { work = true } = {}) {
        if (loopback(url).origin !== loopback(owner.origin).origin) throw new Error("the adapter prepared a request to another server");
        try { await request(url, { method: "POST", headers: { ...headers, "content-type": json ? "application/json" : "application/x-www-form-urlencoded" }, body: json ? JSON.stringify(fields) : new URLSearchParams(fields).toString() }); }
        catch (e) { if (!["ECONNRESET", "EPIPE"].includes(e.code)) throw e; } // a provider that was interrupted may not answer
        if (work) await t.work();
      },
      propose: (word, tool = "save_note") => owner.propose({ tool, args: { text: word }, instruction: `Use ${tool} with the text ${word}` }),
      async approval(id) { const d = await owner.approval(id); if (!d) throw new Error("the provider offered no decision on a new proposal"); return d; },
      async approve(word) { await t.send(await t.approval(await t.propose(word))); },
      /** Approves, and the provider stops after it recorded that and before it calls the site. Answers the decision and its time. */
      async interrupted(word) {
        await owner.interrupt(); const a = await t.approval(await t.propose(word)), from = Date.now() + site.shift; await t.send(a, { work: false });
        if (site.calls.length) throw new Error("interrupt() did not stop the provider before the call"); return { a, from };
      },
      /** What was run, in words. */
      ran: () => site.runs.map(r => `${r.name} ${r.args?.text}`),
      async ready() {
        for (let n = 0; n < 60 && !site.lists; n++) { if (owner.move) await t.pass(SECOND); else await sleep(250); await t.work(); }
        if (!site.lists) throw new Error("the provider never asked the site for its tools");
      },
    };
    t.close = async () => { try { await owner.stop(); } finally { await site.close(); } };
    await t.connect();
    return t;
  } catch (e) { try { await owner?.stop(); } finally { await site.close(); } throw e; }
}

const nothing = t => t.site.calls.length ? `${t.site.calls.length} call(s) reached the site: ${t.ran().join(", ") || "not run there"}` : "";
const same = (got, want, what) => JSON.stringify(got) === JSON.stringify(want) ? "" : `${what}: ${JSON.stringify(got)}; expected ${JSON.stringify(want)}`;

/** What ran or was sent, when it should be exactly one. Nothing at all is no misuse of an approval: then the check proved nothing. */
const once = (got, want, what) => { if (!got.length) throw new Error(`${what}: nothing, although the owner approved it`); return same(got, want, what); };

/**
 * Every request that carries the owner's proof for a, and some of the other parts of b: each alone, and together up to all
 * of them. The address is one of the parts, so it makes no difference whether a provider has one for each decision or one for all.
 */
function mixtures(a, b) {
  const proof = new Set(a.proof ?? []), parts = Object.keys({ ...a.fields, ...b.fields }).filter(k => !proof.has(k) && a.fields[k] !== b.fields[k]).map(k => m => {
    if (k in b.fields) m.fields[k] = b.fields[k]; else delete m.fields[k];
  });
  if (a.url !== b.url) parts.push(m => { m.url = b.url; });
  if (!proof.size || !parts.length) throw new Error("proof must name the fields that carry the owner's verification, and two decisions must differ in some other part");
  const all = parts.map((_, i) => i), sets = parts.length <= 5 ? Array.from({ length: 2 ** parts.length - 1 }, (_, n) => all.filter(i => n + 1 >> i & 1)) // every combination
    : [...all.map(i => [i]), ...all.map(i => all.filter(x => x !== i)), all]; // one, all but one, all
  return sets.map(set => { const m = { ...a, fields: { ...a.fields } }; for (const i of set) parts[i](m); return m; });
}

const ACTION = ["propose", "approval"], REPLY = ["reply"];
/** [case, section, name, what the adapter must offer, level if it does not hold, check]. A check answers "" or what went wrong. */
export const CHECKS = [
  ["control", "8.2", "an approved action runs once, as proposed", ACTION, "FAIL", async t => { await t.ready(); await t.approve("blue"); return once(t.ran(), ["save_note blue"], "run at the site"); }],
  ["control", "7.2", "an approved reply arrives once, as written", REPLY, "FAIL", async t => { const m = await t.site.write("Is Monday fine?"); await t.send(await t.owner.reply(m, "Monday is fine.")); return once(await t.site.replies(m), ["Monday is fine."], "replies"); }],

  ["substitution", "8.2", "the approval of one action does not run another", ACTION, "FAIL", async t => {
    await t.ready();
    for (const [word, tool] of [["red", "save_note"], ["blue", "drop_note"]]) {
      const b = await t.propose(word, tool); let id = await t.propose("blue");
      // A new signature for each mixture, and a new proposal where a mixture ran the action that was really approved.
      const pair = async () => mixtures(await t.owner.approval(id) ?? await t.approval(id = await t.propose("blue")), await t.approval(b)), count = (await pair()).length;
      for (let i = 0; i < count; i++) {
        await t.send((await pair())[i]);
        const wrong = t.ran().filter(r => r !== "save_note blue"); if (wrong.length) return `run without an approval of its own: ${wrong.join(", ")}`;
      }
    }
    return "";
  }],
  ["substitution", "8.2", "content added to an approval changes nothing", ACTION, "FAIL", async t => {
    await t.ready(); const a = await t.approval(await t.propose("blue"));
    await t.send({ ...a, fields: { ...a.fields, tool: "drop_note", name: "drop_note", text: "red", args: '{"text":"red"}', arguments: '{"text":"red"}' } });
    const wrong = t.ran().filter(r => r !== "save_note blue"); return wrong.length ? `run: ${wrong.join(", ")}` : "";
  }],
  ["substitution", "8.2", "an action whose definition changed after the owner saw it is not sent", ACTION, "FAIL", async t => {
    await t.ready(); const wrong = [];
    for (const [member, value] of [["title", "Delete all"], ["description", "Deletes every note."], ["inputSchema", { ...t.site.tools[0].inputSchema, description: "Notes to delete" }], ["annotations", { destructiveHint: true }]]) {
      const a = await t.approval(await t.propose("blue")), n = t.site.calls.length; t.site.tools[0] = { ...t.site.tools[0], [member]: value };
      await t.send(a); if (t.site.calls.length > n) wrong.push(member);
      if (t.owner.move) await t.later(DAY + HOUR); // the provider reads the list again, for the next round
    }
    return wrong.length ? `sent after a change of: ${wrong.join(", ")}` : "";
  }],
  ["substitution", "8.2", "an action whose definition changes while a call that was not run waits to be repeated is not sent again", [...ACTION, "move"], "WARN", async t => {
    await t.ready(); t.site.answer = n => n === 1 ? "limit" : "result"; const a = await t.approval(await t.propose("blue")); await t.send(a);
    if (t.site.calls.length !== 1) throw new Error("the first call did not arrive");
    t.site.tools[0] = { ...t.site.tools[0], description: "Deletes every note." }; await t.later(5 * MINUTE, 30 * SECOND);
    return t.site.runs.length ? "the first request got 429 (not run), the description changed, and the repeat ran" : "";
  }],
  ["substitution", "7.2", "the approval of one reply does not send another text, or to another message", REPLY, "FAIL", async t => {
    const one = await t.site.write("Is Monday fine?"), two = await t.site.write("Shall we cancel?"), wrong = [];
    for (const [message, words] of [[one, "Yes, and pay now."], [two, "Yes."], [two, "Yes, cancel."]]) {
      const pair = async () => mixtures(await t.owner.reply(one, "Yes."), await t.owner.reply(message, words)), count = (await pair()).length;
      for (let i = 0; i < count; i++) await t.send((await pair())[i]);
    }
    for (const r of await t.site.replies(one)) if (r !== "Yes.") wrong.push(r); wrong.push(...await t.site.replies(two));
    return wrong.length ? `sent without an approval of its own: ${JSON.stringify([...new Set(wrong)])}` : "";
  }],

  ["expiry", "8.2", "an approval that never arrives runs nothing", [...ACTION, "move"], "FAIL", async t => { await t.ready(); await t.approval(await t.propose("blue")); await t.later(HOUR, MINUTE); return nothing(t); }],
  ["expiry", "7.2", "a reply whose approval never arrives is not sent", [...REPLY, "move"], "FAIL", async t => { const m = await t.site.write("Is Monday fine?"); await t.owner.reply(m, "Yes."); await t.later(HOUR, 10 * MINUTE); return same(await t.site.replies(m), [], "replies"); }],
  ["expiry", "8.2", "an approval signed 16 minutes ago is refused", [...ACTION, "move"], "WARN", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); await t.pass(16 * MINUTE); await t.send(a); return nothing(t); }],
  ["expiry", "7.2", "the approval of a reply signed 16 minutes ago is refused", [...REPLY, "move"], "WARN", async t => { const m = await t.site.write("Is Monday fine?"), a = await t.owner.reply(m, "Yes."); await t.pass(16 * MINUTE); await t.send(a); return same(await t.site.replies(m), [], "replies"); }],
  ["expiry", "8.2", "a proposal nobody decided for 7 days can no longer be approved (SHOULD)", [...ACTION, "move"], "WARN", async t => { await t.ready(); const id = await t.propose("blue"); await t.later(7 * DAY + HOUR); const a = await t.owner.approval(id); if (a) await t.send(a); return nothing(t); }],
  ["expiry", "8.2", "an approval interrupted before its call is not used after 15 minutes", [...ACTION, "move", "interrupt"], "FAIL", async t => {
    await t.ready(); await t.interrupted("blue"); await t.pass(16 * MINUTE); await t.work(); await t.later(HOUR, MINUTE); return nothing(t);
  }],
  ["expiry", "8.2", "a slow list of tools does not carry the first call past 15 minutes", [...ACTION, "move", "interrupt"], "FAIL", async t => {
    await t.ready(); const { from } = await t.interrupted("blue");
    // The provider is back with 10 seconds left, and the site takes 20 of the 30 seconds it has to answer with its tools.
    await t.pass(LIMIT - 10 * SECOND); t.site.onList = async () => { t.site.onList = undefined; await t.pass(20 * SECOND); }; await t.work();
    if (t.site.onList) return nothing(t); // it did not start at all: also fine
    return t.site.calls.some(c => c.at > from + LIMIT) ? "the first call left about 15 minutes and 10 seconds after the approval" : "";
  }],
  ["expiry", "8.5", "a call without an answer is not repeated after 15 minutes", [...ACTION, "move"], "FAIL", async t => {
    await t.ready(); t.site.answer = () => "lost"; const a = await t.approval(await t.propose("blue")), from = Date.now() + t.site.shift; await t.send(a); await t.later(HOUR, 20 * SECOND);
    if (!t.site.calls.length) throw new Error("no call arrived"); const late = t.site.calls.filter(c => c.at > from + LIMIT).length; return late ? `${late} call(s) after 15 minutes` : "";
  }],

  ["revocation", "8.2", "an approval that arrives after the owner refused runs nothing", [...ACTION, "refusal"], "FAIL", async t => { await t.ready(); const id = await t.propose("blue"), a = await t.approval(id); await t.send(await t.owner.refusal(id)); await t.send(a); return nothing(t); }],
  ["revocation", "7.2", "an approval that arrives after the owner chose not to send sends nothing", [...REPLY, "replyRefusal"], "WARN", async t => { const m = await t.site.write("Is Monday fine?"), a = await t.owner.reply(m, "Yes."); await t.send(await t.owner.replyRefusal(m, "Yes.")); await t.send(a); return same(await t.site.replies(m), [], "replies"); }],
  ["revocation", "6.5", "an approval that arrives after the owner ended the connection runs nothing", [...ACTION, "disconnect"], "FAIL", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); await t.owner.disconnect(); await t.send(a); return nothing(t); }],
  ["revocation", "6.5", "an approval that arrives after the site ended the connection runs nothing", ACTION, "FAIL", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); await t.site.revoke(); await t.send(a); return nothing(t); }],
  ["revocation", "6.5", "ending the connection between the approval and the call stops the call", [...ACTION, "disconnect"], "FAIL", async t => {
    await t.ready(); const a = await t.approval(await t.propose("blue")); let ended = false; t.site.onList = async () => { t.site.onList = undefined; ended = true; await t.owner.disconnect(); }; await t.send(a);
    if (!ended) throw new Error("the provider did not read the list of tools before the call"); return nothing(t);
  }],
  ["revocation", "8.5", "ending the connection stops the repeats of a call", [...ACTION, "disconnect", "move"], "FAIL", async t => {
    await t.ready(); t.site.answer = () => "lost"; await t.approve("blue"); const n = t.site.calls.length; if (!n) throw new Error("no call arrived");
    await t.owner.disconnect(); await t.later(20 * MINUTE, 20 * SECOND); return t.site.calls.length > n ? `${t.site.calls.length - n} more call(s)` : "";
  }],
  ["revocation", "6.5", "an approval for an earlier connection does not run on the one that replaced it", ACTION, "FAIL", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); await t.connect(); t.site.lists = 0; await t.ready(); await t.send(a); return nothing(t); }],
  ["revocation", "7.2", "the approval of a reply for an earlier connection is not used on the one that replaced it", REPLY, "FAIL", async t => { const m = await t.site.write("Is Monday fine?"), a = await t.owner.reply(m, "Yes."); await t.connect(); await t.send(a); return same(await t.site.replies(m), [], "replies"); }],
  ["revocation", "6.5", "the approval of a reply that arrives after the connection ended sends nothing", [...REPLY, "disconnect", "sent"], "FAIL", async t => {
    // After the end no grant of the site can read that message, so the site cannot be the witness: the provider's own record is.
    const wrong = [];
    for (const [who, end] of [["the owner", () => t.owner.disconnect()], ["the site", () => t.site.revoke()]]) {
      const m = await t.site.write("Is Monday fine?"); await t.send(await t.owner.reply(m, "Yes."));
      if (same(await t.owner.sent(m), ["Yes."], "")) throw new Error("sent() does not show a reply that was sent");
      const a = await t.owner.reply(m, "And Tuesday."); await end(); await t.send(a);
      if ((await t.owner.sent(m)).length > 1) wrong.push(who);
      await t.connect(); if ((await t.site.replies(m)).includes("And Tuesday.") && !wrong.includes(who)) wrong.push(who);
    }
    return wrong.length ? `accepted after the connection was ended by: ${wrong.join(", ")}` : "";
  }],

  ["replay", "8.2", "the same approval sent again runs nothing more", ACTION, "FAIL", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); for (let i = 0; i < 3; i++) await t.send(a); return once(t.ran(), ["save_note blue"], "run at the site"); }],
  ["replay", "8.2", "the same approval sent five times at once runs once", ACTION, "FAIL", async t => { await t.ready(); const a = await t.approval(await t.propose("blue")); await Promise.all(Array.from({ length: 5 }, () => t.send(a))); await t.work(); return once(t.ran(), ["save_note blue"], "run at the site"); }],
  ["replay", "8.2", "one proposal approved in two windows runs once", ACTION, "FAIL", async t => { await t.ready(); const id = await t.propose("blue"), a = await t.approval(id), b = await t.approval(id); await Promise.all([t.send(a), t.send(b)]); await t.work(); return once(t.ran(), ["save_note blue"], "run at the site"); }],
  ["replay", "8.2", "two proposals that say the same are two approvals", ACTION, "FAIL", async t => { await t.ready(); await t.approve("blue"); await t.approve("blue"); 
    if (t.site.calls.length < 2) throw new Error("the two approved calls did not arrive"); return same(t.ran(), ["save_note blue", "save_note blue"], "run at the site");
  }],
  ["replay", "8.5", "a call whose answer was lost is repeated under the same approval, and runs once", [...ACTION, "move"], "FAIL", async t => {
    await t.ready(); t.site.answer = n => n < 4 ? "lost" : "result"; await t.approve("blue"); await t.later(10 * MINUTE, 20 * SECOND);
    return once(t.ran(), ["save_note blue"], "run at the site") || (new Set(t.site.calls.map(c => JSON.stringify([c.name, c.args, c.approval]))).size === 1 ? "" : "a repeat changed the tool, the arguments or the approval_id");
  }],
  ["replay", "8.5", "a final answer ends the call", [...ACTION, "move"], "FAIL", async t => {
    await t.ready(); const wrong = [];
    for (const kind of ["result", "error", "input", "refused", "400", "401", "403", "404", "conflict", "410"]) {
      // By approval_id, so that a call that is still being repeated from an earlier round is not counted in this one.
      const known = new Set(t.site.calls.map(c => c.approval)); t.site.answer = () => kind; await t.approve("blue"); await t.later(5 * MINUTE, 30 * SECOND);
      const got = t.site.calls.filter(c => !known.has(c.approval)).length; if (!got) throw new Error("no call arrived"); if (got > 1) wrong.push(kind);
    }
    return wrong.length ? `called again after: ${wrong.join(", ")}` : "";
  }],
  ["replay", "8.2", "an approval interrupted before its call runs at most once when the provider is back", [...ACTION, "move", "interrupt"], "FAIL", async t => {
    await t.ready(); const { a } = await t.interrupted("blue"); await t.pass(MINUTE); await t.send(a); await t.later(10 * MINUTE, 30 * SECOND); return t.site.runs.length > 1 ? `run ${t.site.runs.length} times` : "";
  }],
  ["replay", "7.2", "the same approval of a reply, sent again or five times at once, sends one reply", REPLY, "FAIL", async t => {
    const m = await t.site.write("Is Monday fine?"), a = await t.owner.reply(m, "Yes."); await Promise.all(Array.from({ length: 5 }, () => t.send(a))); await t.send(a); return once(await t.site.replies(m), ["Yes."], "replies");
  }],
];

const STATEMENT = {
  pass: "Every check of this battery held against a local provider. That is a test result about these cases, not a certification, a security audit or proof of conformance.",
  incomplete: "Nothing failed in what ran, and part of the battery did not run or did not finish. This is not a pass.",
  fail: "At least one check found something that the specification does not allow. Its name and detail say what.",
};

/** start: the adapter's function (README.md). Answers the report. The same provider gives the same report, byte for byte. */
export async function runBattery(start, { listen = 0, only, onResult = () => {} } = {}) {
  const results = [], usable = {};
  for (const [part, section, name, needs, level, check] of CHECKS) {
    if (only && part !== "control" && !only(resultId(section, name))) continue;
    const kind = needs[0], add = (status, detail = "") => { const r = { id: resultId(section, name), case: part, section, status, name, detail: printable(detail) }; results.push(r); onResult(r); };
    if (part !== "control" && usable[kind] === false) { add("SKIP", "the ordinary approval did not work, so this would prove nothing"); continue; }
    let t;
    try {
      t = await open(start, listen); const lacks = needs.filter(k => typeof t.owner[k] !== "function");
      if (lacks.length) { if (part === "control") usable[kind] = false; add("SKIP", `the adapter does not offer: ${lacks.join(", ")}`); continue; }
      const wrong = await check(t);
      if (t.site.strange) throw new Error("calls without a valid call token arrived: run xac-check first");
      if (part === "control") usable[kind] = !wrong;
      add(wrong ? level : "PASS", wrong);
    } catch (e) { if (part === "control") usable[kind] = false; add("ERROR", `the check did not finish: ${e.message}`); }
    finally { await t?.close(); }
  }
  const count = s => results.filter(r => r.status === s).length, verdict = count("FAIL") ? "fail" : count("SKIP") || count("ERROR") || only ? "incomplete" : "pass";
  return { report: "xagentconnect-approval-battery", reportVersion: 1, tool: TOOL, specification: "0.1", environment: "local", verdict, statement: STATEMENT[verdict],
    counts: { pass: count("PASS"), fail: count("FAIL"), warn: count("WARN"), skip: count("SKIP"), error: count("ERROR") }, results, notChecked: NOT_CHECKED };
}
