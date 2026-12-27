// The identifier a site gets for an agent (`sub`, section 6.4). It never passes to another person, also if your product
// gives the same agent id to somebody else: then the site would take the new person for the one before.
import { createHmac } from "node:crypto";
import { sha256 } from "./jose.mjs";

export function createSubjects({ store, subjectKey, connections }) {
  const mac = text => createHmac("sha256", subjectKey).update(text).digest("base64url"), hostOf = clientId => new URL(clientId).host;
  /** Who had this agent first at this host, as a mark that names nobody. It is kept for ever: that is what it is for. */
  async function first(agentId, clientId, ownerId) {
    const id = sha256(`${agentId}\n${hostOf(clientId)}`), mark = mac(`\0owner\n${ownerId}`);
    for (let n = 0; n < 5; n++) {
      const held = await store.get("subject", id); if (held) return held.value.first === mark;
      // Connected before there were marks: the record of that connection says whose it was.
      const before = (await connections.find(agentId, clientId))?.value.ownerId;
      await store.create("subject", id, { first: before === undefined ? mark : mac(`\0owner\n${before}`) });
    }
    throw new Error("the mark of an agent could not be kept");
  }
  return {
    keep: first,
    /** The first owner has the plain identifier, and everybody after gets one of their own. */
    of: async (agentId, clientId, ownerId) => mac(await first(agentId, clientId, ownerId) ? `${agentId}\n${hostOf(clientId)}` : `\0later\n${agentId}\n${hostOf(clientId)}\n${ownerId}`),
  };
}
