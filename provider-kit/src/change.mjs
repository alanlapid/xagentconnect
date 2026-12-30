// Changing provider (proposal 0017, a draft for a later version; only with experimental.providerChange). Both halves of a
// provider are here: the one a person leaves makes the list of their connections, and the one a person arrives at keeps it
// and sends the person to each site. Nothing here connects anything, approves anything or passes a permission on: each
// site is connected again by the person, with the consent of section 6.3, as a new connection.
import { decodeJwt, random, sha256, signJwt } from "./jose.mjs";
import { normalizeHandle } from "./handle.mjs";
import { allowedClientId, refuse } from "./sites.mjs";
import { esc, visible } from "./pages.mjs";
import { parseStrict } from "./schema.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Said in the metadata of both sides. */
export const CHANGE = "change-1", SUPPORTED = "agent_provider_change_supported", ACCEPTED = "agent_provider_change";
/** The type of the statement, the claim of the ID token that carries it, and the format of the list. */
export const TYP = "agent-provider-change+jwt", CLAIM = "agent_provider_change", LIST = "xagentconnect-connection-list-1";
/** A statement lives 7 days, a list has 100 connections and 80 KB at most, and a list that arrived is kept 30 days. */
export const LIFE = 7 * DAY, MOST = 100, LARGEST = 80 * 1024, KEPT = 30 * DAY;
const DOOR = "/.well-known/agent-client/door.json", CONNECT = "/.well-known/agent-client/connect";

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const takes = s => !!s && [].concat(s.metadata?.[ACCEPTED] ?? []).includes(CHANGE);
const origin = v => { try { const u = new URL(v); return typeof v === "string" && u.protocol === "https:" && u.origin === v; } catch { return false; } };

/**
 * Reads a list, as text. Throws, in words for the person, if it is not one. Only the form is looked at: nothing in a list
 * is believed, because the provider that wrote it may lie (section 4). A statement that does not fit its line is left out,
 * and the line stays.
 */
export function readList(text, { issuer, now }) {
  const no = what => refuse(400, `That is not a list of connections: ${what}.`);
  if (Buffer.byteLength(String(text)) > LARGEST) throw no("it is larger than 80 KB");
  let v; try { v = parseStrict(String(text)); } catch { throw no("it is not JSON, or an object has the same key twice"); }
  if (!isObject(v) || v.format !== LIST) throw no(`its format is not ${LIST}`);
  if (!origin(v.provider)) throw no("it does not say which provider made it");
  if (v.provider === issuer) throw no("it was made here, and it is for another provider");
  let to; try { to = normalizeHandle(v.to).handle; } catch { /* below */ }
  if (typeof v.to !== "string" || to !== v.to) throw no("it does not name the address that it is for");
  if (!Array.isArray(v.connections) || v.connections.length > MOST) throw no(`it has no connections, or more than ${MOST}`);
  const seen = new Set(), entries = [];
  for (const c of v.connections) {
    if (!isObject(c) || typeof c.client_id !== "string" || c.client_id.length > 2000 || seen.has(c.client_id)) continue;
    try { if (!allowedClientId(c.client_id)) continue; } catch { continue; }
    seen.add(c.client_id);
    const entry = { clientId: c.client_id, host: new URL(c.client_id).host };
    if (typeof c.statement === "string" && c.statement.length <= 4096) try {
      const { header, claims: s } = decodeJwt(c.statement);
      if (header.typ === TYP && s.iss === v.provider && s.aud === c.client_id && s.to === to && Number.isSafeInteger(s.exp) && s.exp * 1000 > now) Object.assign(entry, { statement: c.statement, until: s.exp * 1000 });
    } catch { /* a line without a statement */ }
    entries.push(entry);
  }
  return { from: v.provider, to, entries };
}

