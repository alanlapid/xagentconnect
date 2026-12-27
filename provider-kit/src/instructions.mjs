// What the owner typed, kept until one of their agents has it prepared as an action (section 8.2, rule 7).
// An agent gets the identifier and never supplies the words. Add one only from a screen of yours, with the owner
// signed in: text that an agent or a model wrote is not an instruction of the owner.
import { random } from "./jose.mjs";
import { storable } from "./store.mjs";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, KEEP = 7 * DAY;
/** Longer than one preparation can take. After it, another agent may try. */
const CLAIM = 3 * MINUTE;

export function createInstructions({ store, now = Date.now, notify = async () => {} }) {
  const kind = "instruction", options = v => ({ group: v.ownerId, expiresAt: v.at + KEEP });
  const free = v => v.state === "new" && !(v.claimedUntil > now());
  return {
    /** Answers its id, and sends the event `instruction`: identifiers only. */
    async add({ ownerId, connectionId, text }) {
      if (typeof text !== "string" || !text.trim() || text.length > 4000) throw Object.assign(new Error("An instruction needs some text, and at most 4,000 characters."), { expected: true, status: 400 });
      const id = random(18), value = { ownerId, connectionId, text: storable(text), state: "new", at: now() };
      await store.create(kind, id, value, options(value));
      await notify({ type: "instruction", ownerId, connectionId, instructionId: id });
      return id;
    },
    /** Those that still wait for an agent: { id, connectionId, at }. */
    async list(ownerId) { return (await store.list(kind, ownerId, 100)).filter(r => free(r.value)).map(({ id, value: v }) => ({ id, connectionId: v.connectionId, at: v.at })); },
    /** { connectionId, free } or null. No text. */
    async look(ownerId, id) { const v = (await store.get(kind, id))?.value; return v?.ownerId === ownerId ? { connectionId: v.connectionId, free: free(v) } : null; },
    /** One caller gets the text. It then calls done(proposalId), or back() so that it can be tried again. Null: somebody has it. */
    async claim(ownerId, id) {
      const held = await store.get(kind, id), v = held?.value, claim = random(12);
      if (!v || v.ownerId !== ownerId || !free(v) || !await store.replace(kind, id, held.version, { ...v, claimedUntil: now() + CLAIM, claim }, options(v))) return null;
      // Only over this very claim: after it ran out another agent may have the text.
      const end = async value => { const mine = await store.get(kind, id); return mine?.value.claim === claim && await store.replace(kind, id, mine.version, value, options(v)); };
      return { text: v.text, connectionId: v.connectionId, back: () => end(v), done: proposalId => end({ ownerId, connectionId: v.connectionId, state: "used", at: v.at, proposalId }) };
    },
  };
}
