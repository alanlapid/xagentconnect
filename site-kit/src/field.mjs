// The rules of your site, applied in the open (proposal 0010, a draft). Only with experimental.field.
// Code that counts applies a rule, or a person of your team who is signed in. Nothing here takes the word of a model.
import { publicPart, random, sha256, signingKeys, signJwt, thumbprint, verifiedBy } from "./jose.mjs";
import { connectionId } from "./connections.mjs";
import { ALONE, ANSWER_HOURS, CASE_DAYS, CASE_FILE, caseEnd, COUNTED, DECISION, DECISIONS, DELEGATED, HELD, HOLD, HOLDS, isTime, line, LONGEST, longest, PIECES, readRules, sharesKey } from "./field-rules.mjs";
import { decisionClaims, nameable, readDecision, requestClaims } from "./hold-notice.mjs";
import { checkFile, fitFile } from "./case.mjs";
import { refuse, unavailable } from "./errors.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR, NOTICE = 7 * DAY, TURN = 60_000, LISTED = 90 * DAY, seconds = ms => Math.floor(ms / 1000);
export const RULES_PATH = "/.well-known/agent-client/rules.json", APPEALS_PATH = "/agent/appeals";
export const versionPath = n => `/.well-known/agent-client/rules-${n}.json`;
const clientOf = origin => `${origin}/.well-known/agent-client/client.json`;

/** What stops a file at the desk of its author, in words. A provider that reads the same file takes it. */
const authorProblem = ({ problem, doubt }) => problem ?? doubt;
const isCase = v => typeof v === "string" && /^c-[\w-]{24}$/.test(v); // a number that this kit gave: nothing else reaches your database
/** The longest that an action keeps its turn, and how many people may object to one hold. */
const LONG_TURN = 15 * 60_000, OBJECTIONS = 5;
/**
 * The versions you configured, oldest first: [{ text, doc, s256 }]. Throws the first problem, in words. One that stopped
 * counting over 90 days ago is not in `earlier` any more, so it is left out here: you may keep every file.
 */
function versionsOf(texts, origin, now) {
  if (!Array.isArray(texts) || !texts.length || !texts.every(t => typeof t === "string")) throw new Error("rules is a list with the exact text of each version of your rules file");
  const given = texts.map(text => { const read = readRules(text, clientOf(origin)), problem = authorProblem(read), { doc } = read; if (problem) throw new Error(problem); return { text, doc, s256: sha256(text) }; }).sort((a, b) => a.doc.rules_version - b.doc.rules_version);
  if (new Set(given.map(v => v.doc.rules_version)).size !== given.length) throw new Error("two files have one rules_version. A changed file is a new version");
  const newest = given.at(-1).doc, listed = newest.earlier ?? [], all = given.filter((v, i) => i === given.length - 1 || listed.some(e => e.rules_version === v.doc.rules_version) || Date.parse(given[i + 1].doc.valid_from) > now - LISTED);
  if (newest.rules_version > 1 && !newest.earlier) throw new Error("from the second version on, earlier lists the versions before it");
  for (const e of listed) {
    const i = all.findIndex(v => v.doc.rules_version === e.rules_version), v = all[i];
    if (!v) throw new Error(`version ${e.rules_version} is in earlier, so its text is needed too: it is still served`);
    if (v.s256 !== e.s256) throw new Error(`version ${e.rules_version} is not the text that earlier has the hash of`);
    if (e.url !== origin + versionPath(e.rules_version)) throw new Error(`version ${e.rules_version} is served at ${versionPath(e.rules_version)}`);
    if (Date.parse(e.valid_until) !== Date.parse(all[i + 1].doc.valid_from)) throw new Error(`version ${e.rules_version} is valid until the next one is`);
  }
  if (listed.length !== all.length - 1) throw new Error("earlier lists each of the other versions that you give");
  return all;
}

