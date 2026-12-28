// The agent's inbox: the two A2A operations of the specification, and replies that only the owner sends (section 7).
import { random, sha256 } from "./jose.mjs";
import { refuse } from "./sites.mjs";
import { storable } from "./store.mjs";
import { depth } from "./schema.mjs";
import { readMove, STATE } from "./moves.mjs";
import { allows } from "./versions.mjs";
import { contentOf, proofOf, readProof, signerOf } from "./message-proof.mjs";
import { publicPart } from "./keys.mjs";

const DAY = 24 * 3600_000, MAX_BODY = 256 * 1024, MAX_TEXT = 20_000;
/** A body of this many bytes is never refused for its size or the number of its parts: 7.1 asks every provider to accept 64 KB. */
const ALWAYS = 64 * 1024;
const OTHER_A2A = ["SendStreamingMessage", "SubscribeToTask", "ListTasks", "CancelTask", "GetExtendedAgentCard"];
const PUSH = /^(Create|Get|List|Delete)TaskPushNotificationConfigs?$/;

/** 1e20 is four characters, and JSON.stringify writes 21. The shorter form keeps what is stored near the size of what came. */
const numeral = n => { const plain = JSON.stringify(n), short = Number.isFinite(n) ? n.toExponential() : plain; return short.length < plain.length ? short : plain; };
/** The data of a message on one line. Its depth was checked before. */
const compact = v => typeof v === "number" ? numeral(v) : Array.isArray(v) ? `[${v.map(compact).join(",")}]`
  : v !== null && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${compact(x)}`).join(",")}}` : JSON.stringify(v);

