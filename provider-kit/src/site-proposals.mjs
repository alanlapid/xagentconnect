// Actions that a site proposes (proposal 0007; only with experimental.siteProposals). A site may ask, on a connection
// where the owner allowed it. Nothing here approves or sends anything: the owner decides on the same screen as always.
import { depth, parseStrict } from "./schema.mjs";
import { isStorable } from "./store.mjs";
import { refuse } from "./sites.mjs";

const DAY = 24 * 3600_000;
/** The site's member in the metadata of a message, and the provider's in the metadata of the Task. */
export const PROPOSED = "agent_proposed_action", TAKEN = "agent_site_proposal";
export const LIMITS = { open: 3, connectionPerDay: 5, domainPerDay: 10, ownerPerDay: 20, refusals: 3, lifetime: DAY };

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** Numbers that a JSON parser changes: what the owner sees would not be what the site wrote. */
const inexact = v => typeof v === "number" ? !Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?(Z|[+-]\d\d:\d\d)$/;

/**
 * The action a message proposes: { tool, args, expiresAt }, or undefined if it proposes none. Throws, in words for the
 * site, if the form is wrong. Only the form is looked at here, so the answer says nothing about the owner (section 5).
 */
export function readProposed(message, body, act) {
  const v = isObject(message.metadata) ? message.metadata[PROPOSED] : undefined;
  if (v === undefined) return;
  const need = (ok, what) => { if (!ok) throw new Error(`${PROPOSED}: ${what}`); };
  need(act, "this connection has no actions");
  try { parseStrict(body); } catch { need(false, "an object has the same key twice"); }
  need(isObject(v), "an object is expected");
  need(typeof v.tool === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(v.tool), "tool is the name of one of your actions");
  need(isObject(v.arguments) && depth(v.arguments, 17) <= 16 && Buffer.byteLength(JSON.stringify(v.arguments)) <= 8 * 1024 && isStorable(JSON.stringify(v.arguments)) && !inexact(v.arguments), "arguments is an object of at most 8 KB, whose numbers are exact");
  need(v.expires_at === undefined || (typeof v.expires_at === "string" && TIME.test(v.expires_at) && !Number.isNaN(Date.parse(v.expires_at))), "expires_at is a time of RFC 3339");
  need(message.parts.some(p => typeof p.text === "string" && p.text.trim()), "the message needs a text that also makes sense without the action");
  return { tool: v.tool, args: v.arguments, ...(v.expires_at === undefined ? {} : { expiresAt: Date.parse(v.expires_at) }) };
}

/**
 * The owner's switch, kept in the record of the connection, so that it ends with the grant and a new grant starts
 * without it. Beside it, the proposals that wait: one atomic write takes a place, whatever arrives at the same time.
 */
export function createSiteProposals({ path, now, connections, pages, respond, verify, csrf, onError }) {
  const off = paused => ({ on: false, ...(paused ? { paused: true } : {}) });
  /** Places whose time ran out are free again, and count as "not approved". */
  const swept = s => { const open = s.open.filter(x => x.until > now()), no = s.no + s.open.length - open.length; return no >= LIMITS.refusals ? off(true) : { ...s, open, no }; };
  /** Does the switch under which a proposal was made still stand? */
  const stands = (c, since) => !!c?.siteProposals?.on && c.siteProposals.since === since;

  /** A place for one proposal: "ok", "off" or "limit". */
  async function reserve(id, grantId, since, place) {
    let answer;
    await connections.change(id, c => {
      answer = "off"; if (!connections.live(c) || c.grantId !== grantId || !stands(c, since)) return;
      const s = swept(c.siteProposals); if (!s.on) return { ...c, siteProposals: s };
      if (s.open.some(x => x.id === place.id)) { answer = "ok"; return; }
      if (s.open.length >= LIMITS.open) { answer = "limit"; return; }
      answer = "ok"; return { ...c, siteProposals: { ...s, open: [...s.open, place] } };
    });
    return answer;
  }
  /** A proposal is no longer waiting. Three in a row that the owner refused or let expire turn the switch off. */
  async function release(id, since, place, status) {
    try {
      await connections.change(id, c => {
        if (!stands(c, since) || !c.siteProposals.open.some(x => x.id === place)) return;
        const s = c.siteProposals, no = status === "approved" ? 0 : ["rejected", "expired"].includes(status) ? s.no + 1 : s.no;
        return { ...c, siteProposals: no >= LIMITS.refusals ? off(true) : { ...s, open: s.open.filter(x => x.id !== place), no } };
      });
    } catch (e) { onError(e, "site proposals"); } // the place frees itself when its time runs out
  }

  async function mine(ownerId, id) {
    const c = (await connections.get(id))?.value;
    if (!c || c.ownerId !== ownerId || !c.act || !await connections.usable(id, c.grantId)) throw refuse(404, "There is no such connection with actions.");
    return c;
  }
  const PURPOSE = "site proposals", binding = (id, c) => [id, c.grantId, c.clientId];
  async function page(owner, id) {
    const c = await mine(owner.id, id), s = c.siteProposals ?? off();
    return respond.page(pages.siteProposals({ id, siteHost: c.host, handle: c.handle, on: s.on, paused: !!s.paused, limits: LIMITS, csrf: csrf(owner), options: s.on ? undefined : await verify.options(owner, PURPOSE, binding(id, c)) }));
  }
  /** On: only here, with the passkey, for this grant. */
  async function allow(owner, id, form) {
    if (form.get("decision") !== "approve") return respond.redirect(`${path}/`);
    const c = await mine(owner.id, id);
    await verify.check(owner, PURPOSE, binding(id, c), form.get("assertion"));
    if (!await connections.change(id, x => connections.live(x) && x.grantId === c.grantId ? { ...x, siteProposals: { on: true, since: now(), open: [], no: 0 } } : undefined)) throw refuse(400, "The connection ended meanwhile.");
    return respond.redirect(`${path}/site-proposals/${id}`);
  }
  /** Off: one press, or your own software. Answers whether it was on. */
  async function stop(ownerId, id) {
    const c = (await connections.get(id))?.value;
    if (!c || c.ownerId !== ownerId) return false;
    return !!await connections.change(id, x => x.ownerId === ownerId && x.siteProposals?.on ? { ...x, siteProposals: off() } : undefined);
  }
  const isOn = async (ownerId, id) => { const c = (await connections.get(id))?.value; return c?.ownerId === ownerId && connections.live(c) && !!c.siteProposals?.on; };
  return { stands, reserve, release, page, allow, stop, isOn };
}
