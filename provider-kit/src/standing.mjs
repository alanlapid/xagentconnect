// Standing permissions (proposal 0002, replies only): off unless createProvider gets `standing`.
// Numbers in brackets are sections of the proposal.
//
// One record for each connection, kind "standing", is where everything that must be decided in one atomic step lives:
// the permission, the run, the quotas, the standing replies, and the tasks the owner has answered or refused. Each
// change is a compare and swap of that record, so a reply, a revocation, the last unit of quota and the owner's own
// tap can never cross (7, step 7). Actions are never covered: nothing here is used by actions.mjs.
import { createHmac } from "node:crypto";
import { random, sha256, thumbprint } from "./jose.mjs";
import { publicKey, startOf, verifyAssertion } from "./passkey.mjs";
import { refuse } from "./sites.mjs";
import { createQueue } from "./queue.mjs";
import { answerProblem, challengeOf, classification, codeSignals, statementProblem, DETAIL, FLAGS, FRESH, MAX, PATTERNS_VERSION, TYPE } from "./standing-rules.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR, RISKS_A_RUN = 3;

export function createStanding(x, config) {
  const { store, now, issuer, sites, connections, auth, inboxUrl, rpId, origin, replyDays, keepDays, onError, deliveryKey } = x;
  const { topics, classify, external, refuseAnswer, patterns = [], words = [], classifyTimeout = 10_000, externalTimeout = 2000 } = config;
  const version = PATTERNS_VERSION + (patterns.length ? `+${sha256(JSON.stringify(patterns.map(String))).slice(0, 8)}` : "");
  const time = () => now(), live = run => !!run && run.endedAt === undefined && time() < run.endsAt;

  // --- the record of one connection ------------------------------------------------------------------
  const read = async id => (await store.get("standing", id))?.value;
  /** Compare and swap. fn gets the record and answers the new one, or undefined to leave it. */
  async function change(id, fn) {
    for (let n = 0; n < 50; n++) {
      const held = await store.get("standing", id), next = await fn(held?.value);
      if (!next) return null;
      next.tasks = Object.fromEntries(Object.entries(next.tasks ?? {}).filter(([, e]) => e.until + keepDays * DAY > time()));
      const options = { group: next.ownerId, expiresAt: time() + (replyDays + keepDays + 7) * DAY };
      if (held ? await store.replace("standing", id, held.version, next, options) : await store.create("standing", id, next, options)) return next;
    }
    throw new Error("the standing permission is changing too often");
  }

  /** The end of the current permission (8.2). A standing reply that no answer has returned yet is withdrawn. */
  function terminated(v) {
    const p = v.permission;
    if (!p) return v;
    const revoked = time() < p.exp * 1000;
    const tasks = Object.fromEntries(Object.entries(v.tasks ?? {}).map(([id, e]) => [id, revoked && e.reply?.s256 === p.s256 && !e.reply.returned ? { ...e, reply: { ...e.reply, withdrawn: true } } : e]));
    return { ...v, permission: undefined, run: v.run && { ...v.run, endedAt: v.run.endedAt ?? time(), why: v.run.why ?? "permission ended" }, ...(revoked ? { ended: { ...v.ended, [p.s256]: true } } : {}), tasks };
  }

  /** An agent can pass to another owner. Nothing that the one before signed or received stays in the record. */
  const ownedBy = (v, ownerId) => !v || v.ownerId === ownerId ? v : { ownerId, connectionId: v.connectionId, site: v.site };

  // --- what a permission depends on ------------------------------------------------------------------
  async function accepting(c) {
    const s = await sites.site(c.clientId, { by: c.ownerId });
    return s.metadata.agent_standing_replies === "accepted" ? s : null;
  }
  /** Step 1: the signature over the stored bytes, with a passkey that is still the owner's, and the grant it names. */
  async function permissionProblem(p, c) {
    const bad = statementProblem(p.statement, topics);
    if (bad) return bad;
    const credential = (await auth.passkeys(c.ownerId)).find(k => k.id === p.credential.id);
    if (!credential || !publicKey(credential.publicKey).equals(publicKey(p.credential.publicKey))) return "the passkey that signed it is not registered";
    try { verifyAssertion(p.assertion, { challenge: challengeOf(p.statement), origin, rpId, credentials: [{ ...credential, publicKey: p.credential.publicKey }], now: time() }); }
    catch { return "the signature does not verify"; }
    const s = JSON.parse(p.statement);
    if (sha256(p.statement) !== p.s256 || s.exp !== p.exp) return "the record does not match the statement";
    if (s.iss !== issuer || s.aud !== c.clientId || s.sub !== c.sub || s.connection !== c.grantId || s.authorization_details[0].locations[0] !== inboxUrl(c.handle)) return "it is for another connection";
    if (time() < s.iat * 1000 || time() >= s.exp * 1000) return "it is not in its time";
    if (s.authorization_details[0].answers.some(a => a.topic_label !== topics[a.topic])) return "the definition of a topic has changed";
    return null;
  }

  /** A change of client_name, redirect_uris or signing keys, as far as this provider has seen it (6 and 7). */
  async function look(connectionId, c, site) {
    const keys = await sites.keys(site);
    const fingerprint = sha256(JSON.stringify([site.metadata.client_name ?? null, [...site.metadata.redirect_uris].sort(), keys.map(thumbprint).sort()]));
    let changed = false;
    const v = await change(connectionId, v => {
      if (v?.site?.fingerprint === fingerprint && v.ownerId === c.ownerId) return undefined;
      changed = !!v?.site && v.site.fingerprint !== fingerprint;
      if (v?.site && !changed) return ownedBy(v, c.ownerId);
      const next = { ownerId: c.ownerId, connectionId, ...ownedBy(v, c.ownerId), site: { fingerprint, ...(changed ? { changedAt: time() } : {}) } };
      if (changed && live(next.run)) next.run = { ...next.run, endedAt: time(), why: "the site changed" };
      return next;
    }) ?? await read(connectionId);
    return v.site.changedAt !== undefined && time() - v.site.changedAt < DAY;
  }

  // --- creating, running and ending, by the owner ------------------------------------------------------
  async function mine(ownerId, connectionId) {
    const c = (await connections.get(connectionId))?.value;
    if (!c || c.ownerId !== ownerId || !connections.live(c) || !await connections.usable(connectionId, c.grantId)) throw refuse(404, "There is no such connection.");
    return c;
  }

  /** The statement for the screen of 5.3, built by the server and kept as pending for this owner and session. */
  async function prepare(owner, connectionId, { answers, seconds, runSeconds, quota }) {
    const c = await mine(owner.id, connectionId);
    if (!x.versions.includes(c.version)) throw refuse(400, "This connection was made under a version without standing permissions. Connect the site again.");
    if (!await accepting(c)) throw refuse(400, "This site does not take standing replies.");
    const made = [];
    for (const [i, a] of answers.entries()) {
      if (!Object.hasOwn(topics, a.topic)) throw refuse(400, "Choose a topic for each answer.");
      const problem = answerProblem(a.text, words) ?? (refuseAnswer && await refuseAnswer(a.text) !== false ? "this provider does not allow it" : null);
      if (problem) throw refuse(400, `Answer ${i + 1} cannot be a standing answer: ${problem}. Nothing was signed.`);
      made.push({ id: `ans_${i + 1}`, topic: a.topic, topic_label: topics[a.topic], text: a.text });
    }
    const iat = Math.floor(time() / 1000), exp = iat + seconds, host = new URL(c.clientId).host;
    // The answers are not repeated in the summary: with them the statement could pass 32 KB.
    const summary = `Until ${new Date(exp * 1000).toISOString()}, during runs of at most ${runSeconds} seconds that you start, your agent may send ${host} the answers ${made.map(a => `${a.id} (${a.topic})`).join(", ")} without asking again: at most ${quota.per_hour} in any hour, ${quota.per_run} in a run and ${quota.total} in all.`;
    const statement = JSON.stringify({ type: TYPE, iss: issuer, aud: c.clientId, sub: c.sub, connection: c.grantId,
      authorization_details: [{ type: DETAIL, actions: ["reply"], locations: [inboxUrl(c.handle)], answers: made }],
      run_max_seconds: runSeconds, quota: { per_hour: quota.per_hour, per_run: quota.per_run, total: quota.total }, summary, iat, exp, nonce: random(16) });
    const problem = statementProblem(statement, topics);
    if (problem) throw refuse(400, `That permission is not possible: ${problem}.`);
    const credentials = (await auth.passkeys(owner.id)).filter(k => startOf(k.usableFrom) <= time());
    if (!credentials.length) throw refuse(403, "Your account has no passkey that can sign this yet.");
    const s256 = sha256(statement);
    await change(connectionId, v => ({ ownerId: owner.id, connectionId, ...ownedBy(v, owner.id), pending: { s256, statement, session: sha256(owner.session) } }));
    return { connection: c, statement, s256, options: { challenge: challengeOf(statement), rpId, userVerification: "required", timeout: FRESH * 1000,
      allowCredentials: credentials.map(k => ({ type: "public-key", id: k.id, ...(k.transports ? { transports: k.transports } : {}) })) } };
  }

  /** The owner's signature. The pending statement is used up in the same write that stores the permission. */
  async function sign(owner, connectionId, s256, assertion) {
    const c = await mine(owner.id, connectionId), v = await read(connectionId), pending = v?.pending;
    const stale = () => refuse(403, "That confirmation is too old, or it was for something else. Nothing was done.");
    if (!pending || pending.s256 !== s256 || pending.session !== sha256(owner.session)) throw stale();
    const s = JSON.parse(pending.statement);
    if (time() - s.iat * 1000 > FRESH * 1000) throw stale();
    const credentials = await auth.passkeys(owner.id);
    try { verifyAssertion(assertion, { challenge: challengeOf(pending.statement), origin, rpId, credentials, now: time() }); }
    catch (e) { throw refuse(403, `Nothing was done: ${e.message}.`); }
    const credential = credentials.find(k => k.id === JSON.parse(assertion).id), site = await accepting(c);
    if (!site) throw refuse(400, "This site does not take standing replies.");
    await look(connectionId, c, site);
    const permission = { s256, statement: pending.statement, assertion, credential: { id: credential.id, publicKey: publicKey(credential.publicKey).export({ format: "jwk" }) }, exp: s.exp, sent: [], total: 0 };
    const stored = await change(connectionId, v => v?.pending?.s256 !== s256 ? undefined :
      { ...terminated(v), pending: undefined, run: undefined, permission, token: random(16), signed: { ...v.signed, [s256]: { exp: s.exp, statement: pending.statement, assertion, credential: permission.credential } } });
    if (!stored) throw stale();
  }

  /** One tap, in the owner's session. token: each page's button works once. */
  async function startRun(ownerId, connectionId, token) {
    const c = await mine(ownerId, connectionId), site = await accepting(c);
    if (!site) throw refuse(400, "This site does not take standing replies.");
    await look(connectionId, c, site);
    const p = (await read(connectionId))?.permission, problem = p ? await permissionProblem(p, c) : "there is none";
    if (problem) throw refuse(400, `No run can start: ${problem}.`);
    const started = await change(connectionId, v => {
      if (v?.permission?.s256 !== p.s256 || v.token !== token || live(v.run)) return undefined;
      const max = JSON.parse(p.statement).run_max_seconds * 1000;
      return { ...v, token: random(16), run: { id: `r_${random(9)}`, startedAt: time(), endsAt: Math.min(time() + max, p.exp * 1000), count: 0, risks: 0 } };
    });
    if (!started) throw refuse(403, "That page was too old, or a run is on already. Nothing was done.");
  }

  const endRun = async (ownerId, connectionId) => !!await change(connectionId, v => v?.ownerId === ownerId && live(v.run) ? { ...v, run: { ...v.run, endedAt: time(), why: "you ended it" } } : undefined);
  const revoke = async (ownerId, connectionId) => !!await change(connectionId, v => v?.ownerId === ownerId && (v.permission || v.pending) ? { ...terminated(v), pending: undefined } : undefined);

  // --- the decision (7) --------------------------------------------------------------------------------
  const within = (ms, work) => { let timer; return Promise.race([Promise.resolve().then(work), new Promise((_, no) => { timer = setTimeout(() => no(new Error("no answer in time")), ms); })]).finally(() => clearTimeout(timer)); };

  /** Steps 1 to 3, the same before the checks and at the commit. Answers the step that holds, or null. */
  async function holding(v, c, taskId, p) {
    if (!p || v?.permission?.s256 !== p.s256 || !c || v.ownerId !== c.ownerId || !connections.live(c) || !await connections.usable(v.connectionId, c.grantId) || await permissionProblem(v.permission, c)) return { step: 1 };
    const held = await store.get("task", taskId), t = held?.value;
    if (!t || !live(v.run) || t.at < v.run.startedAt || t.at >= v.run.endsAt) return { step: 2 };
    if (t.replies.length || t.refusals || v.tasks?.[taskId] || t.until < p.exp * 1000) return { step: 3 };
    return { step: null, t };
  }

  async function decide({ ownerId, task: taskId, connection: connectionId, signals: found }) {
    let v = await read(connectionId);
    if (v && v.ownerId !== ownerId) return; // the record is of an owner before: the message stays for this one
    // A retry after the commit: only the record is left to write.
    const done = v?.tasks?.[taskId]?.reply;
    if (done) return finish(connectionId, taskId, v.ownerId, done.record, false);
    const p = v?.permission;
    if (!v || !p) return;
    const record = { task: taskId, connection: connectionId, s256: p.s256, run: v.run?.id ?? null, patterns: version, signals: found, flags: null, topic: null, external: null, quota: null };
    let step = 1, c;
    const hold = (at, risk = false, why) => finish(connectionId, taskId, v.ownerId, { ...record, result: "held", step: at, ...(why ? { why } : {}) }, risk);
    try {
      c = (await connections.get(connectionId))?.value;
      let site = null;
      if (c && connections.live(c)) site = await accepting(c);
      if (!site) return await hold(1);
      let before = await holding(v, c, taskId, p);
      if (before.step) return await hold(before.step);

      step = 4;
      if (await look(connectionId, c, site)) record.signals = [...found, "site_changed"];
      if (record.signals.length) return await hold(4, true);

      step = 5;
      const answers = JSON.parse(p.statement).authorization_details[0].answers;
      // The isolated call gets the message and the definitions of the topics: not the answers, not the permission.
      const said = classification(await within(classifyTimeout, () => classify({ untrustedText: before.t.text, topics: Object.entries(topics).map(([topic, label]) => ({ topic, label })) })), topics);
      if (!said) return await hold(5, true, "the classifier broke its schema");
      record.topic = said.topic; record.flags = Object.fromEntries(FLAGS.map(f => [f, said[f]]));
      if (FLAGS.some(f => said[f])) return await hold(5, true);
      const answer = answers.find(a => a.topic === said.topic);
      if (!answer) return await hold(5);

      step = 6;
      const ask = external && await external(v.ownerId);
      if (ask) {
        const reply = await within(externalTimeout, () => ask({ subject: { type: "agent", id: c.handle }, action: { name: "reply" }, resource: { type: "site", id: c.clientId },
          context: { permission: p.s256, run: v.run?.id, topic: said.topic, answer: answer.id } }));
        record.external = reply?.decision === true ? true : reply?.decision === false ? false : "malformed";
        if (record.external !== true) return await hold(6);
      }

      step = 7;
      // Steps 1 to 3 again, one unit of every quota and the reply, in one write.
      let stopped = 7;
      const sent = await change(connectionId, async v => {
        const again = await holding(v, (await connections.get(connectionId))?.value, taskId, p);
        if (again.step || v.run.id !== record.run) { stopped = again.step ?? 2; return undefined; }
        const current = v.permission, quota = JSON.parse(current.statement).quota, hour = current.sent.filter(at => at > time() - HOUR);
        record.quota = { hour: hour.length, run: v.run.count, total: current.total };
        if (hour.length >= quota.per_hour || v.run.count >= quota.per_run || current.total >= quota.total) { stopped = 7; return undefined; }
        const reply = { id: `reply-${random(9)}`, s256: p.s256, answer: answer.id, at: time(), reference: `apr_${random(16)}`, record: { ...record, result: "sent", step: 7, answer: answer.id } };
        return { ...v, permission: { ...current, sent: [...hour, time()], total: current.total + 1 }, run: { ...v.run, count: v.run.count + 1 }, tasks: { ...v.tasks, [taskId]: { until: again.t.until, reply } } };
      });
      if (!sent) return await hold(stopped);
      await finish(connectionId, taskId, v.ownerId, sent.tasks[taskId].reply.record, false);
    } catch (e) {
      onError(e, "standing");
      await hold(step, step === 4 || step === 5, "a check failed");
    }
  }

  /** The record of 7: closed values only. Three risk signals end the run (6). */
  async function finish(connectionId, taskId, ownerId, record, risk) {
    // What the record of the connection says happened wins. If it cannot be read, this throws and the queue tries again.
    const sent = (await read(connectionId))?.tasks?.[taskId]?.reply;
    if (sent) [record, risk] = [sent.record, false];
    if (risk) await change(connectionId, v => {
      if (!live(v?.run) || v.run.id !== record.run) return undefined;
      const risks = v.run.risks + 1;
      return { ...v, run: { ...v.run, risks, ...(risks >= RISKS_A_RUN ? { endedAt: time(), why: "three messages with a risk signal" } : {}) } };
    });
    const options = { group: ownerId, expiresAt: time() + (replyDays + keepDays) * DAY };
    if (await store.create("standing-record", taskId, { ...record, at: time() }, options) || record.result !== "sent") return;
    // Another worker had noted a hold before this one committed.
    const held = await store.get("standing-record", taskId);
    if (held && held.value.result !== "sent") await store.replace("standing-record", taskId, held.version, { ...record, at: time() }, options);
  }

  const queue = createQueue({ store, kind: "standing-job", now, onError, group: v => v.ownerId, step: decide });
  const running = new Set();
  /** A new message. Its signals are found on the text as it arrived, before the store may replace a character. */
  async function received(taskId, t, message, otherParts) {
    try {
      const held = await read(t.connection);
      if (!held?.permission || held.ownerId !== t.ownerId) return;
      await queue.add(taskId, { ownerId: t.ownerId, task: taskId, connection: t.connection, signals: codeSignals(message, { otherParts, extra: patterns }) });
      const work = queue.run(taskId).catch(e => onError(e, "standing")).finally(() => running.delete(work));
      running.add(work);
    } catch (e) { onError(e, "standing"); } // the message stays for the owner
  }
  const tick = async () => { await Promise.all(running); return queue.tick(); };

  /** Before the owner's own reply or refusal is stored: from then on no standing reply can be committed for the task. */
  const ownerSettles = (taskId, t) => change(t.connection, v => v && v.ownerId === t.ownerId && !v.tasks?.[taskId] ? { ...v, tasks: { ...v.tasks, [taskId]: { until: t.until, owner: true } } } : undefined);

  const statusOf = (v, s256) => v.ended?.[s256] ? "revoked" : time() >= v.signed[s256].exp * 1000 ? "expired" : "active";

  /** This provider's own mark on a text that it has handed to the site. Who can only write to the database cannot make it. */
  const deliveryMark = (taskId, r, t, text) => createHmac("sha256", deliveryKey).update(JSON.stringify([taskId, r.s256, r.answer, t.clientId, text])).digest("base64url");

  /**
   * The text of a standing reply, read from the signed statement and nowhere else. Before the site has it: the signature
   * must verify with a passkey that is still registered to the owner. Once the site has it: it stays visible, also
   * without that passkey, if it is the very text that was delivered. Anything that does not hold answers null.
   */
  async function signedText(v, taskId, r, t) {
    const kept = v.signed?.[r.s256];
    try {
      if (sha256(kept.statement) !== r.s256) throw new Error("the statement was altered");
      const s = JSON.parse(kept.statement), answer = s.authorization_details[0].answers.find(a => a.id === r.answer);
      if (s.iss !== issuer || s.aud !== t.clientId || !answer) throw new Error("it was signed for something else");
      if (r.returned) {
        if (r.mark !== deliveryMark(taskId, r, t, answer.text)) throw new Error("it is not the text that was delivered");
        return answer.text;
      }
      const registered = (await auth.passkeys(t.ownerId)).find(k => k.id === kept.credential.id);
      if (!registered) return null;
      verifyAssertion(kept.assertion, { challenge: challengeOf(kept.statement), origin, rpId, credentials: [{ id: registered.id, publicKey: registered.publicKey }], now: time() });
      return answer.text;
    } catch (e) { onError(e, "standing"); return null; }
  }

  /** Adds the standing reply and the state of its permission to what the site sees (8). */
  async function view(taskId, t, seen) {
    let v = await read(t.connection), e = v?.tasks?.[taskId];
    if (!e?.reply || e.reply.withdrawn) return seen;
    // Ends that nobody announced: a new grant, or the passkey that signed is gone (8.2).
    const p = v.permission;
    if (p && p.s256 === e.reply.s256 && time() < p.exp * 1000) {
      const c = (await connections.get(t.connection))?.value;
      if (JSON.parse(p.statement).connection !== c?.grantId || !(await auth.passkeys(t.ownerId)).some(k => k.id === p.credential.id))
        v = await change(t.connection, v => v.permission?.s256 === p.s256 ? terminated(v) : undefined) ?? await read(t.connection);
    }
    const before = v.tasks[taskId]?.reply;
    if (!before || before.withdrawn) return seen;
    const text = await signedText(v, taskId, before, t);
    // Marked as returned in the same record that a revocation writes: it is withdrawn, or it was returned first.
    if (text !== null) v = await change(t.connection, v => { const e = v.tasks[taskId]; return e?.reply && !e.reply.withdrawn && !e.reply.returned ? { ...v, tasks: { ...v.tasks, [taskId]: { ...e, reply: { ...e.reply, returned: true, mark: deliveryMark(taskId, e.reply, t, text) } } } } : undefined; }) ?? await read(t.connection);
    const r = v.tasks[taskId]?.reply;
    if (!r || r.withdrawn) return seen;
    const status = statusOf(v, r.s256), artifact = { artifactId: r.id, parts: [{ text }], metadata: { agent_approval: { approver: "agent", approved_at: Math.floor(r.at / 1000), reference: r.reference } } };
    return { ...seen, metadata: { ...seen.metadata, agent_standing_permission: { s256: r.s256, status: status === "active" ? "active" : "terminated", ...(status === "active" ? {} : { termination_reason: status }), expires_at: new Date(v.signed[r.s256].exp * 1000).toISOString() } },
      ...(text === null ? {} : { artifacts: [artifact, ...(seen.artifacts ?? [])] }) };
  }

  /** For the owner's pages: the standing reply of a task, sent or withdrawn. */
  async function replyOf(taskId, t) {
    const v = await read(t.connection), r = v?.tasks?.[taskId]?.reply;
    const text = r && !r.withdrawn ? await signedText(v, taskId, r, t) : null;
    return text === null ? null : { text, at: r.at, standing: true };
  }

  const records = async (ownerId, connectionId) => (await store.list("standing-record", ownerId, 200)).map(r => r.value).filter(r => r.connection === connectionId);

  return { read, mine, accepting, prepare, sign, startRun, endRun, revoke, received, ownerSettles, view, replyOf, records, tick, live, status: statusOf };
}

/** What is wrong with the option `standing` of createProvider. */
export function standingProblems(o, versions) {
  const list = [], need = (ok, what) => { if (!ok) list.push(`standing.${what}`); };
  need(typeof o.version === "string" && o.version && !versions.includes(o.version), "version: the identifier of a version of the specification that includes proposal 0002. None is published yet: agree one with the sites");
  const topics = Object.entries(o.topics && typeof o.topics === "object" ? o.topics : {});
  need(topics.length && topics.every(([k, v]) => k !== "none" && k !== "other" && typeof v === "string" && v && [...v].length <= MAX.label), "topics: { topic: definition in plain words, 200 characters at most }, without none or other");
  need(typeof o.classify === "function", "classify: an isolated model call without tools, private data or memory, with a closed answer");
  for (const k of ["external", "refuseAnswer"]) need(o[k] === undefined || typeof o[k] === "function", `${k}: a function`);
  need(o.words === undefined || (Array.isArray(o.words) && o.words.every(w => typeof w === "string")), "words: a list of words that answers may also use, such as the name of the business");
  need(o.patterns === undefined || (Array.isArray(o.patterns) && o.patterns.every(p => p instanceof RegExp)), "patterns: a list of regular expressions");
  return list;
}