export function createChange({ store, issuer, name, now, keys, sites, connections, agents, pages, respond, verify, csrf, emit, limit, path, fetch, local, onError }) {
  const inert = v => esc(visible(v)), iso = t => new Date(t).toISOString(), day = t => iso(t).slice(0, 10);
  const hidden = fields => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const own = (owner, form) => { if (form.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again."); };
  /** The agents of a person that can be found now. */
  async function mine(ownerId) { const out = []; for (const a of await agents.ofOwner(ownerId)) { const served = await agents.byHandle(a.handle); if (served?.ownerId === ownerId) out.push(served); } return out; }

  // --- leaving: the list, and a statement for each site that takes one (section 5) -----------------------
  /** to: the address at the new provider, or the same address when its domain is the person's own. */
  async function listFor(ownerId, agent, to) {
    const t = Math.floor(now() / 1000), out = [];
    for (const c of (await connections.list(ownerId)).filter(c => c.agentId === agent.id).slice(0, MOST)) {
      // A site that cannot be read now is on the list without a statement: the person connects it again as a new one.
      let s; try { s = await sites.site(c.clientId, { by: ownerId }); } catch { s = null; }
      out.push({ client_id: c.clientId, scopes: c.scopes.filter(x => x !== "openid"), connected_at: iso(c.first ?? c.since),
        ...(takes(s) ? { statement: await signJwt(keys.current(), TYP, { iss: issuer, sub: c.sub, aud: c.clientId, to, iat: t, exp: t + LIFE / 1000, jti: random(16) }) } : {}) });
    }
    return { format: LIST, note: "A list of the sites that this agent is connected to, for the provider it moves to. It connects nothing and carries no permission: each site is connected again by the person.",
      provider: issuer, address: agent.handle, to, made_at: iso(now()), expires_at: iso(now() + LIFE), connections: out };
  }
  const PURPOSE = "leave", binding = (agent, to) => [issuer, agent.id, agent.handle, to];
  async function chosen(owner, form) {
    const all = await mine(owner.id), agent = all.find(a => a.handle === form.get("address")) ?? (all.length === 1 && !form.get("address") ? all[0] : undefined);
    if (!agent) throw refuse(400, "Choose which of your agents moves.");
    let to; try { to = normalizeHandle(form.get("to") ?? "").handle; } catch { throw refuse(400, "Type the address your agent has, or will have, at the new provider, for example name@provider.example."); }
    return { agent, to };
  }
  async function leavePage(owner) {
    const all = await mine(owner.id);
    return respond.page(pages.layout("Change provider: the list of your sites", `<p>You get one file with the sites that your agent is connected to. Your new provider reads it and sends you to each site, to connect it again there.</p>
<ul><li>Nothing ends here when you make the file. End each connection, or close your account, when the new one works.</li><li>No permission moves. At the new provider you approve each site again, and what you had allowed here stays here.</li><li>The file says where you have accounts. Give it to your new provider and to nobody else.</li></ul>
${all.length ? `<form method="post" action="${path}/leave/review">${hidden({ csrf: csrf(owner) })}<p><label>The agent that moves <select name="address">${all.map(a => `<option translate="no">${esc(a.handle)}</option>`).join("")}</select></label></p>
<p><label>Its address at the new provider <input name="to" translate="no" required maxlength="320" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="name@provider.example"></label></p><p class="soft">If the address is in a domain of your own and stays the same, type it as it is.</p><button class="main">Continue</button></form>` : '<p class="soft">You have no agent here.</p>'}<p><a href="${path}/">Back to your agent</a></p>`));
  }
  async function leaveReview(owner, form) {
    own(owner, form); const { agent, to } = await chosen(owner, form), n = (await connections.list(owner.id)).filter(c => c.agentId === agent.id).length;
    return respond.page(pages.layout("Make the list for your new provider?", `<section><p>Agent: <b translate="no">${esc(agent.handle)}</b></p><p>It moves to: <b translate="no">${inert(to)}</b></p><p>Connected sites: ${n}${n > MOST ? `, of which the file takes ${MOST}` : ""}</p></section>
<p><b>Check the address letter by letter.</b> A site that takes this file links your account there to the agent at that address, once you connect it. The file works for 7 days and for that address only.</p>
<form method="post" action="${path}/leave">${hidden({ address: agent.handle, to, assertion: "", decision: "" })}<button type="button" class="main" data-passkey="${esc(JSON.stringify(await verify.options(owner, PURPOSE, binding(agent, to))))}">Make the file with passkey</button><button name="answer" value="refuse">Do not make it</button><p role="alert" data-say></p></form>`, true));
  }
  /** With the passkey, as the download of everything else: whoever finds an open session does not take the list away. */
  async function leave(owner, form) {
    if (form.get("decision") !== "approve") return respond.redirect(`${path}/leave`);
    const { agent, to } = await chosen(owner, form);
    await verify.check(owner, PURPOSE, binding(agent, to), form.get("assertion"));
    if (!await limit(`leave:${owner.id}`, 5, HOUR)) throw refuse(429, "You made this file several times in the last hour. Wait before you make it again.");
    const list = await listFor(owner.id, agent, to);
    // The person hears of it on every way you tell them things: a list that they did not ask for is a sign of a stolen account.
    await emit({ type: "connection_list_made", ownerId: owner.id, handle: agent.handle, to });
    return respond.json(list, 200, { "content-disposition": 'attachment; filename="agent-connections.json"' });
  }

  // --- arriving: the list is kept for the person, and it is only a list of places to go (section 6) --------
  const idOf = ownerId => sha256(`arrival\n${ownerId}`);
  const held = async ownerId => { const r = await store.get("arrival", idOf(ownerId)); return r?.value.ownerId === ownerId ? r : null; };
  /** Keeps a list for a person. text: the file, as it is. Answers how many sites it has. The address must be one of theirs here. */
  async function take(ownerId, text) {
    const list = readList(text, { issuer, now: now() }), agent = (await mine(ownerId)).find(a => a.handle === list.to);
    if (!agent) throw refuse(400, `That list is for ${list.to}, which is not an agent of yours here. Nothing was kept.`);
    const value = { ownerId, agentId: agent.id, from: list.from, to: list.to, at: now(), entries: list.entries }, o = { group: ownerId, expiresAt: now() + KEPT };
    for (let n = 0; n < 5; n++) { const r = await store.get("arrival", idOf(ownerId)); if (r ? await store.replace("arrival", idOf(ownerId), r.version, value, o) : await store.create("arrival", idOf(ownerId), value, o)) return list.entries.length; }
    throw new Error("the list is changing too often");
  }
  /** What waits: { from, to, sites: [{ host, connected, statement }] }, or null. No text that a site or the other provider wrote, but hosts. */
  async function waiting(ownerId) {
    const v = (await held(ownerId))?.value; if (!v) return null;
    return { from: v.from, to: v.to, at: v.at, sites: await Promise.all(v.entries.map(async e => ({ host: e.host, connected: connections.live((await connections.find(v.agentId, e.clientId))?.value), statement: !!e.statement && e.until > now() }))) };
  }
  const forget = async ownerId => { const r = await held(ownerId); return !!r && !!await store.take("arrival", idOf(ownerId)); };
  async function arrivePage(owner) {
    const w = await waiting(owner.id), token = hidden({ csrf: csrf(owner) });
    return respond.page(pages.layout("Change provider: connect your sites again", `<p>Your old provider gives you a file with the sites that your agent was connected to. Paste it here. Then open each site from this page and connect your agent again there.</p>
<ul><li>Nothing is connected by the file. You approve each site here, as a new connection.</li><li>No permission comes with it: what you had allowed at the old provider is not allowed here.</li><li>The file was written by your old provider, and ${esc(name)} does not take its word: each site is read again from its own address.</li><li>The file can name a site that you never used. Read each host letter by letter, and do not open one that you do not know.</li><li>At each site you type the address of your agent yourself: <b translate="no">${w ? inert(w.to) : "the one you have here"}</b>. A site that asks you for a password of ${esc(name)} is not the site you think.</li></ul>
${w ? `<section><p>From <span class="host" translate="no">${inert(new URL(w.from).host)}</span>, for <b translate="no">${inert(w.to)}</b></p>${w.sites.length ? `<table>${w.sites.map((s, i) => `<tr><td><span class="host" translate="no">${inert(s.host)}</span></td><td>${s.connected ? "Connected here." : `<form method="post" action="${path}/arrive/${i}/go">${token}<button>Open it to connect again</button></form>`}</td></tr>`).join("")}</table>` : '<p class="soft">It names no site.</p>'}
<form method="post" action="${path}/arrive/all/forget">${token}<button>Forget this list</button></form></section>` : ""}
<form method="post" action="${path}/arrive">${token}<p><label>The file of your old provider<br><textarea name="list" rows="6" cols="40" required spellcheck="false" autocomplete="off"></textarea></label></p><button class="main">${w ? "Replace the list" : "Keep the list"}</button></form><p><a href="${path}/">Back to your agent</a></p>`));
  }
  /**
   * Where the person goes to connect one site again. The address is worked out from the site's own files, never taken from
   * the list: the door of proposal 0012 if the site has one, and its front page if not.
   */
  async function go(owner, index) {
    const v = (await held(owner.id))?.value, e = /^\d{1,3}$/.test(index) ? v?.entries[Number(index)] : undefined;
    if (!e) throw refuse(404, "That site is not on your list any more.");
    if (!await limit(`arrive-go:${owner.id}`, 60, HOUR)) throw refuse(429, "You opened many sites in the last hour. Wait before you open another.");
    const s = await sites.site(e.clientId, { by: owner.id }); let door = false;
    try { const r = await fetch(s.origin + DOOR, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } }); door = r.status === 200 && r.json?.client_id === e.clientId; } catch { /* no door */ }
    // Nothing about the person goes along, not even the address: the page with the button takes none from a link (0012, sections 4 and 5).
    const site = door ? `${s.origin}${CONNECT}` : `${s.origin}/`, to = local ? local.browser(site) : site;
    // A page of this provider that goes on by itself, and not a redirect. A browser applies the `form-action` of the page
    // with the button also to where the answer to its form leads, and that policy names this provider alone: a redirect to
    // the site is stopped there, and the press does nothing. So the policy stays as it is, and no host of a list gets into
    // one. The page is the answer to the person's own press only (their session and their page, by POST), so it is no
    // address that somebody else can send them to, and where it goes is still read from the site and never from the list.
    const page = respond.page(pages.layout("Opening the site", `<p>You are going to <span class="host" translate="no">${inert(s.host)}</span>, to connect your agent again there. Type the address of your agent yourself: <b translate="no">${inert(v.to)}</b>.</p>
<p><a href="${esc(to)}" rel="noreferrer">Go to ${inert(s.host)}</a></p><p><a href="${path}/arrive">Back to your list</a></p>`));
    page.headers.set("refresh", `0; url=${to}`);
    return page;
  }

  /**
   * The statement of the provider before, for the answer to a code exchange. Only for the person, the agent and the site
   * that it was made for, only to a site that says it takes one, and only while it lasts. It is handed on, and nothing here
   * depends on it.
   */
  async function carried(c, site) {
    try {
      if (!takes(site)) return {};
      const v = (await held(c.ownerId))?.value, e = v?.agentId === c.agentId && v.to === c.handle ? v.entries.find(x => x.clientId === c.clientId) : undefined;
      return e?.statement && e.until > now() ? { [CLAIM]: e.statement } : {};
    } catch (e) { onError(e, "change"); return {}; } // a connection never fails because of it
  }

  /** The routes under /connections/leave and /connections/arrive. The caller has checked the origin of a POST and who is signed in. */
  async function route(owner, kind, id, what, form) {
    if (kind === "leave" && !what) {
      if (!form && !id) return leavePage(owner);
      if (form && id === "review") return leaveReview(owner, form);
      if (form && !id) return leave(owner, form);
    }
    if (kind === "arrive") {
      if (!form && !id) return arrivePage(owner);
      if (form) {
        own(owner, form);
        if (!id) { if (!await limit(`arrive:${owner.id}`, 10, HOUR)) throw refuse(429, "Too many lists in an hour. Wait before you bring another."); await take(owner.id, form.get("list") ?? ""); return respond.redirect(`${path}/arrive`); }
        if (what === "go") return go(owner, id);
        if (id === "all" && what === "forget") { await forget(owner.id); return respond.redirect(`${path}/arrive`); }
      }
    }
    throw refuse(404, "There is nothing at this address.");
  }
  return { route, take, waiting, forget, carried };
}
