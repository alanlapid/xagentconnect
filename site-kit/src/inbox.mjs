// Writing to the agent and reading the replies the owner authorized: A2A 1.0, two operations (section 7).
import { randomUUID } from "node:crypto";
import { sha256 } from "./jose.mjs";
import { refuse, retryAfter, unavailable } from "./errors.mjs";

const DAY = 24 * 3600_000, FLOOR = 30_000, CEILING = 3600_000;

/** Proposal 0007: the action in the metadata of a message, and how a provider says that it understood. */
const PROPOSED = "agent_proposed_action", TAKEN = "agent_site_proposal";

export function createInbox({ store, connections, oauth, trust, fetch, now, wait, actionProblem }) {
  const again = () => refuse("reconnect", "The connection to your agent has ended. Connect it again.", { status: 409 });
  async function mine(account) {
    const held = await connections.ofAccount(account);
    if (!held) throw refuse("not_connected", "No agent is connected.", { status: 409 });
    if (held.value.suspended) throw again();
    return held;
  }

  /** One request, with one refresh after a 401 (7.4). */
  async function call(held, method, params) {
    const once = ({ value: v }) => fetch(v.inbox, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "a2a-version": "1.0", authorization: `Bearer ${v.access}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: v.tenant === undefined ? params : { tenant: v.tenant, ...params } }) }).catch(e => { throw refuse("unknown", "The provider did not answer.", { status: 502, cause: e }); });
    let r = await once(held);
    if (r.status === 401) {
      held = await oauth.refresh(held);
      if (!held || held.value.suspended) throw again();
      r = await once(held);
      if (r.status === 401) { await oauth.suspend(held, "refused"); throw again(); }
    }
    if (r.status === 429) throw refuse("busy", "The provider asks us to wait.", { status: 503, retryAfter: retryAfter(r.headers, now()) || 30 });
    if (r.status >= 500) throw refuse("unknown", "The provider cannot be reached at the moment.", { status: 502, retryAfter: retryAfter(r.headers, now()) || undefined });
    const code = r.json?.error?.code;
    if (r.status === 200 && code === -32001) throw refuse("no_such_task", "The provider no longer has that message.", { status: 404 });
    if (r.status !== 200 || !r.json?.result || typeof r.json.result !== "object") throw refuse("refused", "The provider refused the request.", { status: 502 });
    return r.json.result;
  }

  const until = task => { const t = Date.parse(task.metadata?.agent_reply_until); return Number.isNaN(t) ? now() + 30 * DAY : Math.min(t, now() + 31 * DAY); };
  const taskId = (held, id) => sha256(JSON.stringify([held.id, id]));

  /**
   * Sends one message. It never waits for a reply. If the outcome is unknown it is repeated with the same messageId,
   * which the provider treats as the same message; pass the messageId of the error to try again later.
   */
  const send = (account, text, { messageId } = {}) => deliver(account, text, messageId);
  async function deliver(account, text, messageId = randomUUID(), metadata = undefined) {
    if (typeof text !== "string" || !text.trim() || [...text].length > 4000) throw refuse("bad_message", "A message has between 1 and 4,000 characters.");
    const held = await mine(account), params = { message: { messageId, role: "ROLE_USER", parts: [{ text }], ...(metadata ? { metadata } : {}) }, configuration: { returnImmediately: true } };
    for (let n = 1; ; n++) {
      try {
        const { task } = await call(held, "SendMessage", params);
        if (typeof task?.id !== "string" || !task.id) throw refuse("refused", "The provider's answer cannot be read.", { status: 502 });
        const end = until(task);
        await store.create("task", taskId(held, task.id), { account, done: false, replies: [], every: FLOOR, next: now() + FLOOR }, { expiresAt: end + DAY });
        return { id: task.id, messageId, until: end, ...(metadata ? { understood: task.metadata?.[TAKEN] === "received" } : {}) };
      } catch (e) {
        const s = Math.max(e.retryAfter ?? 0, n * (1 - Math.random() / 2));
        if (e.code !== "unknown" || n === 3 || s > 5) { if (e.name === "SiteKitError") e.messageId = messageId; throw e; }
        await wait(s * 1000);
      }
    }
  }

  /**
   * Asks the agent's owner to approve one of your actions (proposal 0007, a draft). It goes with a message, and only to a
   * provider that says it takes them: otherwise nothing is sent, and the error has the code "not_supported".
   * `understood` says that the provider read it. Whether the owner allows this, saw it or refused, no answer tells you:
   * if the owner approves, your action runs like any other. Only about something the person already has with you.
   */
  async function propose(account, { action, args = {}, text, expires, messageId } = {}) {
    const problem = actionProblem(action, args); if (problem) throw refuse("bad_proposal", `The proposal does not fit your own actions. ${problem}.`);
    const end = expires === undefined ? undefined : new Date(expires).getTime();
    if (end !== undefined && !(end > now() && end < 8.64e15)) throw refuse("bad_proposal", "expires is a time in the future.");
    const held = await mine(account);
    if (!held.value.scopes.includes("agent:act")) throw refuse("no_actions", "This connection was made without actions.", { status: 409 });
    if (!await trust.takesProposals(held.value.iss)) throw refuse("not_supported", "This agent's provider does not take proposed actions. Nothing was sent.", { status: 409 });
    return deliver(account, text, messageId, { [PROPOSED]: { tool: action, arguments: args, ...(end === undefined ? {} : { expires_at: new Date(end).toISOString() }) } });
  }

  /**
   * The replies to one message so far: { replies: [{ id, text, ai }], done, next }. The text is from a stranger: show it as text.
   * Call it as often as you like. The provider is asked at most every 30 seconds, and less often while nothing changes (7.2).
   */
  async function replies(account, id) {
    const held = await mine(account), key = taskId(held, String(id)), kept = await store.get("task", key), v = kept?.value;
    if (!v || v.account !== account) throw refuse("no_such_task", "There is no such message.", { status: 404 });
    const view = ({ replies, done, next }) => ({ replies, done, next: done ? null : next });
    if (v.done || now() < v.next) return view(v);
    const keep = (version, value, end = now() + 32 * DAY) => store.replace("task", key, version, value, { expiresAt: end });
    // Claimed before asking, so that two pages opened at once ask only once.
    const claimed = { ...v, next: now() + FLOOR };
    if (!await keep(kept.version, claimed)) return view(claimed);
    let task, value;
    try { task = await call(held, "GetTask", { id: String(id) }); }
    catch (e) {
      if (e.code === "no_such_task") { value = { ...claimed, done: true }; await keep((await store.get("task", key))?.version, value); return view(value); }
      if (e.retryAfter) await keep((await store.get("task", key))?.version, { ...claimed, next: now() + Math.max(FLOOR, Math.min(e.retryAfter * 1000, DAY)) });
      throw e.code === "unknown" ? unavailable(e.message, e.retryAfter, e) : e;
    }
    const found = (Array.isArray(task.artifacts) ? task.artifacts : []).slice(0, 50).map(a => ({ id: String(a?.artifactId ?? ""), text: (Array.isArray(a?.parts) ? a.parts : []).map(p => typeof p?.text === "string" ? p.text : "").join("\n"), ai: a?.metadata?.agent_ai_generated === true }));
    const every = found.length !== v.replies.length ? FLOOR : Math.min(v.every * 2, CEILING);
    value = { ...v, replies: found, done: task.status?.state === "TASK_STATE_COMPLETED", every, next: now() + Math.max(FLOOR, every * (0.8 + Math.random() * 0.4)) };
    await keep((await store.get("task", key))?.version, value, until(task) + DAY);
    return view(value);
  }
  return { send, propose, replies };
}