/** Problems with the option `field`, in words. o: all the options of the kit. */
export function fieldProblems(o) {
  const f = o.field, on = o.experimental?.field === true, list = [], need = (ok, what) => { if (!ok) list.push(`field: ${what}`); };
  if (!on) return f === undefined ? [] : ["field: it goes with experimental.field: true"];
  if (f === null || typeof f !== "object") return ["field: { rules, staff }, see README.md"];
  need(Array.isArray(o.actions) && o.actions.length > 0, "it needs actions");
  need(typeof f.staff === "function", "staff: a function from a request to the id of the signed-in person of your team, or null");
  for (const k of ["onHold", "onAppeal", "onDecision", "onFileRequest"]) need(f[k] === undefined || typeof f[k] === "function", `${k}: a function`);
  let all; try { all = versionsOf(f.rules, o.origin, o.now?.() ?? Date.now()); } catch (e) { need(false, e.message); return list; }
  const names = (Array.isArray(o.actions) ? o.actions : []).map(a => a?.name), { doc } = all.at(-1), mine = (o.keys?.keys ?? []).map(thumbprint), before = (Array.isArray(o.retiredKeys) ? o.retiredKeys : []).map(r => r?.key);
  for (const k of o.keys?.keys ?? []) need(nameable(k?.kid), "keys: with field, a kid is at most 200 letters, digits or _ . : + / = ~ -, because it goes in every notice");
  for (const t of new Set([...doc.exit_tools, ...doc.rules.flatMap(r => r.tools)])) need(names.includes(t), `${t} is not one of your actions`);
  // What a mandate did can be undone, also while something is held (0016, section 5): in the file in force, and in each one that waits.
  if (o.experimental?.mandates === true) {
    const t = o.now?.() ?? Date.now(), from = Math.max(0, all.findLastIndex(v => Date.parse(v.doc.valid_from) <= t));
    for (const a of (Array.isArray(o.actions) ? o.actions : []).filter(a => a?.mandate)) for (const { doc: d } of all.slice(from)) need(d.exit_tools.includes(a.mandate.undo), `${a.name}: ${a.mandate.undo}, which undoes it, has to be in the exit_tools of version ${d.rules_version} of your rules`);
  }
  for (const { doc: d } of all) {
    if (d.appeal_url !== undefined) need(d.appeal_url === o.origin + APPEALS_PATH, `appeal_url is ${o.origin}${APPEALS_PATH}, the page of this kit`);
    for (const r of d.rules) {
      need(r.per !== "provider", `rule ${r.id}: this kit counts for each connection, never for a whole provider`);
      need(r.kind !== "quantity" || typeof f.open?.[r.id] === "function", `open["${r.id}"]: a function from { account } to a list of times, one for each that is open`);
      need(r.kind === "quantity" || !COUNTED.includes(r.kind) || (r.limit <= 1000 && r.window_seconds <= 30 * 86400), `rule ${r.id}: this kit counts up to 1,000 in at most 30 days`);
    }
    need(!sharesKey(d.arbiter, [...(o.keys?.keys ?? []), ...before]), "arbiter: it has a key of this site, and nobody judges a case of their own");
    // With a key there, the other company could sign everything else as this site (section 5.4).
    for (const s of d.signers ?? []) need(!s.jwks.keys.some(k => mine.includes(thumbprint(k))), `signers: ${s.id} has a key of this site`);
  }
  if (f.signer !== undefined) {
    const s = (doc.signers ?? []).find(x => x.id === f.signer?.id);
    need(s && typeof f.signer.sign === "function" && s.jwks.keys.some(k => k.kid === f.signer.kid), "signer: { id, kid, sign } of one of the signers of your rules file");
  }
  return list;
}

/** The text of the next version. earlier: the texts of all the versions before. draft: rules, exit_tools, exit_url and the like. */
export function rulesFile({ origin, draft, earlier = [], now = Date.now() }) {
  const before = earlier.length ? versionsOf(earlier, origin, now) : [], last = before.at(-1)?.doc;
  const from = draft.valid_from ?? new Date(Math.max(seconds(now + (last ? 8 * DAY : 0)) * 1000, last ? Date.parse(last.valid_from) : 0)).toISOString();
  // A stricter rule is known a week before it counts. Which change is stricter is not for a program to say: all of them wait.
  if (last && !(isTime(from) && Date.parse(from) >= now + NOTICE)) throw new Error("valid_from: a new version counts 7 days after it is published, or later");
  if (last && Date.parse(from) < Date.parse(last.valid_from)) throw new Error("valid_from: not before that of the version before it");
  const past = before.map((v, i) => ({ rules_version: v.doc.rules_version, s256: v.s256, url: origin + versionPath(v.doc.rules_version), valid_until: before[i + 1]?.doc.valid_from ?? from })).filter(e => Date.parse(e.valid_until) > now - LISTED);
  const text = `${JSON.stringify({ rules_version: (last?.rules_version ?? 0) + 1, client_id: clientOf(origin), ...draft, valid_from: from, appeal_url: origin + APPEALS_PATH, ...(last ? { earlier: past } : {}) }, null, 2)}\n`;
  const problem = authorProblem(readRules(text, clientOf(origin))); if (problem) throw new Error(problem);
  return text;
}

