// This kit as a program for the vectors of 0008 (the data of one task) and 0017 (changing provider):
//   node conformance/module-vectors.mjs --module 0017 -- node site-kit/test/drafts-adapter.mjs
import { readFileSync } from "node:fs";
import { createMemoryStore } from "../src/index.mjs";
import { createChange } from "../src/change.mjs";
import { connectionId } from "../src/connections.mjs";
import { isValue, readAnswer, requestProblem } from "../src/data-rules.mjs";
import { sha256 } from "../src/jose.mjs";

const { module, kind, given: g, input: x } = JSON.parse(readFileSync(0, "utf8"));
async function statement() {
  const now = () => g.now * 1000, store = createMemoryStore({ now }), old = g.account_connection, id = connectionId(old.iss, old.sub);
  for (const [iss, jti] of g.used) await store.create("change", sha256(JSON.stringify([iss, jti])), {});
  const connections = { ofAccount: async () => ({ id, value: { account: "me", iss: old.iss, sub: old.sub, connectedAt: old.connected_at * 1000, pinned: old.pinned } }) };
  const r = await createChange({ store, connections, now, clientId: g.client_id }).accept(x.statement, { issuer: g.new_connection.iss, handle: g.new_connection.agent_handle, account: "me" });
  return r.refused ? { taken: false, why: r.refused } : { taken: true };
}
const answers = {
  "0008": { request: () => ({ accepted: requestProblem(x.authorization_details) === null }), value: () => ({ accepted: isValue(x.datum, x.value) }), answer: () => ({ accepted: readAnswer(x.request, x.authorization_details) !== null }) },
  "0017": { statement },
};
console.log(JSON.stringify(await answers[module][kind]()));
