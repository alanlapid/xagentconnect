// The end of an operator, and what a person takes along. An operator that stops tells people at least 30 days before, takes
// no new connections meanwhile, lets everybody download what is theirs, and then ends the connections, so that each site
// hears it from you (proposal 0003) and not from an address that no longer answers.
import { refuse } from "./sites.mjs";
import { publicPart } from "./keys.mjs";

const DAY = 24 * 3600_000, NOTICE = 30 * DAY, MOST = 10_000, EACH = 5000;

export function createClosing({ store, now, issuer, name, keys, agents, connections, emit, pages, respond, verify, actions, inbox, revocations, asks, field, starts, standing, data, kept, later = () => ({}) }) {
  /** When the operator closes, or undefined. */
  const at = async () => (await store.get("closing", "operator"))?.value.at;
  async function write(value) {
    for (let n = 0; n < 5; n++) { const held = await store.get("closing", "operator"); if (held ? await store.replace("closing", "operator", held.version, value) : await store.create("closing", "operator", value)) return; }
    throw new Error("the date is changing too often");
  }
  /**
   * at: a Date or milliseconds, at least 30 days from now. A new date replaces the one before, under the same rule.
   * owners: the ids of your people; each gets one event, `closing`. Tell them by mail as well.
   */
  async function announce({ at: when, owners = [] }) {
    const t = Number(when); if (!Number.isSafeInteger(t) || t < now() + NOTICE) throw new Error("at: a time at least 30 days from now, so that people can take their things");
    await write({ at: t, announcedAt: now() });
    for (const ownerId of owners) await emit({ type: "closing", ownerId, closesAt: new Date(t).toISOString() });
    return new Date(t).toISOString();
  }
  const cancel = async () => !!await store.take("closing", "operator");
  /** Ends every connection of a person because you close. Not before the date. Keep tick() running for a day after the last one: the notices to the sites are repeated until each one confirms. */
  async function end(ownerId) {
    const t = await at(); if (t === undefined) throw new Error("announce the end first"); if (now() < t) throw new Error(`the date you announced is ${new Date(t).toISOString()}`);
    return connections.endAll(ownerId, "provider_closed");
  }
  const refuseNew = async () => { const t = await at(); if (t !== undefined) throw refuse(403, `${name} closes on ${new Date(t).toISOString().slice(0, 10)}, so it takes no new connections. The site has been told nothing.`); };

  /**
   * The messages of a person, the newest first. Each connection has room of its own, so a site that writes without end does
   * not push out what the others wrote. cut: gets the connections that had more than that.
   */
  async function messagesOf(ownerId, connectionIds, cut) {
    const found = new Map((await store.list("task", ownerId, MOST)).map(r => [r.id, r.value])), per = new Map(), out = [];
    for (const id of connectionIds) {
      const mine = await store.list("task-of", id, EACH); if (mine.length === EACH) cut.push(`messages of connection ${id}`);
      for (let i = 0; i < mine.length; i += 50) await Promise.all(mine.slice(i, i + 50).map(async r => { if (!found.has(r.id)) { const t = (await store.get("task", r.id))?.value; if (t?.ownerId === ownerId) found.set(r.id, t); } }));
    }
    for (const [id, t] of [...found].sort(([, a], [, b]) => b.at - a.at)) { const n = (per.get(t.connection) ?? 0) + 1; per.set(t.connection, n); if (n <= EACH) out.push({ id, value: t }); else if (n === EACH + 1 && !cut.includes(`messages of connection ${t.connection}`)) cut.push(`messages of connection ${t.connection}`); }
    return out;
  }
  /** What a permission of proposal 0002 is: what the owner signed, how to check it, and how it stands. */
  function permissionsOf({ value: v }) {
    return Object.entries(v.signed ?? {}).map(([s256, x]) => ({ connection: v.connectionId, s256, statement: x.statement, assertion: typeof x.assertion === "string" ? JSON.parse(x.assertion) : x.assertion, key: x.credential?.publicKey ?? null, expires_at: new Date(x.exp * 1000).toISOString(), state: v.permission?.s256 === s256 && x.exp * 1000 > now() ? "active" : "ended", ...(v.permission?.s256 === s256 ? { replies_sent: v.permission.total } : {}) }));
  }

  /** Mandates and delegations, also when the module that wrote them was turned off since. */
  async function signedOnce(ownerId, all) {
    const { mandates, delegations } = later(), m = await all("mandate"), d = await all("delegation"), received = (await delegations?.list(ownerId), await kept.delegations.received(ownerId)); // the list first: it writes down what ended by itself
    return { ...(mandates || m.length ? { mandates: await Promise.all(m.map(r => (mandates ?? kept.mandates).record(ownerId, r.id))) } : {}), ...(delegations || d.length || received.length ? { delegations: { given: await Promise.all(d.map(r => kept.delegations.record(ownerId, r.id))), received } } : {}) };
  }
  const exportedDetails = async ownerId => { const d = await kept.details.exported(ownerId); return data || d.kept.length || d.given.length ? { details: d } : {}; };
  async function exportedPeople(ownerId) {
    const ids = []; for (const a of await agents.ofOwner(ownerId)) if (kept.peopleOn || await kept.people.has(a.id, ownerId)) ids.push(a.id);
    return kept.peopleOn || ids.length ? { people: await Promise.all(ids.map(id => kept.people.export(id, ownerId))) } : {};
  }

  /**
   * Everything the kit holds about a person, in one object. Member by member from a closed list: no token, no code, no
   * hash of a key, no credential of an agent. It has texts that sites wrote, so it is for the owner and never for an agent.
   */
  async function exportOwner(ownerId) {
    const iso = t => t === undefined ? null : new Date(t).toISOString(), cut = [], all = async kind => { const rows = await store.list(kind, ownerId, MOST); if (rows.length === MOST) cut.push(kind); return rows; };
    const closes = await at(), connected = (await all("connection")).filter(r => r.value.ownerId === ownerId), proposals = await all("proposal"), notices = await all("revocation"), told = new Map((await revocations.list(ownerId)).map(r => [r.id, r.say]));
    return {
      format: "xagentconnect-export-1", note: "Copied from the records of the provider. Texts under `message`, `tool`, `result`, `rule` and `reason` were written by sites.", provider: issuer, made_at: iso(now()), provider_closes_at: iso(closes),
      addresses: (await agents.ofOwner(ownerId)).map(a => a.handle), provider_keys: { keys: keys.jwks().map(publicPart), endorsements: keys.endorsements() },
      connections: connected.map(({ id, value: c }) => ({ id, site: c.clientId, address: c.handle, sub: c.sub, version: c.version ?? "0.1", scopes: c.scopes, since: iso(c.since), ended_at: iso(c.endedAt), ended_by: c.endedBy ?? null, approval_key: c.proofKey ?? null })),
      messages: await Promise.all((await messagesOf(ownerId, connected.map(r => r.id), cut)).map(async ({ id, value: t }) => ({ id, connection: t.connection, site: t.clientId, at: iso(t.at), message: t.text, replies: (await inbox.answered(id, t)).map(r => ({ at: iso(r.at), text: r.text, with_ai: !!r.ai, standing_permission: !!r.standing })),
        // What the site asked for with it (0007), and what it signed (0011): with the key, that can be shown when this provider is gone.
        move: t.move ? { move: t.move, outcome: (await actions.siteAsked(id))?.outcome ?? null } : null, signed: t.proof ? { content: t.proof.content, proof: t.proof.jws, site_key: t.proof.key, checked_at: iso(t.proof.at) } : null, draft: t.draft ?? null }))),
      actions: proposals.map(({ id, value: p }) => ({ id, connection: p.connection, ...actions.recordOf(p), result: p.result ?? null, tool_hash: p.toolHash ?? null })),
      notices_of_the_end: notices.map(({ id, value: r }) => ({ revocation_id: id, connection: r.connection, site_host: r.host, ended_at: iso(r.endedAt), state: r.state, in_words: told.get(id) ?? null, acknowledgement: r.ack ?? null, site_key: r.siteKey ?? null })),
      holds: field ? (await all("hold")).flatMap(r => field.exported(r.value)) : [],
      questions: asks ? (await all("ask")).map(({ id, value: a }) => ({ id, connection: a.connection, asked_for: a.entry.datum.label, status: a.status, at: iso(a.at), lent: a.given ? { value: a.given.value, until: iso(a.given.keepUntil) } : null })) : [],
      standing_replies: standing ? (await all("standing-record")).map(({ id, value: r }) => ({ message: id, connection: r.connection, at: iso(r.at), result: r.result })) : [],
      standing_permissions: standing ? (await all("standing")).filter(r => r.value.ownerId === ownerId).flatMap(permissionsOf) : [],
      instructions: (await all("instruction")).map(({ id, value: i }) => ({ id, connection: i.connectionId, at: iso(i.at), text: i.text ?? null, state: i.state, action: i.proposalId ?? null })),
      agents_that_may_ask: starts ? { agents: await starts.list(ownerId), log: await starts.records(ownerId, MOST) } : null,
      ...await signedOnce(ownerId, all),
      // Also what a module that is off now wrote before.
      ...await exportedDetails(ownerId), ...await exportedPeople(ownerId),
      ...((await all("arrival")).map(({ value: a }) => ({ list_from_before: { provider: a.from, for: a.to, at: iso(a.at), sites: a.entries.map(e => e.clientId) } }))[0] ?? {}),
      ...(cut.length ? { not_complete: cut } : {}),
    };
  }
  const PURPOSE = "export", binding = [issuer];
  const page = async owner => respond.page(pages.export({ closes: await at(), held: !!field && (await field.list(owner.id)).some(h => h.inForce), options: await verify.options(owner, PURPOSE, binding) }));
  /** With the passkey: whoever finds an open session does not carry everything away. */
  async function download(owner, form, back) {
    if (form.get("decision") !== "approve") return back;
    await verify.check(owner, PURPOSE, binding, form.get("assertion"));
    return respond.json(await exportOwner(owner.id), 200, { "content-disposition": 'attachment; filename="agent-data.json"' });
  }
  return { at, announce, cancel, end, refuseNew, exportOwner, page, download };
}