export function createField({ store, connections, now, wait, origin, clientId, pageOrigin, signingKey, onError, options }) {
  const { open = {}, staff, onHold, onAppeal, onDecision, onFileRequest, signer } = options, all = versionsOf(options.rules, origin, now());
  const tell = (fn, ...a) => { Promise.resolve().then(() => fn?.(...a)).catch(e => onError(e, "field")); };

  // --- which rules count now ------------------------------------------------------------------------------
  const seen = new Map();
  /** When this version was first published by this site, in milliseconds. All instances share the answer. */
  async function published(v) {
    if (!seen.has(v.s256)) { await store.create("rules", v.s256, { at: now() }); seen.set(v.s256, (await store.get("rules", v.s256)).value.at); }
    return seen.get(v.s256);
  }
  const publish = () => Promise.all(all.map(published));
  /** The version in force, with the first moment whose facts may count, or null. */
  async function current() {
    const v = all.findLast(x => Date.parse(x.doc.valid_from) <= now()); if (!v) return null;
    const since = await published(v) + (v.doc.rules_version > 1 ? NOTICE : 0);
    return since <= now() ? { ...v, since: Math.max(seconds(since), Math.ceil(Date.parse(v.doc.valid_from) / 1000)) } : null;
  }

  /** The exit_tools in force. While a new version waits for its week, those of the one before. Throws if no version counts yet. */
  async function exitTools() {
    for (const v of all.toReversed()) if (Date.parse(v.doc.valid_from) <= now() && await published(v) + (v.doc.rules_version > 1 ? NOTICE : 0) <= now()) return v.doc.exit_tools;
    throw unavailable("No version of the rules counts yet.", 60);
  }

  // --- the ledger of a connection: what was counted, whose turn it is, and its cases -----------------------
  const ledger = async id => { const r = await store.get("ledger", id); return { version: r?.version, value: r?.value ?? { events: [], cases: [], last: 0 } }; };
  // Only what a rule counts is kept, and only for as long as its window. The cases are named until the last one is gone.
  const counting = all.flatMap(v => v.doc.rules).filter(r => ["rate", "repeat"].includes(r.kind)), counted = (name, l = counting) => Math.max(0, ...l.filter(r => r.tools.includes(name)).map(r => r.window_seconds * 1000)), holding = counting.filter(r => r.then === "hold");
  const save = (id, version, value) => { const v = { ...value, events: value.events.filter(e => e.t > now() - counted(e.n)) }, o = { expiresAt: now() + LONGEST * HOUR + (CASE_DAYS + 5) * DAY }; return version === undefined ? store.create("ledger", id, v, o) : store.replace("ledger", id, version, v, o); };
  async function change(id, fn) {
    for (let n = 0; n < 40; n++) { const l = await ledger(id), next = fn(structuredClone(l.value)); if (!next || await save(id, l.version, next)) return; }
    throw new Error("the ledger of a connection is changing too often");
  }

  // --- a case ---------------------------------------------------------------------------------------------
  const deadline = v => v.appeal ? v.appeal.at + ANSWER_HOURS * HOUR : Infinity;
  /** Worked out when it is read, so that a hold ends without anybody doing anything. */
  function state(v) {
    if (v.lifted || v.decision?.outcome === "lifted" || (v.rulings ?? []).some(r => r.outcome === "lifted")) return "lifted";
    if (now() >= v.claims.until * 1000 || (now() >= deadline(v) && !(v.decision && v.decision.at < deadline(v)))) return "ended";
    return v.decision ? "upheld" : v.appeal ? "appealed" : "open";
  }
  /** The arbiter of the rules that this case rests on, or undefined. */
  const rulesOf = v => all.find(x => x.s256 === v.claims.rule.s256), arbiterOf = v => rulesOf(v)?.doc.arbiter;
  /** All that is signed about a case, by this site and by the arbiter. Two opposed ones are both there. */
  /** For a connection that took the place of the one of the case: what this site decided, and not what an arbiter signed for another provider. */
  const signedOf = (v, who) => cameAlong(v, who) ? (v.decision ? [decisionOf(v, who)] : []) : [...(v.decision ? [decisionOf(v)] : []), ...(v.rulings ?? []).map(r => r.jws)];
  const opposed = v => new Set([...(v.decision ? [v.decision] : []), ...(v.rulings ?? [])].map(d => d.outcome)).size > 1;
  const inForce = v => ["open", "appealed", "upheld"].includes(state(v));
  /** Until when somebody can object: 30 days after the hold ended, also if it ended by itself. */
  const objectUntil = v => caseEnd(v.claims) * 1000;
  /** It is kept for as long, and until whoever objected last has had the time to read the answer. If the person was erased, until the hold ends. */
  const kept = v => v.erased ? { expiresAt: v.claims.until * 1000, ...(v.appeal && !v.decision ? { at: v.appeal.at } : {}) } : ({ expiresAt: Math.max(objectUntil(v), ...(v.appeal ? [v.appeal, ...(v.more ?? [])].map(a => a.at + ANSWER_HOURS * HOUR + 7 * DAY) : [])), ...(v.appeal && !v.decision ? { at: v.appeal.at } : {}) });
  const casesOf = async value => (await Promise.all(value.cases.map(c => store.get("hold", c)))).filter(Boolean).map(r => r.value);
  /**
   * The cases that a ledger names, 60 at most. A hold in force is never left out for one that is over, however many of those
   * there are and whenever they began: else enough cases that ended would take a hold away. Then the newest stay.
   */
  const NAMED = 60;
  async function named(cases) {
    if (cases.length <= NAMED) return cases;
    const all = (await Promise.all(cases.map(async c => [c, (await store.get("hold", c))?.value]))).filter(([, v]) => v), rank = ([, v]) => inForce(v) ? 1 : 0;
    const keep = new Set(all.sort((x, y) => rank(x) - rank(y) || x[1].claims.iat - y[1].claims.iat).slice(-NAMED).map(([c]) => c));
    return cases.filter(c => keep.has(c));
  }
  const caseOf = async caseId => isCase(caseId) ? store.get("hold", caseId) : null;
  /** Its signed calls go 30 days after the hold in any case, also if somebody objected on the last day and the answer stays longer. */
  const ownPieces = caseId => sha256(`case\n${caseId}`);
  async function apart(v) {
    if (!v.pieces || v.erased || kept(v).expiresAt <= objectUntil(v)) return v;
    const { pieces, ...rest } = v; await store.create("piece", ownPieces(v.claims.case_id), { pieces }, { expiresAt: objectUntil(v) }); return rest;
  }
  const piecesOf = async v => v.pieces ?? (await store.get("piece", ownPieces(v.claims.case_id)))?.value.pieces ?? [];
  /** fn answers the new value, or throws. */
  async function changeCase(caseId, fn) {
    for (let n = 0; n < 20; n++) {
      const r = await caseOf(caseId); if (!r) throw refuse("no_such_case", "There is no such case.", { status: 404 });
      const v = await apart(await fn(structuredClone(r.value))); if (await store.replace("hold", caseId, r.version, v, kept(v))) return v;
    }
    throw new Error("a case is changing too often");
  }
  const view = v => ({ caseId: v.claims.case_id, account: v.account, state: state(v), rule: v.claims.rule.id, tools: v.claims.tools, facts: v.claims.facts, evidence: v.claims.evidence.map(e => v.records?.[e.id] ? { ...e, record: v.records[e.id] } : e), since: v.claims.iat * 1000, until: v.claims.until * 1000, decidedBy: v.by ?? "rule", confirmed: v.claims.confirmed,
    ...(v.appeal ? { appeal: { at: v.appeal.at, answerBy: deadline(v), text: v.appeal.text, contact: v.appeal.contact, ...(v.more?.length ? { more: v.more.map(({ at, text, contact }) => ({ at, text, contact })) } : {}) } } : {}), ...(v.decision ? { decision: { outcome: v.decision.outcome, reason: v.decision.reason, at: v.decision.at } } : {}),
    ...(v.rulings ? { rulings: v.rulings.map(({ outcome, reason, at }) => ({ outcome, reason, at })) } : {}), ...(opposed(v) ? { opposed: true } : {}), ...(v.asked ? { fileAskedAt: v.asked } : {}) });

  // --- signing --------------------------------------------------------------------------------------------
  const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
  /** Signed by the other company, if the rules in force let it apply this rule. Else null: then the site signs, each time it is read. */
  async function delegated(doc, claims) {
    const s = signer && (doc.signers ?? []).find(x => x.id === signer.id);
    if (!s || !s.may.includes(claims.rule.id) || claims.iat * 1000 >= Date.parse(s.until)) return null;
    const input = `${b64({ typ: DELEGATED, alg: "ES256", kid: signer.kid })}.${b64({ ...claims, signer: s.id })}`;
    const jws = `${input}.${Buffer.from(await signer.sign(Buffer.from(input))).toString("base64url")}`;
    if (!verifiedBy(jws, signingKeys(s.jwks.keys))) throw new Error("the signer gave a signature that its published key does not verify");
    return jws;
  }
  /**
   * A case that came with a change of provider (proposal 0017, section 8): it was made for the connection before, and `who` is
   * the one that took its place. Never so without experimental.providerChange: a ledger then names only its own cases.
   */
  const cameAlong = (v, who) => !!who && (v.claims.aud !== who.iss || v.claims.sub !== who.sub);
  /** A name for what is signed again for the connection that took the place: the same one each time. */
  const again = (jti, who) => sha256(`${jti}\n${who.iss}\n${who.sub}`).slice(0, 22);
  /**
   * The site's own notices are signed when they go out: with the key that signs now, and the same claims. For a connection that
   * took the place of the one of the case, the same hold is said to its provider: the same case, start, end, rule and facts,
   * and nothing longer. The site signs that one itself, also where another company signed the first.
   */
  const notice = (v, who) => cameAlong(v, who) ? signJwt(signingKey, HOLD, { ...v.claims, aud: who.iss, sub: who.sub, jti: again(v.claims.jti, who) }) : v.jws ?? signJwt(signingKey, HOLD, v.claims);

  /** Which cases an account had, so that they can be erased with it also when its agent is gone. */
  const casesOfAccount = account => sha256(`cases\n${account}`);
  async function remember(account, caseId) {
    for (let n = 0; n < 20; n++) {
      const id = casesOfAccount(account), r = await store.get("cases", id), v = { cases: [...(r?.value.cases ?? []), caseId].slice(-200) }, o = { expiresAt: now() + LONGEST * HOUR + (CASE_DAYS + 15) * DAY };
      if (r ? await store.replace("cases", id, r.version, v, o) : await store.create("cases", id, v, o)) return;
    }
    throw new Error("the cases of an account are changing too often");
  }
  /**
   * Erases what the kit keeps about the cases of an account, when the person asks for it (section 8). A case whose hold is over
   * goes. One in force keeps what the hold is made of until it ends, and loses the name of the account, the words of whoever
   * objected, your records and the signed calls. Answers { erased, inForce }, two numbers.
   */
  async function erase(account) {
    const c = await connections.ofAccount(String(account)), listed = (await store.get("cases", casesOfAccount(account)))?.value.cases ?? [], done = { erased: 0, inForce: 0 };
    for (const caseId of new Set([...listed, ...(c ? (await ledger(c.id)).value.cases : [])])) {
      await store.take("piece", ownPieces(caseId)); const v = (await caseOf(caseId))?.value; if (!v || v.erased || v.account !== account) continue;
      if (!inForce(v)) { await store.take("hold", caseId); done.erased++; continue; }
      const bare = ({ text, contact, ...a }) => ({ ...a, text: "" });
      await changeCase(caseId, ({ account: _, pieces, records, ...x }) => ({ ...x, erased: true, ...(x.appeal ? { appeal: bare(x.appeal) } : {}), ...(x.more ? { more: x.more.map(bare) } : {}) })); done.inForce++;
    }
    await store.take("cases", casesOfAccount(account)); return done;
  }

  /** Makes the case. Answers its record, or null if the ledger changed meanwhile: then nothing was made. */
  async function make({ id, version, value }, { iss, sub, account }, rules, rule, { tools, facts, evidence, by, hours, pieces, records }) {
    const iat = seconds(now()), claims = { iss: clientId, aud: iss, sub, iat, jti: random(16), case_id: `c-${random(18)}`, rule: { id: rule.id, rules_version: rules.doc.rules_version, s256: rules.s256 }, scope: "tools", tools, facts, evidence,
      decided_by: by ? "person" : "rule", confirmed: false, until: iat + Math.floor(hours * 3600), appeal_url: rules.doc.appeal_url, exit_url: rules.doc.exit_url };
    const jws = await delegated(rules.doc, claims), v = { claims, account, connection: id, ...(pieces?.length ? { pieces } : {}), ...(records ? { records } : {}), ...(jws ? { jws } : {}), ...(by ? { by } : {}) };
    await remember(account, claims.case_id); if (!await store.create("hold", claims.case_id, v, kept(v))) throw new Error("a case could not be kept");
    // The case is there before the ledger names it. If the ledger went on meanwhile, it never was.
    const { turn, ...rest } = value;
    if (!await save(id, version, { ...rest, cases: await named([...value.cases, claims.case_id]), last: iat })) { await store.take("hold", claims.case_id); return null; }
    tell(onHold, view(v)); return v;
  }

  // --- a call ---------------------------------------------------------------------------------------------
  const say = text => ({ content: [{ type: "text", text }], isError: true });
  const held = (v, who) => ({ ...say(`The action was not run. This site holds it until ${new Date(v.claims.until * 1000).toISOString()}. Case ${v.claims.case_id}.`), _meta: { [HELD]: notice(v, who) } });

  /** The facts of a broken rule, or null. hold: whether they may start a hold: all of them new, and under this version of the rules. */
  async function broken(rule, value, call, since) {
    const t = seconds(call.t), fresh = from => from > value.last && from >= since;
    if (rule.kind === "quantity") {
      const times = (await open[rule.id]({ account: call.account })).map(x => seconds(new Date(x).getTime()));
      if (times.some(x => !Number.isSafeInteger(x))) throw new Error(`open["${rule.id}"] answers a list of times`);
      if (times.length + 1 <= rule.limit) return null;
      const from = Math.min(t, ...times);
      return { facts: { kind: rule.kind, limit: rule.limit, count: times.length + 1, from, to: t }, evidence: [call], hold: fresh(from) };
    }
    const past = value.events.filter(e => rule.tools.includes(e.n) && e.t > call.t - rule.window_seconds * 1000 && (rule.kind === "rate" || e.w === call.w)), events = [...past, call];
    if (events.length <= rule.limit) return null;
    // What an earlier hold already stood on counts for the limit, and never again for a hold.
    // Neither does a call of the connection before a change of provider (0017, section 8): the provider of this one never sent it.
    const news = events.filter(e => !e.c && fresh(seconds(e.t)));
    if (news.length <= rule.limit) return { facts: null, hold: false };
    return { facts: { kind: rule.kind, limit: rule.limit, count: news.length, window_seconds: rule.window_seconds, from: seconds(Math.min(...news.map(e => e.t))), to: t }, evidence: news, hold: true };
  }

  // --- the signed calls that a case may need (section 8) ----------------------------------------------------
  // A call that can lead to a hold is kept for as long as it counts. A case keeps those that its notice names, and no other.
  const pieceId = (id, approvalId) => sha256(`${id}\n${approvalId}`);
  const keep = (id, call, signed) => store.create("piece", pieceId(id, call.id), signed, { expiresAt: now() + counted(call.n, holding) + HOUR });
  const frozen = async (id, calls, now_) => (await Promise.all(calls.map(async e => { const s = e.id === now_.id ? now_.signed : (await store.get("piece", pieceId(id, e.id)))?.value; return s && { kind: "call", id: e.id, s256: e.b, ...s }; }))).filter(Boolean);

  /** Keeps the turn while the action runs, 15 minutes at most. If this process stops, the turn ends by itself within a minute. */
  function stay(id, mark) {
    const from = now(), timer = setInterval(() => {
      if (now() - from > LONG_TURN) return clearInterval(timer);
      change(id, v => v.turn?.id === mark ? { ...v, turn: { id: mark, until: now() + TURN } } : null).catch(e => onError(e, "field"));
    }, TURN / 4); timer.unref?.();
    return () => clearInterval(timer);
  }

  /**
   * Before an action runs. Answers { stop } with the answer to give, or { left }, to be called when it ended: ran is false
   * if the action refused and did nothing. An action for leaving is never looked at (section 5).
   * problem: "schema" or "size", if the call is not well made.
   */
  async function enter({ iss, sub, account }, { name, approvalId, body, what, problem, signed }) {
    const free = { left: async () => {} }, id = connectionId(iss, sub), mark = random(12), who = { iss, sub, account };
    if (all.at(-1).doc.exit_tools.includes(name)) return free;
    try {
      const rules = await current(), mine = rules && !rules.doc.exit_tools.includes(name) ? rules.doc.rules.filter(r => r.tools.includes(name) && (problem ? r.kind === "form" : COUNTED.includes(r.kind))) : [], turns = mine.some(r => r.kind === "quantity");
      const release = v => { if (v.turn?.id === mark) delete v.turn; return v; };
      for (const until = now() + TURN; ; ) {
        const l = await ledger(id), value = l.value, active = (await casesOf(value)).filter(v => inForce(v) && v.claims.tools.includes(name));
        const stop = async result => { if (value.turn?.id === mark) await change(id, release); return { stop: result }; };
        if (active.length) return await stop(held(active.at(-1), who));
        if (!mine.length) return free;
        // What is open can only be counted by one call at a time: two at once would both see room for one.
        if (turns && value.turn?.id !== mark) {
          if (!value.turn || value.turn.until <= now()) { await save(id, l.version, { ...value, turn: { id: mark, until: now() + TURN } }); continue; }
          if (now() >= until) throw new Error("other calls of this connection are still running");
          await wait(50); continue;
        }
        const call = { t: now(), id: approvalId, b: body, n: name, w: what, account }; let next = false;
        for (const rule of mine) {
          const b = problem ? { facts: { kind: "form", problem, from: seconds(call.t), to: seconds(call.t) }, evidence: [call], hold: seconds(call.t) > value.last && seconds(call.t) >= rules.since } : await broken(rule, value, call, rules.since);
          if (!b) continue;
          if (rule.then !== "hold" || !b.hold) return await stop(say(`The action was not run. A rule of this site: ${rule.text}`));
          const named = b.evidence.filter(e => nameable(e.id)).slice(-PIECES), pieces = await frozen(id, named, { id: approvalId, signed });
          const v = await make({ id, version: l.version, value }, who, rules, rule, { tools: rule.tools, facts: b.facts, pieces, evidence: named.map(e => ({ kind: "call", id: e.id, s256: e.b })), hours: longest(rule) });
          if (v) return { stop: held(v, who) };
          next = true; break;
        }
        if (next) continue;
        if (problem) return free;
        const { account: _, ...event } = call, counts = counted(name) > 0; if (!turns && !counts) return free;
        if (!await save(id, l.version, { ...value, events: counts ? [...value.events, event] : value.events })) continue;
        if (counts && signed && counted(name, holding)) await keep(id, call, signed);
        const done = turns ? stay(id, mark) : () => {};
        return { left: ran => { done(); return change(id, v => { if (!ran) v.events = v.events.filter(e => e.id !== approvalId); return release(v); }); } };
      }
    } catch (e) {
      // Nothing ran, and nobody is held because something of the site failed.
      onError(e, "field"); await change(id, v => v.turn?.id === mark ? (delete v.turn, v) : null).catch(() => {});
      return { stop: say("The action was not run. This site could not check its rules. You can approve it again later.") };
    }
  }

  /**
   * A change of provider that this site took (proposal 0017, section 8): what was held and counted against the connection
   * `from` goes on against the one that takes its place. A copy, and never a move: the ledger before keeps all of it, so
   * nothing is shed there, and nothing here is taken away either. The same twice changes nothing. Its holds end when they
   * would have ended, and its calls count for a limit and never for a new hold: the provider of `to` did not send them.
   */
  async function carry(from, { iss, sub }) {
    const to = connectionId(iss, sub); if (from === to) return;
    for (let n = 0; n < 40; n++) {
      const a = await ledger(from), b = await ledger(to); if (a.version === undefined) return; // nothing was ever counted or held there
      const have = new Set(b.value.events.map(e => `${e.id}\n${e.t}`)), events = a.value.events.filter(e => !have.has(`${e.id}\n${e.t}`)).map(e => ({ ...e, c: 1 }));
      let cases = [...new Set([...b.value.cases, ...a.value.cases])];
      cases = await named(cases);
      const last = Math.max(a.value.last, b.value.last);
      if (!events.length && last === b.value.last && cases.length === b.value.cases.length && cases.every(c => b.value.cases.includes(c))) return;
      if (await save(to, b.version, { ...b.value, events: [...b.value.events, ...events].sort((x, y) => x.t - y.t), cases, last })) return;
    }
    throw new Error("the ledger of a connection is changing too often");
  }

  /** For a list of tools: the holds in force and the decisions of this connection, or undefined. */
  async function listed({ iss, sub }) {
    const who = { iss, sub }, cases = await casesOf((await ledger(connectionId(iss, sub))).value), holds = cases.filter(inForce).map(v => notice(v, who)), decisions = cases.filter(v => v.decision || v.rulings).sort((a, b) => b.claims.iat - a.claims.iat).flatMap(v => signedOf(v, who)).slice(0, 20); // a provider reads 20
    return holds.length || decisions.length ? { ...(holds.length ? { [HOLDS]: holds } : {}), ...(decisions.length ? { [DECISIONS]: decisions } : {}) } : undefined;
  }
  const decisionOf = (v, who) => signJwt(signingKey, DECISION, { iss: clientId, aud: who?.iss ?? v.claims.aud, sub: who?.sub ?? v.claims.sub, iat: seconds(v.decision.at), jti: who ? again(v.decision.jti, who) : v.decision.jti, case_id: v.claims.case_id, outcome: v.decision.outcome, reason: v.decision.reason, decided_by: "person", until: caseEnd(v.claims) });

  // --- your team ------------------------------------------------------------------------------------------
  /** Who of the team sends this form. A browser says which page a form came from; without a signed-in person nothing is decided. */
  async function person(req) {
    if (req?.method !== "POST" || req.headers?.origin !== pageOrigin || !["same-origin", undefined].includes(req.headers["sec-fetch-site"])) throw refuse("not_a_person", "A person of the team decides this, with a form on a page of this site.", { status: 403 });
    const id = await staff(req); if (typeof id !== "string" || !id) throw refuse("not_a_person", "Only a signed-in person of the team decides this.", { status: 403 });
    return id;
  }
  const bad = why => refuse("bad_case", why);
  const team = {
    /** A hold for what no count shows, decided by a person. 24 hours at most, until a second person confirms it. */
    async hold(req, { account, rule: ruleId, tools, hours = ALONE, from, to, records = [] } = {}) {
      const by = await person(req), rules = await current(), rule = rules?.doc.rules.find(r => r.id === ruleId);
      if (rule?.kind !== "conduct" || rule.then !== "hold") throw bad("Only a rule of the kind conduct, in force now, is applied by a person.");
      const chosen = tools ?? rule.tools; if (!Array.isArray(chosen) || !chosen.length || !chosen.every(t => rule.tools.includes(t))) throw bad("tools are some of those of the rule.");
      if (!(hours > 0 && hours <= longest(rule))) throw bad(`At most ${longest(rule)} hours. A second person can confirm a longer one.`);
      if (!Array.isArray(records) || records.length > 20 || !records.every(r => line(r, 200))) throw bad("records names at most 20 records of yours.");
      const [f, t] = [from, to ?? from].map(x => seconds(new Date(x).getTime()));
      for (let n = 0; n < 20; n++) {
        const conn = await connections.ofAccount(String(account)); if (!conn) throw refuse("not_connected", "No agent is connected.", { status: 409 });
        const l = await ledger(conn.id);
        if (!(f <= t && t <= seconds(now()) && f >= rules.since)) throw bad("from and to say when it happened: after the rule was published, and not later than now.");
        if (f <= l.value.last) throw bad("A new hold needs new facts, all of them after the last hold began.");
        // The notice goes to the provider, and from there to an arbiter. What you call a record stays here (section 5.1).
        const refs = records.map(record => [random(12), record]);
        const v = await make({ id: conn.id, ...l }, { iss: conn.value.iss, sub: conn.value.sub, account: conn.value.account }, rules, rule, { tools: chosen, facts: { kind: "conduct", from: f, to: t }, evidence: refs.map(([id]) => ({ kind: "own_record", id })), ...(refs.length ? { records: Object.fromEntries(refs) } : {}), by, hours });
        if (v) return view(v);
      }
      throw new Error("the ledger of a connection is changing too often");
    },
    /** A second person agrees with a longer hold. hours counts from its start. Once for each case, and while the agent is connected: else its provider could not know. */
    async confirm(req, caseId, { hours } = {}) {
      const by = await person(req);
      return view(await changeCase(caseId, async v => {
        const rules = all.find(x => x.s256 === v.claims.rule.s256), rule = rules?.doc.rules.find(r => r.id === v.claims.rule.id), most = rule && longest(rule, { person: true, confirmed: true });
        if (!v.by || v.claims.confirmed || !inForce(v) || !rule) throw bad("Only a hold in force that a person decided can be confirmed, once.");
        if (by === v.by) throw bad("Somebody else confirms it, not who decided it.");
        // The connection of the case, or the one that took its place by a change of provider: its ledger names the case then.
        const conn = v.erased ? null : await connections.ofAccount(v.account); if (!conn || (conn.id !== v.connection && !(await ledger(conn.id)).value.cases.includes(v.claims.case_id))) throw bad("The agent is not connected any more, so its provider would not learn of a longer hold. This one ends as it was.");
        if (!(hours > 0 && hours <= most)) throw bad(`At most ${most} hours from its start.`);
        const claims = { ...v.claims, jti: random(16), confirmed: true, until: v.claims.iat + Math.floor(hours * 3600) }, jws = await delegated(rules.doc, claims), { jws: _, ...rest } = v;
        return { ...rest, claims, confirmedBy: by, ...(jws ? { jws } : {}) };
      }));
    },
    /** Ends a hold now. Your program may do it: it takes nothing from anybody. */
    lift: async caseId => view(await changeCase(caseId, v => ({ ...v, lifted: v.lifted ?? now() }))),
    /** Appeals without an answer, the oldest first. An appeal is text of a stranger: show it as text. After 72 hours the hold ends. */
    appeals: async (limit = 100) => (await store.due("hold", now(), limit)).map(r => view(r.value)),
    /** A person answers an appeal, in one line. Not the one who decided the hold, unless there is nobody else and they say so. */
    async answer(req, caseId, { outcome, reason, nobodyElse = false } = {}) {
      const by = await person(req);
      if (!["upheld", "lifted"].includes(outcome) || !line(reason, 200)) throw bad("outcome is upheld or lifted, and reason is one line of at most 200 characters.");
      return view(await changeCase(caseId, v => {
        if (!v.appeal || v.decision) throw bad("There is no appeal without an answer in this case.");
        // Whoever confirmed a longer hold decided it too. And where two people are known, nobody can say that there is only one.
        const own = by === v.by || by === v.confirmedBy;
        if (own && v.confirmedBy) throw bad("Somebody else answers, not one of the two who decided the hold. Without a third person, let the hold end or lift it.");
        if (own && nobodyElse !== true) throw bad("Somebody else answers, not who decided the hold. If there is nobody else, say so.");
        return { ...v, decision: { outcome, reason, at: now(), by, jti: random(16), ...(own ? { alone: true } : {}) } };
      }));
    },
    /**
     * What this site gives the arbiter of its rules about one case (section 8.1), signed: the notice, the decisions and the
     * signed calls, which hold hashes and no contents. For a person of the team to take there, and only if somebody objected or
     * that arbiter asked for it (section 8.3).
     */
    async file(req, caseId) {
      await person(req); const v = (await caseOf(caseId))?.value; if (!v) throw refuse("no_such_case", "There is no such case.", { status: 404 });
      const arbiter = arbiterOf(v); if (!arbiter) throw bad("The rules of this case name no arbiter.");
      if (!v.appeal && !v.asked) throw bad("Nobody objected in this case, so there is nothing to ask an arbiter.");
      const have = new Map((await piecesOf(v)).map(p => [p.id, p.jws]));
      const jws = signJwt(signingKey, CASE_FILE, fitFile({ iss: clientId, aud: arbiter.id, iat: seconds(now()), exp: caseEnd(v.claims), jti: random(16), case_id: v.claims.case_id, notice: notice(v), ...(v.appeal ? { appealed_at: seconds(v.appeal.at) } : {}), decisions: signedOf(v), pieces: v.claims.evidence.map(e => ({ ...e, ...(have.has(e.id) ? { jws: have.get(e.id) } : {}) })) }));
      // Read here as the arbiter will read it: one that it would refuse is not given to anybody.
      try { return checkFile(jws, { id: arbiter.id, rules: rulesOf(v).text, field: { keys: [publicPart(signingKey)] }, now: now() }); } catch (e) { onError(e, "field"); throw bad("An arbiter could not read a file of this case: its time is over, or something in it does not fit."); }
    },
    /** The cases of the agent that this account has connected, whose hold is on, or ended in the last 30 days. */
    of: async account => { const c = await connections.ofAccount(account); return c ? (await casesOf((await ledger(c.id)).value)).map(view) : []; },
  };

  /** The keys of the arbiter of a case. One that you took out of your newest file since signs nothing here any more. */
  function arbiterKeys(a) { const last = all.at(-1).doc.arbiter, out = k => last?.id === a.id && !last.jwks.keys.some(x => thumbprint(x) === thumbprint(k)); return signingKeys(a.jwks.keys).filter(k => !out(k)); }

  // --- the arbiter (section 7.2) ----------------------------------------------------------------------------
  /**
   * A decision of the arbiter that the rules of this case name, as it signed it. True if it counts, also when it was here
   * already. One that lifts ends the hold at once. One that upholds changes nothing: nobody makes a hold longer. Opposed ones
   * are both kept and both shown. Whoever brings it learns nothing about why another one does not count.
   */
  async function ruled(jws) {
    // First what takes no reading of your database: is it a decision that an arbiter of your rules signed?
    const c = decisionClaims(jws), named = all.map(x => x.doc.arbiter).filter(a => a && a.id === c?.iss);
    if (!c || !isCase(c.case_id) || !named.some(a => verifiedBy(jws, signingKeys(a.jwks.keys)))) return false;
    const v = (await caseOf(c.case_id))?.value, a = v && arbiterOf(v), d = a && readDecision(jws, { clientId, issuer: v.claims.aud, notice: v.claims, keys: [], arbiter: a, now: now() }); if (d?.by !== "arbiter") return false;
    if (!verifiedBy(jws, arbiterKeys(a))) return false;
    if ((v.rulings ?? []).some(r => r.outcome === c.outcome)) return true; // here already, or signed again
    let news; const next = await changeCase(c.case_id, x => { news = !(x.rulings ?? []).some(r => r.outcome === c.outcome); return news ? { ...x, rulings: [...(x.rulings ?? []), { outcome: c.outcome, reason: c.reason, at: c.iat * 1000, jws }] } : x; });
    if (news) tell(onDecision, view(next)); return true;
  }

  /**
   * The arbiter of the rules of a case asks for the file of this site (section 8.3). True if it may, and the site still has the
   * case. Your team is told, and gives it with file(): nothing is sent by itself. Asked again, nothing changes.
   */
  async function asked(jws) {
    const c = requestClaims(jws, { clientId, now: now() }); if (!c || !isCase(c.case_id) || !all.some(x => x.doc.arbiter?.id === c.iss && verifiedBy(jws, signingKeys(x.doc.arbiter.jwks.keys)))) return false;
    const has = v => !!v && !v.erased && now() < objectUntil(v), v = (await caseOf(c.case_id))?.value, a = v && arbiterOf(v); if (!has(v) || a?.id !== c.iss || !verifiedBy(jws, arbiterKeys(a))) return false;
    if (v.asked) return true;
    let news = false; const next = await changeCase(c.case_id, x => { news = !x.asked && has(x); return news ? { ...x, asked: now() } : x; });
    if (news) tell(onFileRequest, view(next)); return has(next);
  }

  // --- the page of appeals: no agent, no connection and no account (section 7) -----------------------------
  /** What anybody with the number of a case may know. One answer for a case that ended and for one that never was. */
  async function known(caseId) { const v = (await caseOf(caseId))?.value; return v && inForce(v) ? { state: state(v), until: v.claims.until * 1000 } : null; }
  /** Can somebody object to it? Also when it ended by itself: what the site keeps about it can still be put right. Not if the site lifted it. */
  const open_ = v => state(v) !== "lifted" && now() < objectUntil(v);
  /**
   * Takes the appeal. { code } opens the answer later. again: somebody objected before. Then this one is kept beside the
   * first, with a code of its own: the number of a case may be in other hands, and whoever has it first must not be able to
   * silence the person. The time to answer goes on from the first. over: the hold had ended. Null: a case that is not open.
   */
  async function appeal(caseId, text, contact) {
    const seen = (await caseOf(caseId))?.value; if (!seen || !open_(seen)) return null;
    const code = random(12); let taken, again;
    const v = await changeCase(caseId, x => {
      const mine = { at: now(), text, ...(contact ? { contact } : {}), code: sha256(code) }; again = !!x.appeal; taken = open_(x) && (!again || (x.more ?? []).length < OBJECTIONS - 1);
      return !taken ? x : again ? { ...x, more: [...(x.more ?? []), mine] } : { ...x, appeal: mine };
    }).catch(e => { if (e.code === "no_such_case") return null; throw e; });
    if (!taken || !v) return again ? { again: true } : null;
    tell(onAppeal, view(v)); const over = !inForce(v); return { code, ...(again ? { again: true } : {}), ...(over ? { over: true } : {}), ...(v.decision ? { answered: true } : {}), answerBy: over ? deadline(v) : Math.min(deadline(v), v.claims.until * 1000) };
  }
  /** With the code of whoever objected: the state, and the signed decision if there is one. */
  async function answered(caseId, code) {
    const v = (await caseOf(caseId))?.value; if (!v?.appeal || ![v.appeal, ...(v.more ?? [])].some(a => a.code === sha256(String(code)))) return null;
    return { state: state(v), until: v.claims.until * 1000, ...(v.decision ? { outcome: v.decision.outcome, reason: v.decision.reason, jws: decisionOf(v), arbiter: v.decision.outcome === "upheld" && !v.rulings ? arbiterOf(v) : undefined } : {}), rulings: v.rulings ?? [], opposed: opposed(v) };
  }

  const texts = new Map([[RULES_PATH, all.at(-1).text], ...all.map(v => [versionPath(v.doc.rules_version), v.text])]);
  return { enter, exitTools, listed, carry, publish, team, erase, known, appeal, answered, ruled, asked, texts, exitUrl: all.at(-1).doc.exit_url };
}