export function createInbox({ path, store, now, connections, pages, respond, limit, limits, replyDays, keepDays, resourceMetadata, verify, emit, draft, csrf, standing, siteMoves, siteAsked, lentOf, bell, sites, issuer, experimental }) {
  const taskOptions = t => ({ group: t.ownerId, expiresAt: t.until + keepDays * DAY });
  const open = t => t.until > now();

  async function rpc(request, handle) {
    const authorization = request.headers.get("authorization"), token = /^Bearer +([A-Za-z0-9_-]{20,200})$/i.exec(authorization ?? "")?.[1];
    const held = token && (await store.get("access", sha256(token)))?.value;
    const c = held && await connections.usable(held.connection, held.grantId);
    // The same answer whether or not the handle exists (4.4).
    if (!c) return respond.empty(401, { "www-authenticate": `Bearer resource_metadata="${resourceMetadata(handle)}"${authorization ? ', error="invalid_token"' : ""}` });
    if (c.handle !== handle) return respond.empty(403);
    const text = await respond.body(request, MAX_BODY); let m;
    const answer = v => respond.json({ jsonrpc: "2.0", id: m?.id ?? null, ...v }), error = (code, message) => answer({ error: { code, message } });
    try { m = JSON.parse(text); } catch { return error(-32700, "Parse error"); }
    if (m === null || typeof m !== "object" || Array.isArray(m) || m.jsonrpc !== "2.0" || typeof m.method !== "string") { m = undefined; return error(-32600, "Invalid Request"); }
    if (request.headers.get("a2a-version") !== "1.0") return error(-32009, "A2A-Version 1.0 is required");
    const p = m.params ?? {};
    if (p.tenant !== undefined) return respond.empty(403); // no tenant is advertised: any would name somebody else
    if (m.method === "SendMessage") return send(p, c, held, answer, error, text);
    if (m.method === "GetTask") {
      if (typeof p.id !== "string") return error(-32602, "id is required");
      if (!await limit(`poll:${held.connection}`, limits.polls)) return respond.empty(429, { "retry-after": "60" });
      const t = (await store.get("task", p.id))?.value;
      return t && t.thread === c.thread ? answer({ result: await seen(p.id, t, c) }) : error(-32001, "Task not found");
    }
    if (PUSH.test(m.method)) return error(-32003, "Push notifications are not supported");
    if (OTHER_A2A.includes(m.method)) return error(-32004, "This operation is not supported");
    return error(-32601, "Method not found");
  }

  async function send(p, c, { connection: connectionId, grantId }, answer, error, body) {
    const msg = p.message, parts = Array.isArray(msg?.parts) ? msg.parts : [], fits = Buffer.byteLength(body) <= ALWAYS;
    const fine = x => x && typeof x === "object" && x.raw === undefined && x.url === undefined && (typeof x.text === "string") !== (x.data !== undefined);
    if (typeof msg?.messageId !== "string" || !msg.messageId || msg.messageId.length > 200 || msg.taskId !== undefined || !parts.length || (parts.length > 50 && !fits) || !parts.every(fine)) return error(-32602, "A message needs a messageId and text or data parts, and starts a new task");
    // Shown with indentation, deep nesting grows with the square of its depth: a few KB would become many MB.
    if (parts.some(x => x.data !== undefined && depth(x.data, 33) > 32)) return error(-32602, "The data of a message may have 32 levels");
    const written = asText => parts.map(x => typeof x.text === "string" ? x.text : asText(x.data)).join("\n\n");
    let text = written(data => JSON.stringify(data, null, 2));
    // Indentation can make 64 KB of data many times larger. What is long is kept on one line, so it takes about the room of the body.
    if ([...text].length > MAX_TEXT) { if (fits) text = written(compact); else return error(-32602, `A message larger than 64 KB may have ${MAX_TEXT} characters`); }
    // A move of the site's playbook (0007). Without the option, or on a connection of v0.1, the member is unknown and ignored
    // like any other (2.1): right or wrong, whatever the owner allows, it is an ordinary message with the ordinary answer.
    let what; if (siteMoves && allows(c, "playbook")) try { what = readMove(msg, body, c.act); } catch (e) { return error(-32602, e.message); }
    // The id comes from the messageId, so the same message can only ever be one task, also when it arrives twice at once.
    const id = sha256(`${c.thread}\n${msg.messageId}`), again = await store.get("task", id);
    // Proposal 0011. Under 0.2 a wrong proof is refused; under 0.1 the message is taken, as v0.1 says, and kept as without proof.
    const proofs = !!experimental.messageProofs, strict = proofs && allows(c, "messageProofs"), content = proofs ? contentOf(msg, body) : undefined;
    const repeated = async first => strict && first.content && first.content !== content?.sha256 ? error(-32602, "This messageId was used for another message") : answer({ result: { task: await seen(id, first, c) } });
    if (again) return repeated(again.value);
    let proof; const later = () => respond.empty(503, { "retry-after": "30" });
    if (proofs && proofOf(msg) !== undefined) try { proof = readProof(msg, content, { clientId: c.clientId, issuer, sub: c.sub, now: now() }); } catch (e) { if (strict) return error(-32602, e.message); }
    else if (strict && what) {
      let site; try { site = await sites.site(c.clientId); } catch (e) { if (!e.expected) throw e; return later(); }
      if (site.messageProofs) return error(-32602, "agent_message_proof: this site says that it signs its moves, and this one is not signed");
    }
    // In this order, and stopping at the first: what one site sends in excess does not use up the owner's allowance.
    // No grant and no registrable domain gets more than half of it (7.1).
    for (const [key, max] of [[`send:${connectionId}`, limits.perConnection], [`send:${c.domain}:${c.ownerId}`, limits.perOwner / 2], [`send:${c.domain}`, limits.perDomain], [`send:${c.ownerId}`, limits.perOwner]])
      if (!await limit(key, max)) return respond.empty(429, { "retry-after": "60" });
    if (proof) {
      let key; try { key = signerOf(proof, await sites.keys(await sites.site(c.clientId), proof.kid)); } catch (e) { if (!e.expected) throw e; if (strict) return later(); }
      if (!key && strict) return error(-32602, "agent_message_proof: it is not signed by a key of this site");
      proof = key && { jws: proof.jws, key: publicPart(key), at: now(), content: content.text };
    }
    // A site that signs what it writes, and here did not: whoever stole its access token writes just so, and the page says it.
    const unsigned = proofs && !proof && await sites.site(c.clientId).then(s => !!s.messageProofs, e => { if (!e.expected) throw e; return false; });
    const t = { connection: connectionId, ownerId: c.ownerId, thread: c.thread, host: c.host, clientId: c.clientId, at: now(), until: now() + replyDays * DAY, text, replies: [], ...(what ? { move: what.move } : {}), ...(content ? { content: content.sha256 } : {}), ...(proof ? { proof } : {}), ...(unsigned ? { unsigned } : {}) };
    // One line for each message in a list of its connection, so that no other site can hide it in an export (closing.mjs).
    await store.create("task-of", id, {}, { group: connectionId, expiresAt: taskOptions(t).expiresAt });
    if (!await store.create("task", id, t, taskOptions(t))) return repeated((await store.get("task", id)).value);
    // Queued before the site is answered. The decision itself is not waited for.
    await standing?.received(id, t, text, !!what || parts.some(x => x.data !== undefined));
    // What a site starts disturbs nobody unless the owner turned that move on: siteMoves decides, after the answer.
    if (what) await siteMoves(id, { connection: connectionId, grantId, at: t.at }, what);
    else await emit({ type: "message", ownerId: c.ownerId, connectionId, messageId: id });
    return answer({ result: { task: view(id, t, c) } });
  }

  /** What the site sees. It never learns whether the owner read, ignored or refused something (7.2). */
  const view = (id, t, c) => ({ id, status: { state: open(t) ? "TASK_STATE_WORKING" : "TASK_STATE_COMPLETED" }, metadata: { agent_reply_until: new Date(t.until).toISOString(), ...(t.move && siteMoves && allows(c, "playbook") ? { [STATE]: "received" } : {}) },
    ...(t.replies.length ? { artifacts: t.replies.map(r => ({ artifactId: r.id, parts: [{ text: r.text }], ...(r.ai ? { metadata: { agent_ai_generated: true } } : {}) })) } : {}) });

  /** c: the grant that asks. One of v0.1 gets a Task of v0.1, also for a message of an earlier grant (2.1). */
  const seen = async (id, t, c) => {
    const v = standing && allows(c, "standing") ? await standing.view(id, t, view(id, t, c)) : view(id, t, c);
    if (t.move !== "ask" || !lentOf || !allows(c, "playbook")) return v;
    const lent = await lentOf((await siteAsked(id))?.item); // what the owner lent, while it is lent
    return lent.length ? { ...v, artifacts: [...(v.artifacts ?? []), ...lent] } : v;
  };

  // --- the owner's side ------------------------------------------------------------------------------
  async function mine(owner, id) {
    const held = await store.get("task", id);
    if (!held || held.value.ownerId !== owner.id) throw refuse(404, "There is no such message.");
    const t = held.value, c = (await connections.get(t.connection))?.value;
    return { t, version: held.version, c, open: open(t) && connections.live(c) && c.thread === t.thread };
  }
  /** What the site signed, for the owner to keep. Nobody is asked because it is opened: a key that was withdrawn is looked for when the proof is used. */
  async function proof(ownerId, id) {
    const { t } = await mine({ id: ownerId }, id); if (!t.proof) throw refuse(404, "This message has no proof.");
    return { note: "The holder of this key signed this content for this provider and this connection. It does not prove that it is true, when it was sent, or that anybody read it.", message: JSON.parse(t.proof.content), proof: t.proof.jws, site_key: t.proof.key, checked_at: new Date(t.proof.at).toISOString() };
  }
  const answered = async (id, t) => { const s = await standing?.replyOf(id, t); return s ? [s, ...t.replies] : t.replies; };
  const page = async (owner, id) => { const { t, open } = await mine(owner, id); return respond.page(pages.message({ id, siteHost: t.host, at: t.at, text: t.text, replies: await answered(id, t), open, draft: t.draft, csrf: csrf(owner), asked: t.move && siteAsked ? { move: t.move, ...await siteAsked(id) } : undefined, connection: t.connection, proof: !!t.proof, unsigned: !!t.unsigned, canDraft: open && !!draft && !t.draft })); };
  const cleanReply = text => { const v = storable(String(text ?? "").replace(/\r\n?/g, "\n")); if (!v.trim() || [...v].length > 10_000) throw refuse(400, "A reply needs some text, and at most 10,000 characters."); return v; };
  /** Written with AI: there is a draft, the form was filled with one, or the text is that of an earlier one. */
  const isAi = (t, form, reply) => !!t.draft || form.get("ai") === "1" || !!t.drafts?.includes(sha256(reply.trim()));
  /** refusals: how often the owner chose not to send. A confirmation made before the last time is void (7.2). */
  const binding = (id, t, c, ai, reply) => [id, c.grantId, sha256(reply), ai, t.refusals ?? 0];

  async function review(owner, id, form) {
    const { t, c, open } = await mine(owner, id), reply = cleanReply(form.get("text")), ai = isAi(t, form, reply);
    if (!open) throw refuse(400, "This message can no longer be answered.");
    return respond.page(pages.review({ id, siteHost: t.host, text: t.text, reply, ai, fields: { text: reply, ai: ai ? "1" : "" }, options: await verify.options(owner, "reply", binding(id, t, c, ai, reply)) }));
  }

  /** Every reply needs the passkey. The kit cannot know which ones are harmless, and in doubt they are not (7.2). */
  async function sendReply(owner, id, form) {
    if (form.get("decision") !== "approve") {
      if (form.get("answer") === "refuse") await refuseReply(owner, id);
      return respond.redirect(`${path}/messages/${id}`);
    }
    const { t, c, open: still } = await mine(owner, id), reply = cleanReply(form.get("text")), ai = isAi(t, form, reply);
    if (!still) throw refuse(400, "This message can no longer be answered.");
    await verify.check(owner, "reply", binding(id, t, c, ai, reply), form.get("assertion"));
    const said = { id: `reply-${random(9)}`, text: reply, at: now(), ...(ai ? { ai: true } : {}) };
    await standing?.ownerSettles(id, t);
    for (let n = 0; n < 5; n++) {
      const m = await mine(owner, id);
      if (!m.open || m.c.grantId !== c.grantId) throw refuse(400, "The connection ended before the reply was sent.");
      if ((m.t.refusals ?? 0) !== (t.refusals ?? 0)) throw refuse(403, "You chose not to send it. Nothing was sent.");
      const next = { ...m.t, replies: [...m.t.replies, said], draft: undefined };
      if (await store.replace("task", id, m.version, next, taskOptions(next))) {
        await bell?.ring(next.connection, id);
        return respond.redirect(`${path}/messages/${id}`);
      }
    }
    throw new Error("the message is changing too often");
  }

  /** "Do not send": every confirmation for this message that has not been used yet is void, also one that is still on its way. The site sees nothing of it. */
  async function refuseReply(owner, id) {
    await standing?.ownerSettles(id, (await mine(owner, id)).t);
    for (let n = 0; n < 5; n++) {
      const { t, version } = await mine(owner, id), next = { ...t, refusals: (t.refusals ?? 0) + 1 };
      if (await store.replace("task", id, version, next, taskOptions(next))) return;
    }
    throw new Error("the message is changing too often");
  }

  /** Stores a draft for the owner to look at. It sends nothing. */
  async function setDraft(ownerId, id, text) {
    for (let n = 0; n < 5; n++) {
      const m = await mine({ id: ownerId }, id); if (!m.open) throw refuse(400, "This message can no longer be answered.");
      const draft = cleanReply(text), next = { ...m.t, draft, drafts: [...(m.t.drafts ?? []), sha256(draft.trim())].slice(-20) };
      if (await store.replace("task", id, m.version, next, taskOptions(next))) return;
    }
    throw new Error("the message is changing too often");
  }
  /** The owner asked for a suggestion: one model call that sees this message and nothing else (7.3). */
  async function suggest(owner, id) {
    const { t, open } = await mine(owner, id);
    if (!draft || !open) throw refuse(400, "No suggestion is possible here.");
    if (!await limit(`draft:${owner.id}`, 10)) throw refuse(429, "Too many suggestions. Wait a minute.");
    await setDraft(owner.id, id, await draft({ untrustedText: t.text }));
    return respond.redirect(`${path}/messages/${id}`);
  }

  /** Messages from before each connection had a list of its own: they get their line, so that the export finds them whoever wrote later. */
  async function keepLines(ownerId) { for (const { id, value: t } of (await store.list("task", ownerId, 50_000)).reverse()) await store.create("task-of", id, {}, { group: t.connection, expiresAt: taskOptions(t).expiresAt }); }
  const list = async ownerId => Promise.all((await store.list("task", ownerId, 100)).map(async ({ id, value: t }) => ({ id, connectionId: t.connection, host: t.host, at: t.at, open: open(t), replies: (await answered(id, t)).length })));
  return { rpc, proof, page, review, sendReply, suggest, setDraft, list, mine, answered, keepLines };
}
