// What was asked for before: the same action with the same values at one site, whoever asked and under whatever connection.
// An answer that was lost may stand for something that was done, so it must be found for as long as its record is kept
// (proposal 0005, section 6): by its own key, and not by looking through the newest records of a person.
import { sha256 } from "./jose.mjs";
import { stable } from "./schema.mjs";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, ITEMS = 100, UNKNOWN = 5;
/** Two calls with one mark ask for the same. A yes or no that says no is the same as one that is left out. */
export const markOf = (clientId, tool, args) => sha256(stable([clientId, tool, Object.fromEntries(Object.entries(args).filter(([, v]) => v !== false))]));

export function createSame({ store, now, onError, recordDays, lateAfter }) {
  const idOf = (...parts) => sha256(["same", ...parts].join("\n")), marksOf = p => p.args !== undefined ? [markOf(p.clientId, p.tool, p.args)] : (p.options ?? []).map(o => markOf(p.clientId, o.tool, o.args));
  async function change(ownerId, id, keep, fn) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("same", id), old = held?.value ?? { items: [], unknown: [], keep: 0 }, next = fn(old); if (!next) return;
      next.keep = Math.max(old.keep, keep); const o = { group: ownerId, expiresAt: next.keep };
      if (held ? await store.replace("same", id, held.version, next, o) : await store.create("same", id, next, o)) return;
    }
    throw new Error("the record of an action is changing too often");
  }
  /** Before the record of the action is written, so that whoever looks at the same time finds one or the other. */
  async function add(id, p) {
    for (const mark of new Set(marksOf(p))) await change(p.ownerId, idOf(p.ownerId, mark), (p.until ?? now()) + Math.max(recordDays, 30) * DAY, v => v.items.some(x => x.id === id) ? undefined : { ...v, items: [{ id, at: now() }, ...v.items].slice(0, ITEMS) });
  }
  /** Nobody knows whether it was done, or a later one was. Kept apart from the items, which have an end. */
  async function ended(id, p) {
    if (!["unknown", "sent"].includes(p.status) || p.args === undefined) return;
    const mark = markOf(p.clientId, p.tool, p.args), keep = now() + recordDays * DAY, rest = list => p.status === "sent" ? list.filter(x => x.mark !== mark || x.at > p.approvedAt) : [{ id, mark, at: p.approvedAt }, ...list.filter(x => x.id !== id)];
    await change(p.ownerId, idOf(p.ownerId, mark), keep, v => ({ ...v, unknown: rest(v.unknown).slice(0, UNKNOWN) }));
    await change(p.ownerId, idOf(p.ownerId, p.clientId, p.tool), keep, v => ({ ...v, unknown: rest(v.unknown).slice(0, UNKNOWN) }));
  }
  /** Records from before the kit kept this: once for each person, when an agent first asks. */
  async function ready(ownerId) {
    const id = idOf(ownerId, "ready"); if (await store.get("same", id)) return;
    for (const { id: of, value: p } of (await store.list("proposal", ownerId, 2000)).reverse()) if (p.args !== undefined || p.options) { await add(of, p); await ended(of, p); }
    await store.create("same", id, { items: [], unknown: [], keep: 0 }, { group: ownerId });
  }
  /**
   * What is known about the others with this mark: waiting, sending (when it was approved), unknown, at (when the last one
   * that was answered was approved) and no (when the last one was not approved). current: how one that is not over stands now.
   */
  async function look(ownerId, mark, but, current = async (id, p) => p) {
    const v = (await store.get("same", idOf(ownerId, mark)))?.value, out = { waiting: false, sending: undefined, unknown: false, at: undefined, no: undefined }; if (!v) return out;
    const later = (a, b) => a === undefined || b > a ? b : a, lost = v.unknown.filter(x => x.id !== but).map(x => x.at); let done = 0;
    for (const { id, at } of v.items) {
      if (id === but) continue;
      let p = (await store.get("proposal", id))?.value;
      if (!p) { if (at > now() - MINUTE) out.waiting = true; continue; } // it is being written now, or it is long gone
      if (p.ownerId !== ownerId) continue;
      if (["pending", "approved"].includes(p.status)) p = await current(id, p);
      if (p.status === "pending") { out.waiting = true; continue; }
      if (p.args === undefined || markOf(p.clientId, p.tool, p.args) !== mark) continue; // another one of a choice, or none
      if (p.status === "unknown" || (p.status === "approved" && p.attempts && now() >= lateAfter(p))) lost.push(p.approvedAt);
      else if (p.status === "approved") out.sending = later(out.sending, p.approvedAt);
      else if (p.approvedAt === undefined) out.no = later(out.no, p.endedAt ?? p.at);
      else { out.at = later(out.at, p.approvedAt); if (p.status === "sent") done = Math.max(done, p.approvedAt); }
    }
    out.unknown = lost.some(t => t > done); return out;
  }
  /** When the last call of this action ended without anybody knowing how, whatever its values. */
  async function lost(ownerId, clientId, tool, but) {
    const v = (await store.get("same", idOf(ownerId, clientId, tool)))?.value; return v?.unknown.filter(x => x.id !== but).reduce((a, x) => Math.max(a, x.at), 0) || undefined;
  }
  return { add, look, lost, ready, ended: (id, p) => ended(id, p).catch(e => onError(e, "same")) };
}
