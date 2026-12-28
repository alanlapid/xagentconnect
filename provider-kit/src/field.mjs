// The rules and the holds of a site (proposal 0010; only with experimental.field): the copy of its rules file, the holds of
// each connection, and the owner's page. Only a hold that follows the site's own published rules stops an action from being
// offered. With any other one the owner is warned and may try. Nothing here tells the site anything.
import { decodeJwt, sha256 } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { refuse } from "./sites.mjs";
import { isStorable } from "./store.mjs";
import { CASE_DAYS, DECISIONS, HELD, HOLDS, MAX_RULES, readRules } from "./field-rules.mjs";
import { AGAINST, needsOf, readDecision, readNotice } from "./hold-notice.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR, SOON = 60_000, KEEP = 120 * DAY, VERSIONS = 60, CASES = 60, EACH = 20;
const date = ms => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

export function createField({ path, store, now, issuer, sites, fetch, connections, pages, respond, emit, limit, onError }) {
  // --- the rules file of a site, one copy for everybody ------------------------------------------------------
  const rulesId = clientId => sha256(clientId), json = r => r.status === 200 && /^application\/json\b/i.test(r.headers.get("content-type") ?? "");
  const load = async url => { const r = await fetch(url, { timeout: 5000, limit: MAX_RULES, headers: { accept: "application/json" } }); if (!json(r)) throw new Error("the site did not answer with its rules"); return r.text; };
  function parsed(text, clientId) {
    const { doc, problem } = readRules(text, clientId);
    if (problem ?? (isStorable(JSON.stringify(doc)) ? null : "it holds characters that cannot be shown")) throw new Error(`the rules of the site are not usable: ${problem ?? "it holds characters that cannot be shown"}`);
    return doc;
  }
  /**
   * Reads the rules again, by the clock: at most once an hour for each site, whatever its owners do. A version stays while a
   * case may need it, with the last time it was looked for and was not there. soon: a notice named rules that nobody here knows.
   */
  async function refresh(clientId, soon = false) {
    const id = rulesId(clientId), old = (await store.get("rules", id))?.value; if (old && now() - old.tried < (soon ? SOON : HOUR)) return old;
    const at = now(); let next;
    try {
      const { rulesUrl } = await sites.site(clientId);
      if (!rulesUrl) next = { at, tried: at, current: null, versions: old?.versions ?? {} };
      else {
        const text = await load(rulesUrl), doc = parsed(text, clientId), s256 = sha256(text), known = { ...old?.versions };
        const add = (hash, d) => {
          // One number for two contents: nothing can rest on such a file (section 4).
          if (Object.entries(known).some(([h, v]) => h !== hash && v.doc.rules_version === d.rules_version)) throw new Error("the site changed its rules without another rules_version");
          known[hash] = { ...known[hash], doc: d, seen: at, ...(!known[hash] && old?.at !== undefined ? { absentAt: Math.floor(old.at / 1000) } : {}) };
        };
        add(s256, doc); delete known[s256].validUntil;
        for (const e of (doc.earlier ?? []).slice(0, 20)) {
          if (Date.parse(e.valid_until) < at - 40 * DAY) continue; // no case is that old
          try {
            if (!known[e.s256]) { const t = await load(e.url); if (sha256(t) !== e.s256) throw new Error("an earlier version of the rules is not the one that its hash names"); add(e.s256, parsed(t, clientId)); }
            known[e.s256] = { ...known[e.s256], seen: at, validUntil: Date.parse(e.valid_until) };
          } catch (x) { onError(x, "rules"); }
        }
        next = { at, tried: at, current: s256, versions: Object.fromEntries(Object.entries(known).filter(([, v]) => v.seen > at - KEEP).sort(([, a], [, b]) => b.seen - a.seen).slice(0, VERSIONS)) };
      }
    } catch (e) { onError(e, "rules"); next = { ...(old ?? { current: null, versions: {} }), tried: at, failed: true }; } // the last good copy serves
    for (let n = 0; n < 5; n++) {
      const held = await store.get("rules", id), o = { expiresAt: at + KEEP };
      if (held ? held.value.tried > at || await store.replace("rules", id, held.version, next, o) : await store.create("rules", id, next, o)) break;
    }
    return next;
  }
  const rulesOf = async clientId => (await store.get("rules", rulesId(clientId)))?.value;
  /** The rules in force that are about this action, for whoever is about to approve it: [text]. */
  async function about(clientId, tool) {
    const copy = await rulesOf(clientId), all = copy ? Object.values(copy.versions) : [];
    const live = all.filter(v => Date.parse(v.doc.valid_from) <= now() && !(v.validUntil <= now()) && (v.validUntil !== undefined || v.doc === copy.versions[copy.current]?.doc)).sort((a, b) => b.doc.rules_version - a.doc.rules_version)[0];
    return (live?.doc.rules ?? []).filter(r => r.tools.includes(tool)).map(r => r.text);
  }

  // --- the holds of a connection ------------------------------------------------------------------------------
  const inForce = k => k.state === "shown" && !k.over && k.claims.until * 1000 > now();
  /** They belong to the person that the site knows by this sub. Somebody else with the same agent does not inherit them. */
  const kept = async (id, c) => { const r = await store.get("hold", id); return r && { version: r.version, value: r.value.ownerId === c.ownerId && r.value.sub === c.sub ? r.value : null }; };
  const options = v => ({ group: v.ownerId, expiresAt: Math.max(0, ...Object.values(v.cases).map(k => k.at)) + CASE_DAYS * DAY });
  const young = k => k.at > now() - CASE_DAYS * DAY;

  /** One notice, with all that it takes to judge it. unchecked: something was out of reach, so it stops nothing and is looked at again. */
  async function judge(jws, c, cases) {
    const needs = needsOf(jws); if (!needs) return { state: "no_valid_reason" };
    const since = now(); let copy = await rulesOf(c.clientId); if (!copy?.versions[needs.s256]) copy = await refresh(c.clientId, true);
    const rules = copy.versions[needs.s256]; let keys = [];
    if (!rules && (copy.failed || copy.tried < since)) return { state: "unchecked" };
    if (!needs.delegated) try { keys = await sites.keys(await sites.site(c.clientId), needs.kid); } catch (e) { if (!e.expected) throw e; return { state: "unchecked" }; }
    let caseId; try { caseId = decodeJwt(jws).claims.case_id; } catch { /* judged below */ }
    const others = Object.values(cases).filter(k => k.claims), read = readNotice(jws, { clientId: c.clientId, issuer, sub: c.sub, keys, rules, now: now(), past: others.filter(k => k.claims.case_id !== caseId).map(k => k.claims), earlier: others.find(k => k.claims.case_id === caseId)?.claims });
    const key = (read.signer ? rules.doc.signers.find(s => s.id === read.signer.id).jwks.keys : keys).find(k => k.kid === needs.kid);
    return { ...read, ...(read.rule ? { exits: rules.doc.exit_tools } : {}), ...(read.claims && key ? { siteKey: publicPart(key) } : {}), ...(read.claims && rules?.doc.arbiter ? { arbiter: rules.doc.arbiter } : {}) };
  }

  /**
   * What the site says about holds: with a list of tools that was just read, or (listed false) in the answer to a call.
   * A list has all the holds in force, so one that is not there is over. Never throws: a hold that cannot be read stops nothing.
   */
  async function take(id, c, meta, listed = true) {
    try {
      const list = (v, max) => Array.isArray(v) ? v.slice(0, max) : [], notices = listed ? list(meta?.[HOLDS], EACH) : [meta?.[HELD]].filter(x => x !== undefined), decisions = listed ? list(meta?.[DECISIONS], EACH) : [];
      let old = await kept(id, c); if (!notices.length && !decisions.length && !old?.value) return {};
      const cases = Object.fromEntries(Object.entries(old?.value?.cases ?? {}).filter(([, k]) => young(k))), was = structuredClone(cases), there = new Set(); let last;
      for (const jws of notices) {
        const read = await judge(jws, c, cases); let named; try { named = decodeJwt(jws).claims.case_id; } catch { /* it names none */ }
        // The last list with a hold can arrive when its time has just run out.
        if (read.state === "no_valid_reason" && typeof named === "string" && Object.hasOwn(cases, named) && cases[named].claims?.until * 1000 <= now()) { there.add(named); continue; }
        // What cannot be checked has one place for all: a site does not fill the owner's page with it.
        const key = read.claims?.case_id ?? `? ${read.state}`, before = cases[key]; there.add(key); last = key;
        // A case that was shown keeps what was shown: a later notice that breaks a rule does not make it longer.
        if (before?.state === "shown" && read.state !== "shown") { if (read.state === "against_the_rules") cases[key] = { ...before, broken: read.why }; continue; }
        const { state, why, claims, rule, signer, exits, siteKey, arbiter } = read;
        cases[key] = { at: before?.at ?? now(), jws: String(jws).slice(0, 16 * 1024), state, why, claims, rule, signer, exits, siteKey, arbiter, over: before?.over, decision: before?.decision };
      }
      for (const jws of decisions) {
        let c1; try { c1 = decodeJwt(jws); } catch { continue; }
        const k = Object.hasOwn(cases, c1.claims.case_id) ? cases[c1.claims.case_id] : undefined; if (!k?.claims || k.decision) continue;
        let keys; try { keys = await sites.keys(await sites.site(c.clientId), c1.header.kid); } catch (e) { if (!e.expected) throw e; continue; }
        const d = readDecision(jws, { clientId: c.clientId, issuer, notice: k.claims, keys, arbiter: k.arbiter, now: now() });
        if (d) { k.decision = { by: d.by, outcome: d.outcome, reason: d.reason, at: d.iat * 1000, jws, key: publicPart((d.by === "field" ? keys : k.arbiter.jwks.keys).find(x => x.kid === c1.header.kid)) }; if (d.outcome === "lifted") k.over ??= now(); }
      }
      if (listed) for (const [key, k] of Object.entries(cases)) if (!there.has(key)) { if (k.state === "unchecked") delete cases[key]; else k.over ??= now(); }
      const all = Object.entries(cases).sort(([, a], [, b]) => b.at - a.at).slice(0, CASES), value = { ownerId: c.ownerId, sub: c.sub, host: c.host, handle: c.handle, clientId: c.clientId, connection: id, cases: Object.fromEntries(all) };
      if (!all.length && !old?.value) return {};
      if (!(old ? await store.replace("hold", id, old.version, value, options(value)) : await store.create("hold", id, value, options(value)))) {
        // Somebody else wrote meanwhile. What a list says is said again by the next one; the answer to a call is not.
        if (listed) return {}; return take(id, c, meta, listed);
      }
      // One event for one reading, and a few a day: a site does not ring the owner by making cases up.
      const news = all.filter(([key]) => !was[key]).map(([, k]) => k), k = news.find(inForce) ?? news[0];
      if (k && await limit(`hold:${id}`, 5, DAY)) await emit({ type: "hold", ownerId: c.ownerId, connectionId: id, state: k.state, ...(inForce(k) ? { until: new Date(k.claims.until * 1000).toISOString() } : {}) });
      return { fresh: all.some(([key, k]) => inForce(k) && !was[key]), held: listed ? undefined : { state: cases[last]?.state } };
    } catch (e) { onError(e, "field"); return {}; }
  }

  /** The hold that stops this action now: { until, caseId }, or undefined. */
  async function stops(id, c, tool) {
    const k = Object.values((await kept(id, c))?.value?.cases ?? {}).filter(x => inForce(x) && x.claims.tools?.includes(tool)).sort((a, b) => b.claims.until - a.claims.until)[0];
    return k && { until: k.claims.until * 1000, caseId: k.claims.case_id };
  }
  /** Is there a hold that may end early? Then the list of tools is read every hour, by the clock (section 6). */
  const waiting = async (id, c) => Object.values((await kept(id, c))?.value?.cases ?? {}).some(k => !k.over && (inForce(k) || k.state === "unchecked"));

  const shown = (k, v) => ({ host: v.host, handle: v.handle, connectionId: v.connection, state: k.state, on: inForce(k), why: k.why && AGAINST[k.why], broken: k.broken && AGAINST[k.broken], at: k.at, over: k.over, until: k.claims && k.claims.until * 1000, tools: k.claims?.tools ?? [], caseId: k.claims?.case_id,
    // What the site says of itself is shown only from a notice whose signature holds, and an address only from its rules file.
    rule: k.rule?.text, signer: k.signer, by: k.claims?.decided_by, confirmed: k.claims?.confirmed, exits: k.exits ?? [], exitUrl: k.rule && k.claims.exit_url, appealUrl: k.rule && k.claims.appeal_url, arbiter: k.arbiter && { name: k.arbiter.name, url: k.arbiter.url }, decision: k.decision && { by: k.decision.by, outcome: k.decision.outcome, reason: k.decision.reason } });
  const all = async ownerId => (await store.list("hold", ownerId, 200)).flatMap(({ value: v }) => Object.values(v.cases).filter(young).map(k => shown(k, v))).sort((a, b) => b.at - a.at);
  const page = async owner => respond.page(pages.holds(await all(owner.id)));
  /** For your software: identifiers, dates and closed values, no text of a site. */
  const list = async ownerId => (await all(ownerId)).map(({ connectionId, host, state, on, until, tools, caseId, decision }) => ({ connectionId, host, state, inForce: on, until: until && new Date(until).toISOString(), tools, caseId, decision: decision?.outcome, url: `${issuer}${path}/holds` }));
  const iso = t => t === undefined ? null : new Date(t).toISOString();
  /** For the export of a person: the cases of one record, with what was signed and the keys to check it. The number and the addresses are what it takes to object, or to leave, when this provider is gone. */
  const exported = v => Object.values(v.cases).filter(young).map(k => { const s = shown(k, v); return { connection: v.connection, site: v.clientId, address: v.handle, case_id: s.caseId ?? null, state: k.state, does_not_follow: s.why ?? s.broken ?? null, in_force: s.on, seen_at: iso(k.at), until: iso(s.until), over_since: iso(k.over), tools: s.tools,
    rule: s.rule ?? null, facts: k.claims?.facts ?? null, evidence: k.claims?.evidence ?? [], decided_by: s.by ?? null, confirmed: s.confirmed ?? null, appeal_url: s.appealUrl ?? null, exit_url: s.exitUrl ?? null, arbiter: k.arbiter ?? null, signed_for_the_site_by: k.signer ?? null, notice: k.jws, key: k.siteKey ?? null,
    decision: k.decision ? { by: k.decision.by, outcome: k.decision.outcome, reason: k.decision.reason, at: iso(k.decision.at), jws: k.decision.jws, key: k.decision.key ?? null } : null }; });
  const refuseHeld = h => refuse(409, `The site holds this action until ${date(h.until)}, or sooner if it lifts it. Nothing was sent. How to leave and how to object is on the page of holds.`);
  return { refresh, about, take, stops, waiting, page, list, exported, refuseHeld };
}
