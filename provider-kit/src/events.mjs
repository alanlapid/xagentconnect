// Events for your product (onEvent). They wait in the store, so that a slow or broken receiver neither holds up the
// protocol nor loses a notice. Events carry only identifiers and closed values, so they may reach a model or an agent (7.3).
import { random } from "./jose.mjs";
import { createQueue } from "./queue.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;
const QUIET = 10 * MINUTE, GIVE_UP = 72 * HOUR, PATIENCE = 30 * SECOND;

export function createEvents({ store, now, issuer, path, limit, onEvent, onError }) {
  async function step({ event, attempt }) {
    let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error("no answer in 30 seconds")), PATIENCE); });
    try { await Promise.race([Promise.resolve().then(() => onEvent(event)), late]); }
    catch (e) {
      onError(e, "onEvent");
      if (now() - Date.parse(event.at) > GIVE_UP) return;
      return { at: now() + Math.min(2 ** attempt * SECOND, HOUR), attempt: attempt + 1 };
    } finally { clearTimeout(timer); }
  }
  const queue = createQueue({ store, kind: "event", now, step, onError, group: v => v.event.ownerId });

  /** Never throws, and never waits for onEvent. at: not before then. */
  async function emit(event, at = now()) {
    if (!onEvent) return;
    try {
      if (event.type === "message") {
        // The first message of a site is announced at once. What follows within ten minutes shares one notice (7.1).
        const { messageId, ...rest } = event;
        if (!await limit(`notice:${event.connectionId}`, 1, QUIET)) { if (!await limit(`notices:${event.connectionId}`, 1, QUIET)) return; event = { ...rest, more: true }; at += QUIET; }
      }
      const id = random(18);
      await queue.add(id, { attempt: 1, event: { id, at: new Date(now()).toISOString(), url: `${issuer}${path}/${event.messageId ? `messages/${event.messageId}` : event.proposalId ? `proposals/${event.proposalId}` : event.askId ? `asks/${event.askId}` : event.type === "hold" ? "holds" : event.mandateId ? `mandates/${event.mandateId}` : event.delegationId ? `delegations/${event.delegationId}` : ""}`, ...event } }, at);
      if (at <= now()) queue.run(id).catch(e => onError(e, "onEvent")); // not waited for: tick() does it if this process stops
    } catch (e) { onError(e, "onEvent"); }
  }
  return { emit, tick: queue.tick, pull: queue.pull };
}
