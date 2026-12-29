// A law firm and its client on two local operators.
import { createOrganization } from "./org.mjs";
import { authenticator } from "./authenticator.mjs";

export async function world(options = {}) {
  const book = new Map();
  const resolve = async id => {
    const base = book.get(id);
    if (!base) throw new Error("unknown organization");
    const card = await (await fetch(`${base}/.well-known/agent-card.json`, { redirect: "error" })).json();
    const params = card.capabilities.extensions.find(e => e.uri === "urn:agent-handle:a2a:organizations:1").params;
    if (params.organization !== id) throw new Error("wrong card");
    return { url: card.supportedInterfaces[0].url, keys: params.jwks.keys };
  };
  const start = async (id, name) => {
    const passkeys = { rpId: id, origin: `https://${id}` };
    const org = createOrganization({ id, name, resolve, passkeys, ...options, ...options[id] });
    await new Promise(done => org.server.listen(0, "127.0.0.1", done));
    book.set(id, `http://127.0.0.1:${org.server.address().port}`);
    return org;
  };
  const firm = await start("firm.example", "Firm"), client = await start("client.example", "Client");
  const person = (org, id, role) => {
    const device = authenticator(org.id);
    org.addMember(id, { role, passkeys: [device.passkey] });
    return { id, sign: device.approve };
  };
  const people = {
    partner: person(firm, "ana", "partner"), paralegal: person(firm, "pablo", "paralegal"),
    counsel: person(client, "carla", "counsel"), analyst: person(client, "alex", "analyst"),
  };
  const close = () => { for (const o of [firm, client]) { o.server.close(); o.server.closeAllConnections(); } };
  return { firm, client, book, resolve, close, ...people };
}

/** A matter proposed by a partner of the firm and accepted by the client's counsel. */
export async function openMatter(w, until = Math.floor(Date.now() / 1000) + 86400) {
  const { matter } = w.firm.draft("client.example", until);
  w.firm.staff(matter, { team: ["ana", "pablo"], policy: { open: ["partner"], share: ["partner"] } });
  await w.firm.propose(matter, "ana", w.partner.sign(w.firm.openStatement(matter)));
  w.client.staff(matter, { team: ["carla", "alex"], policy: { open: ["counsel"], share: ["counsel"] } });
  await w.client.accept(matter, "carla", w.counsel.sign(w.client.openStatement(matter)));
  return matter;
}
