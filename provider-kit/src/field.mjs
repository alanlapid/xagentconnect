// The rules and the holds of a site (proposal 0010; only with experimental.field): the copy of its rules file, the holds of
// each connection, and the owner's page. Only a hold that follows the site's own published rules stops an action from being
// offered. With any other one the owner is warned and may try. Nothing here tells the site anything.
import { decodeJwt, random, sha256, signingKeys, signJwt, thumbprint } from "./jose.mjs";
import { publicPart } from "./keys.mjs";
import { ownAddress, refuse } from "./sites.mjs";
import { isStorable } from "./store.mjs";
import { stable } from "./schema.mjs";
import { CASE_DAYS, CASE_FILE, caseEnd, DECISIONS, HELD, holdEnd, HOLDS, MAX_RULES, readRules, sharesKey } from "./field-rules.mjs";
import { AGAINST, needsOf, readDecision, readNotice } from "./hold-notice.mjs";
import { checkFile, fitFile } from "./case.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR, SOON = 60_000, KEEP = 120 * DAY, VERSIONS = 60, CASES = 60, EACH = 20;
/** For one reading of the rules of a site, whatever it answers: the time for all of it, and how many earlier versions. */
const READING = 15_000, EARLIER = 3;
/** What this provider sent is remembered for longer than a case is. Which facts were used up, for longer than that. */
const SENT = 60 * DAY, USED = 400 * DAY, MANY = 2000;
/** An approved action is kept for 30 days at least, and its call may leave until 15 minutes after the approval. */
const ACTIONS = 29 * DAY, MAX_CALL = 15 * 60_000;
const date = ms => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

export function createField({ path, store, now, issuer, keys, sites, fetch, connections, pages, respond, verify, emit, limit, onError }) {
  // --- the rules file of a site, one copy for everybody ------------------------------------------------------
  const rulesId = clientId => sha256(clientId), json = r => r.status === 200 && /^application\/json\b/i.test(r.headers.get("content-type") ?? "");
  const load = async (url, stop) => { const left = stop - now(); if (left <= 0) throw new Error("the rules of the site take too long"); const r = await fetch(url, { timeout: Math.min(5000, left), limit: MAX_RULES, headers: { accept: "application/json" } }); if (!json(r)) throw new Error("the site did not answer with its rules"); return r.text; };
  function parsed(text, clientId) {
    const { doc, problem } = readRules(text, clientId);
    if (problem ?? (isStorable(JSON.stringify(doc)) ? null : "it holds characters that cannot be shown")) throw new Error(`the rules of the site are not usable: ${problem ?? "it holds characters that cannot be shown"}`);
    return doc;
  }
  /**
   * Reads the rules again, by the clock: at most once an hour for each site, whatever its owners do. A version stays while a
   * case may need it, with what this provider saw of it: until when it counts, and the last time that it was looked for and
   * was not there. soon: a notice named rules that nobody here knows. wanted: the hash of those, which are read first.
   */
  async function refresh(clientId, { soon = false, wanted } = {}) {
    const id = rulesId(clientId), old = (await store.get("rules", id))?.value; if (old && now() - old.tried < (soon ? SOON : HOUR)) return old;
    const at = now(), stop = at + READING; let next;
    try {
      const { rulesUrl, metadata } = await sites.site(clientId);
      // Without a file nothing new can rest on what was in it.
      if (!rulesUrl) next = { at, tried: at, current: null, ...(old?.retired ? { retired: old.retired } : {}), versions: Object.fromEntries(Object.entries(old?.versions ?? {}).map(([h, v]) => [h, { ...v, validUntil: Math.min(v.validUntil ?? at, at) }])) };
      else {
        const text = await load(rulesUrl, stop), doc = parsed(text, clientId), s256 = sha256(text), known = { ...old?.versions }, missing = {};
        /** It was not there, or not the one that counts, at the last reading. changed: it takes the place of other rules, so it waits 7 days (section 4). */
        const appeared = (hash, d) => old?.at === undefined ? {} : { absentAt: Math.floor(old.at / 1000), changed: d.rules_version > 1 || Object.keys(old.versions).some(h => h !== hash) };
        const add = (hash, d, back) => {
          // One number for two contents: nothing can rest on such a file (section 4).
          if (Object.entries(known).some(([h, v]) => h !== hash && v.doc.rules_version === d.rules_version)) throw new Error("the site changed its rules without another rules_version");
          known[hash] = { ...known[hash], doc: d, seen: at, ...(!known[hash] || back ? appeared(hash, d) : {}) };
        };
        add(s256, doc, old?.current !== s256); delete known[s256].validUntil;
        const listed = (doc.earlier ?? []).filter(e => Date.parse(e.valid_until) >= at - 45 * DAY).sort((a, b) => (b.s256 === wanted) - (a.s256 === wanted) || b.rules_version - a.rules_version).slice(0, 20); let reads = 0; // no case is older
        for (const e of listed) {
          if (known[e.s256]) { known[e.s256] = { ...known[e.s256], seen: at }; continue; }
          // A few each time, and one that failed not again within the hour: a slow site must not hold up the work for others.
          if (reads >= EARLIER || now() >= stop || old?.missing?.[e.s256] > at - HOUR) { missing[e.s256] = old?.missing?.[e.s256] ?? 0; continue; }
          try { reads++; const t = await load(e.url, stop); if (sha256(t) !== e.s256) throw new Error("an earlier version of the rules is not the one that its hash names"); add(e.s256, parsed(t, clientId)); }
          catch (x) { onError(x, "rules"); missing[e.s256] = at; }
        }
        // Every version but the current one has an end, also one that the site leaves out: the moment from which a later one counts.
        const from = Date.parse(doc.valid_from);
        for (const [h, v] of Object.entries(known)) {
          if (h === s256 || v.validUntil <= at) continue; // what ended does not begin again
          const said = listed.find(e => e.s256 === h);
          known[h] = { ...v, validUntil: Math.min(said ? Date.parse(said.valid_until) : v.validUntil ?? Infinity, v.doc.rules_version < doc.rules_version ? from : at) };
        }
        const retired = await retiredOf(clientId, metadata, old?.retired ?? [], stop);
        next = { at, tried: at, current: s256, ...(retired.length ? { retired } : {}), ...(Object.keys(missing).length ? { missing } : {}), versions: Object.fromEntries(Object.entries(known).filter(([, v]) => v.seen > at - KEEP).sort(([, a], [, b]) => b.seen - a.seen).slice(0, VERSIONS)) };
      }
    } catch (e) { onError(e, "rules"); next = { ...(old ?? { current: null, versions: {} }), tried: at, failed: true }; } // the last good copy serves
    for (let n = 0; n < 5; n++) {
      const held = await store.get("rules", id), o = { expiresAt: at + KEEP };
      if (held ? held.value.tried > at || await store.replace("rules", id, held.version, next, o) : await store.create("rules", id, next, o)) break;
    }
    return next;
  }
  /** The keys that the site says it signed with before (0004, 6.1), added to those that it said before: no list makes one a stranger again. */
  async function retiredOf(clientId, metadata, known, stop) {
    const at = ownAddress(new URL(clientId), metadata.agent_retired_keys_url); if (!at) return known;
    try {
      const d = JSON.parse(await load(at, stop)); if (d?.client_id !== clientId || !Array.isArray(d.retired_keys)) throw new Error("the list of retired keys of the site is not usable");
      const all = [...signingKeys(d.retired_keys.slice(0, 50).map(r => r?.key)).map(publicPart), ...known]; return [...new Map(all.map(k => [thumbprint(k), k])).values()].slice(0, 100);
    } catch (e) { onError(e, "rules"); return known; }
  }
  const rulesOf = async clientId => (await store.get("rules", rulesId(clientId)))?.value;
  /** The rules in force now, or undefined. */
  async function inForceOf(clientId) {
    const copy = await rulesOf(clientId), all = copy ? Object.values(copy.versions) : [];
    return all.filter(v => Date.parse(v.doc.valid_from) <= now() && !(v.validUntil <= now()) && (v.validUntil !== undefined || v.doc === copy.versions[copy.current]?.doc)).sort((a, b) => b.doc.rules_version - a.doc.rules_version)[0]?.doc;
  }
  /** Those that are about this action, for whoever is about to approve it: [text]. */
  async function about(clientId, tool) {
    return ((await inForceOf(clientId))?.rules ?? []).filter(r => r.tools.includes(tool)).map(r => r.text);
  }

  // --- the holds of a connection ------------------------------------------------------------------------------
  const inForce = k => k.state === "shown" && !k.over && k.claims.until * 1000 > now();
  /** They belong to the person that the site knows by this sub. Somebody else with the same agent does not inherit them. */
  const kept = async (id, c) => { const r = await store.get("hold", id); return r && { version: r.version, value: r.value.ownerId === c.ownerId && r.value.sub === c.sub ? r.value : null }; };
  /**
   * Until when a case is kept: 30 days after the `until` of its notice, also if the hold ended sooner (section 8). It is the
   * same moment for the site and for the arbiter. Times that no rule allows do not keep a record for ever.
   */
  const keepUntil = k => (k.claims ? Math.max(k.at, Math.min(holdEnd(k.claims) * 1000, k.at + 15 * DAY)) : k.at) + CASE_DAYS * DAY;
  /** at: when the first of them goes. A connection that ended is read no more, so a clock takes it out (prune). */
  const options = v => { const ends = Object.values(v.cases).map(keepUntil); return { group: v.ownerId, expiresAt: Math.max(0, ...ends), ...(ends.length ? { at: Math.min(...ends) } : {}) }; };
  const young = k => keepUntil(k) > now();
  /** The decision that counts: the arbiter's before the site's (section 7.1). */
  const decisionsOf = k => k.decisions ?? (k.decision ? { [k.decision.by]: k.decision } : {}), decisionOf = k => decisionsOf(k).arbiter ?? decisionsOf(k).field;
  /** All the signed ones, also those that count for nothing because the same party signed the opposite. */
  const signedOf = k => [...Object.values(decisionsOf(k)), ...Object.values(k.opposed ?? {})], opposed = k => new Set(signedOf(k).map(d => d.outcome)).size > 1;

  // --- what is remembered so that a site cannot say what this provider knows to be false -----------------------
  /** Before a call leaves: which one, for what, and the hash of its body. A site counts calls in its facts (section 5.1). */
  async function sending({ ownerId, connection, approvalId, tool, args }, body) {
    const id = sha256(`${connection}\n${approvalId}`), at = now();
    for (let n = 0; n < 5; n++) {
      const held = await store.get("sent", id), v = held?.value ?? { connection, id: approvalId, tool, mark: sha256(stable([tool, args])), first: at, bodies: [] }, next = { ...v, last: at, bodies: [...new Set([...v.bodies, body])] }, o = { group: ownerId, expiresAt: v.first + SENT };
      if (held ? await store.replace("sent", id, held.version, next, o) : await store.create("sent", id, next, o)) return;
    }
    throw new Error("the record of a call is changing too often");
  }
  /**
   * The calls of this connection, since when this list has all of them, and since when there was a connection. An approved
   * action that left before the kit kept this list is found in the record of that action, so the list says where it begins.
   */
  async function sentOf(id, c) {
    const rows = await store.list("sent", c.ownerId, MANY), done = await store.list("proposal", c.ownerId, MANY), at = now(), oldest = l => l.length === MANY ? l.at(-1).value : undefined;
    const calls = rows.map(r => r.value).filter(v => v.connection === id), known = new Set(calls.map(v => v.id)), left = done.map(r => r.value).filter(p => p.connection === id && p.attempts > 0), before = left.filter(p => !known.has(p.approvalId)).map(p => p.approvedAt + MAX_CALL);
    const first = Math.min(at, ...calls.map(v => v.first)), looked = Math.max(at - ACTIONS, oldest(done)?.at ?? 0); // further back than the actions go, only the list itself can say that it was there
    return { calls, since: Math.max(at - SENT + DAY, oldest(rows)?.first ?? 0, Math.min(first, looked), ...before), began: Math.min(c.first ?? c.since, first, ...left.map(p => p.approvedAt)) };
  }
  /** The start of the last hold that stopped something here, in seconds. It outlives the cases: the same facts are never used twice. */
  async function lastUsed(id, c) { const v = (await store.get("hold-used", id))?.value; return v?.ownerId === c.ownerId && v.sub === c.sub ? v.iat : 0; }
  async function markUsed(id, c, iat) {
    for (let n = 0; n < 5; n++) {
      const held = await store.get("hold-used", id), mine = held?.value.ownerId === c.ownerId && held.value.sub === c.sub; if (mine && held.value.iat >= iat) return;
      const next = { ownerId: c.ownerId, sub: c.sub, iat }, o = { group: c.ownerId, expiresAt: now() + USED };
      if (held ? await store.replace("hold-used", id, held.version, next, o) : await store.create("hold-used", id, next, o)) return;
    }
  }

  /** Nobody judges a case of their own: neither this provider, nor a site that writes a key of its own, of now or of before, under the name of an arbiter (section 7.1). */
  const ownCase = (arbiter, ofSite) => arbiter.id === issuer || sharesKey(arbiter, [...ofSite, ...keys.jwks(), ...(keys.retired?.() ?? []).map(r => r.key)]);
  /**
   * One notice, with all that it takes to judge it. unchecked: something was out of reach, so it stops nothing and is looked at again.
   * since: when this reading began. used: see readNotice(). calls: a function to sentOf(), asked only if the notice counts calls.
   */
  async function judge(jws, c, cases, { since, used, calls }) {
    const needs = needsOf(jws); if (!needs) return { state: "no_valid_reason" };
    let copy = await rulesOf(c.clientId); if (!copy?.versions[needs.s256]) copy = await refresh(c.clientId, { soon: true, wanted: needs.s256 });
    const rules = copy.versions[needs.s256]; let keys = [];
    if (!rules && (copy.failed || copy.tried < since || copy.missing?.[needs.s256] !== undefined)) return { state: "unchecked" };
    let ofSite = []; try { const site = await sites.site(c.clientId); if (!needs.delegated) keys = await sites.keys(site, needs.kid); ofSite = needs.delegated ? signingKeys(site.held.keys ?? site.metadata.jwks?.keys) : keys; } catch (e) { if (!e.expected) throw e; if (!needs.delegated) return { state: "unchecked" }; }
    let caseId, kind; try { const { claims } = decodeJwt(jws); caseId = claims.case_id; kind = claims.facts?.kind; } catch { /* judged below */ }
    const others = Object.values(cases).filter(k => k.claims), mine = others.find(k => k.claims.case_id === caseId);
    const read = readNotice(jws, { clientId: c.clientId, issuer, sub: c.sub, keys, rules, now: now(), past: others.filter(k => k !== mine).map(k => k.claims), earlier: mine?.claims, used: mine?.state === "shown" ? 0 : used, sent: ["rate", "repeat"].includes(kind) ? await calls() : undefined });
    const key = (read.signer ? rules.doc.signers.find(s => s.id === read.signer.id).jwks.keys : keys).find(k => k.kid === needs.kid);
    // The addresses that a person is shown are those of the published rules, whatever the notice says.
    return { ...read, ...(read.rule ? { exits: rules.doc.exit_tools, pages: { exit: rules.doc.exit_url, appeal: rules.doc.appeal_url } } : {}), ...(read.claims && key ? { siteKey: publicPart(key) } : {}), ...(read.claims && rules?.doc.arbiter && !ownCase(rules.doc.arbiter, [...ofSite, ...(copy.retired ?? [])]) ? { arbiter: rules.doc.arbiter } : {}) };
  }

  /**
   * The pieces that a notice names and that this provider has too, kept for as long as the case (section 8). Only those, and
   * only what it can say itself: that it sent this call, or got this message or this receipt. One that is not here is not listed.
   */
  async function freeze(id, c, claims) {
    const out = [], LONG = 64 * 1024, near = t => t >= (claims.facts.from - 120) * 1000 && t <= (claims.facts.to + 120) * 1000; let done, size = 0; // a site writes its receipts: past 64 KB for one case, the hash is kept and the record of the action has the rest
    for (const e of claims.evidence) {
      if (e.kind === "call") { const v = (await store.get("sent", sha256(`${id}\n${e.id}`)))?.value; if (v?.bodies.includes(e.s256) && (near(v.first) || near(v.last))) out.push({ kind: "call", id: e.id, s256: e.s256, tool: v.tool, first: v.first, last: v.last }); }
      if (e.kind === "message") { const t = (await store.get("task", sha256(`${c.thread}\n${e.id}`)))?.value; if (t?.ownerId === c.ownerId && t.proof && t.content === e.s256) out.push({ kind: "message", id: e.id, s256: e.s256, jws: t.proof.jws, key: t.proof.key }); }
      if (e.kind === "receipt") { const p = (done ??= await store.list("proposal", c.ownerId, MANY)).find(r => r.value.connection === id && r.value.approvalId === e.id)?.value; if (p?.receipt?.jws && sha256(p.receipt.jws) === e.s256) out.push({ kind: "receipt", id: e.id, s256: e.s256, ...((size += p.receipt.jws.length) <= LONG ? { jws: p.receipt.jws, ...(p.receipt.siteKey ? { key: p.receipt.siteKey } : {}) } : {}) }); }
    }
    return out;
  }

  // --- decisions -------------------------------------------------------------------------------------------------
  /** An arbiter knows a case by its number and the pairwise sub: with both, and only then, its decision finds the record. */
  const caseIndex = claims => sha256(`${claims.case_id}\n${claims.sub}`);
  async function index(id, c, claims) {
    const key = caseIndex(claims), o = { group: c.ownerId, expiresAt: Math.min(caseEnd(claims) * 1000, now() + (15 + CASE_DAYS) * DAY) }, held = await store.get("case", key), value = { connection: id, ownerId: c.ownerId, until: claims.until };
    if (held ? held.value.connection === id && held.value.until < claims.until && !await store.replace("case", key, held.version, value, o) : !await store.create("case", key, value, o)) onError(new Error("the number of a case is in use"), "field");
  }
  /** The arbiter's key was taken out of the rules file since. A site must not undo a decision that way, so it still lifts. It upholds nothing. */
  async function takenOut(clientId, arbiter, key) { const copy = await rulesOf(clientId), a = copy?.versions[copy.current]?.doc.arbiter; return a?.id === arbiter.id && !a.jwks.keys.some(k => thumbprint(k) === thumbprint(key)); }
  /**
   * One signed decision about a case. One of each outcome is kept from each party: who upheld a hold may still lift it, and
   * nobody takes that back. Two opposed ones are both kept and both shown, and the one that lifts counts. Answers whether it is new.
   */
  async function decide(k, clientId, jws) {
    let t; try { t = decodeJwt(jws); } catch { return false; }
    const own = t.claims.iss === clientId, by = own ? "field" : "arbiter", first = decisionsOf(k)[by], same = d => d?.outcome === t.claims.outcome; if (same(first) || same(k.opposed?.[by])) return false;
    let keys = []; if (own) try { keys = await sites.keys(await sites.site(clientId), t.header.kid); } catch (e) { if (!e.expected) throw e; return false; }
    const d = readDecision(jws, { clientId, issuer, notice: k.claims, keys, arbiter: k.arbiter, now: now() }); if (!d) return false;
    const key = publicPart((own ? keys : k.arbiter.jwks.keys).find(x => x.kid === t.header.kid)), gone = !own && await takenOut(clientId, k.arbiter, key); if (gone && d.outcome === "upheld") return false;
    const next = { by, outcome: d.outcome, reason: d.reason, at: d.iat * 1000, until: d.until * 1000, jws, key, ...(gone ? { gone } : {}) };
    if (!first || d.outcome === "lifted") { k.decisions = { ...decisionsOf(k), [by]: next }; if (first) k.opposed = { ...k.opposed, [by]: first }; } else k.opposed = { ...k.opposed, [by]: next };
    delete k.decision; if (d.outcome === "lifted") k.over ??= now();
    return true;
  }
  /**
   * A decision that an arbiter brings by itself (section 7.2): true if it counts, also when it was here already. It needs no
   * connection, because a case outlives it. Whoever brings it learns nothing about why another one does not count.
   */
  async function deliver(jws) {
    let claims; try { ({ claims } = decodeJwt(jws)); } catch { return false; }
    if (typeof claims.case_id !== "string" || typeof claims.sub !== "string") return false;
    const at = (await store.get("case", caseIndex(claims)))?.value; if (!at) return false;
    for (let n = 0; n < 10; n++) {
      const held = await store.get("hold", at.connection), v = held?.value, k = v && v.ownerId === at.ownerId && v.sub === claims.sub && Object.hasOwn(v.cases, claims.case_id) ? v.cases[claims.case_id] : undefined;
      if (!k?.claims || !young(k) || claims.iss !== k.arbiter?.id) return false;
      // It is here already, or the arbiter signed the same again: it counts, and nothing changes.
      const same = signedOf(k).find(d => d.by === "arbiter" && d.outcome === claims.outcome); if (same) return same.jws === jws || !!readDecision(jws, { clientId: v.clientId, issuer, notice: k.claims, keys: [], arbiter: k.arbiter, now: now() });
      if (!await decide(k, v.clientId, jws)) return false;
      if (await store.replace("hold", at.connection, held.version, v, options(v))) { await emit({ type: "hold", ownerId: v.ownerId, connectionId: v.connection, state: k.state, decision: claims.outcome }); return true; }
    }
    throw new Error("the holds of a connection are changing too often");
  }

  // --- the file for the arbiter (section 8.1) ---------------------------------------------------------------------
  /** One case of this person: { v, k }. id: the connection and the number of the case, as the page writes them. */
  async function caseOf(ownerId, id) {
    const [connection, caseId] = String(id).split("."), v = (await store.get("hold", connection))?.value, k = v?.ownerId === ownerId && Object.hasOwn(v.cases, caseId) ? v.cases[caseId] : undefined;
    if (!k?.claims || !young(k)) throw refuse(404, "There is no such case."); if (!k.arbiter) throw refuse(409, "The site names no arbiter in its rules, so there is nobody to give a file to."); return { v, k };
  }
  /**
   * What this side gives the arbiter: the signed notice, the signed decisions, and the hashes of the pieces that it has. No
   * text of the person, no address of the agent, no arguments, and of a receipt only its hash, because it has names and values in it.
   * It is read here as the arbiter will read it. A file that an arbiter would refuse is not given to anybody.
   */
  async function fileOf({ k }) {
    const t = Math.floor(now() / 1000), jws = await signJwt(keys.current(), CASE_FILE, fitFile({ iss: issuer, aud: k.arbiter.id, iat: t, exp: caseEnd(k.claims), jti: random(16), case_id: k.claims.case_id, notice: k.jws, checked: { state: k.state, ...(k.why ? { why: k.why } : {}) },
      decisions: signedOf(k).map(d => d.jws), pieces: (k.pieces ?? []).map(({ kind, id, s256, jws }) => ({ kind, id, s256, ...(kind === "message" ? { jws } : {}) })) }));
    try { return checkFile(jws, { id: k.arbiter.id, field: { keys: k.siteKey ? [k.siteKey] : [] }, provider: { keys: keys.jwks(), retired: keys.retired?.() ?? [] }, now: now() }); }
    catch (e) { onError(e, "field"); throw refuse(409, "This provider cannot make a file that the arbiter could read, because of what the site signed or because the time of the case is over. Nothing was given to anybody. You can still object at the site."); }
  }
  const PURPOSE = "case file", binding = ({ k }, id) => [id, k.arbiter.id];
  async function filePage(owner, id) { const x = await caseOf(owner.id, id); return respond.page(pages.caseFile({ id, host: x.v.host, arbiter: x.k.arbiter, options: await verify.options(owner, PURPOSE, binding(x, id)) })); }
  /** Only the person decides that their side gives something, with the passkey. The kit sends it to nobody: they take it there. */
  async function file(owner, id, form) {
    const x = await caseOf(owner.id, id); if (form.get("decision") !== "approve") return respond.redirect(`${path}/holds`);
    await verify.check(owner, PURPOSE, binding(x, id), form.get("assertion")); return new Response(await fileOf(x), { headers: { "content-type": "application/jwt", "content-disposition": 'attachment; filename="case-file.jwt"', "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }

  /** What is kept: the holds that stopped something, all of them until their time is over, and a few of the others. */
  function room(cases) {
    const all = Object.entries(cases), rest = all.filter(([, k]) => k.state !== "shown").sort(([, a], [, b]) => b.at - a.at);
    return [...all.filter(([, k]) => k.state === "shown"), ...rest.slice(0, EACH)].sort(([, a], [, b]) => b.at - a.at);
  }
  /** No more than so many can stop something here in the time of a case. One more stops nothing: else the first would have to go, and the person could not object to it. */
  const full = cases => Object.values(cases).filter(k => k.state === "shown").length >= CASES;
  /** The cases of a record whose time is not over, and the start of the last hold that is not among them: its facts were used. */
  function pruned(v) {
    const all = Object.entries(v?.cases ?? {}), left = all.filter(([, k]) => young(k)), gone = all.filter(([, k]) => k.state === "shown" && !young(k)).map(([, k]) => k.claims.iat);
    return { cases: Object.fromEntries(left), used: Math.max(v?.used ?? 0, ...gone) };
  }
  /** By the clock: what is over goes, also if the connection ended or the site says nothing any more. Answers how many records it wrote. */
  async function tick() {
    let n = 0;
    for (const { id, value: v, version } of await store.due("hold", now(), 100)) { const { cases, used } = pruned(v), next = { ...v, cases, ...(used ? { used } : {}) }; if (await store.replace("hold", id, version, next, options(next))) n++; }
    return n;
  }

  /**
   * What the site says about holds: with a list of tools that was just read, or (listed false) in the answer to a call.
   * A list has all the holds in force, so one that is not there is over, if it was known before the list was asked for
   * (asked). Never throws: a hold that cannot be read stops nothing.
   */
  async function take(id, c, meta, { listed = true, asked = now() } = {}, tries = 0) {
    try {
      const list = (v, max) => Array.isArray(v) ? v.slice(0, max) : [], notices = listed ? list(meta?.[HOLDS], EACH) : [meta?.[HELD]].filter(x => x !== undefined), decisions = listed ? list(meta?.[DECISIONS], EACH) : [];
      const old = await kept(id, c); if (!notices.length && !decisions.length && !old?.value) return {};
      let { cases, used } = pruned(old?.value), last, sent; const was = structuredClone(cases), there = new Set(), since = now();
      if (!Object.values(cases).some(k => k.state === "shown")) used = Math.max(used, await lastUsed(id, c));
      for (const jws of notices) {
        let read = await judge(jws, c, cases, { since, used, calls: () => sent ??= sentOf(id, c) }), named; if (read.state === "shown" && cases[read.claims.case_id]?.state !== "shown" && full(cases)) read = { state: "unchecked" }; try { named = decodeJwt(jws).claims.case_id; } catch { /* it names none */ }
        // The last list with a hold can arrive when its time has just run out.
        if (read.state === "no_valid_reason" && typeof named === "string" && Object.hasOwn(cases, named) && cases[named].claims?.until * 1000 <= now()) { there.add(named); continue; }
        // What cannot be checked has one place for all: a site does not fill the owner's page with it.
        const key = read.claims?.case_id ?? `? ${read.state}`, before = cases[key]; there.add(key); last = key;
        // A case that was shown keeps what was shown: a later notice that breaks a rule does not make it longer.
        if (before?.state === "shown" && read.state !== "shown") { if (read.state === "against_the_rules") cases[key] = { ...before, broken: read.why }; continue; }
        const { state, why, claims, rule, signer, exits, pages, siteKey, arbiter } = read;
        cases[key] = { at: before?.at ?? now(), jws: String(jws).slice(0, 16 * 1024), state, why, claims, rule, signer, exits, pages, siteKey, arbiter, over: before?.over, decisions: before && decisionsOf(before), opposed: before?.opposed, pieces: before?.pieces && stable(before.claims.evidence) === stable(claims.evidence) ? before.pieces : (claims?.sub ? await freeze(id, c, claims) : undefined) };
      }
      for (const jws of decisions) {
        let c1; try { c1 = decodeJwt(jws); } catch { continue; }
        const k = Object.hasOwn(cases, c1.claims.case_id) ? cases[c1.claims.case_id] : undefined; if (!k?.claims) continue;
        await decide(k, c.clientId, jws);
      }
      // A list that was asked for before the hold was known here may have been written before it began: it ends nothing.
      if (listed) for (const [key, k] of Object.entries(cases)) if (!there.has(key)) { if (k.state === "unchecked") delete cases[key]; else if (k.at < asked) k.over ??= now(); }
      const all = room(cases), value = { ownerId: c.ownerId, sub: c.sub, host: c.host, handle: c.handle, clientId: c.clientId, connection: id, cases: Object.fromEntries(all), ...(used ? { used } : {}) };
      if (!all.length && !old?.value) return {};
      if (!(old ? await store.replace("hold", id, old.version, value, options(value)) : await store.create("hold", id, value, options(value)))) {
        // Somebody else wrote meanwhile: it is looked at again with what there is now.
        if (tries >= 5) throw new Error("the holds of a connection are changing too often"); return take(id, c, meta, { listed, asked }, tries + 1);
      }
      for (const [, k] of all) if (k.arbiter && k.claims?.sub) await index(id, c, k.claims);
      const news = all.filter(([key]) => !was[key]).map(([, k]) => k), k = news.find(inForce) ?? news[0], started = news.filter(k => k.state === "shown").map(k => k.claims.iat);
      if (started.length) await markUsed(id, c, Math.max(...started));
      // One event for one reading, and a few a day: a site does not ring the owner by making cases up.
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
    rule: k.rule?.text, signer: k.signer, by: k.claims?.decided_by, confirmed: k.claims?.confirmed, exits: k.exits ?? [], exitUrl: k.pages?.exit ?? (k.state === "shown" ? k.claims.exit_url : undefined), appealUrl: k.pages?.appeal ?? (k.state === "shown" ? k.claims.appeal_url : undefined), arbiter: k.arbiter && { name: k.arbiter.name, url: k.arbiter.url, interest: k.arbiter.interest }, fileId: k.arbiter && `${v.connection}.${k.claims.case_id}`, opposed: opposed(k), signed: signedOf(k).map(({ by, outcome, reason, at, gone }) => ({ by, outcome, reason, at, gone })), decision: decisionOf(k) && { by: decisionOf(k).by, outcome: decisionOf(k).outcome, reason: decisionOf(k).reason, gone: decisionOf(k).gone },
    // Only the site knows how many are open: the person may have done some without an agent.
    only: k.claims?.facts.kind === "quantity", objectUntil: k.claims && keepUntil(k) });
  const all = async ownerId => (await store.list("hold", ownerId, 200)).flatMap(({ value: v }) => Object.values(v.cases).filter(young).map(k => shown(k, v))).sort((a, b) => b.at - a.at);
  const page = async owner => respond.page(pages.holds(await all(owner.id)));
  /** For your software: identifiers, dates and closed values, no text of a site. */
  const list = async ownerId => (await all(ownerId)).map(({ connectionId, host, state, on, until, tools, caseId, decision, opposed }) => ({ connectionId, host, state, inForce: on, until: until && new Date(until).toISOString(), tools, caseId, decision: decision?.outcome, ...(opposed ? { opposed } : {}), url: `${issuer}${path}/holds` }));
  const signedDecision = d => d ? { by: d.by, outcome: d.outcome, reason: d.reason, at: iso(d.at), until: iso(d.until), jws: d.jws, key: d.key ?? null } : null;
  const iso = t => t === undefined ? null : new Date(t).toISOString();
  /** For the export of a person: the cases of one record, with what was signed and the keys to check it. The number and the addresses are what it takes to object, or to leave, when this provider is gone. */
  const exported = v => Object.values(v.cases).filter(young).map(k => { const s = shown(k, v); return { connection: v.connection, site: v.clientId, address: v.handle, case_id: s.caseId ?? null, state: k.state, does_not_follow: s.why ?? s.broken ?? null, in_force: s.on, seen_at: iso(k.at), until: iso(s.until), over_since: iso(k.over), tools: s.tools,
    rule: s.rule ?? null, facts: k.claims?.facts ?? null, evidence: k.claims?.evidence ?? [], decided_by: s.by ?? null, confirmed: s.confirmed ?? null, appeal_url: s.appealUrl ?? null, exit_url: s.exitUrl ?? null, arbiter: k.arbiter ?? null, signed_for_the_site_by: k.signer ?? null, notice: k.jws, key: k.siteKey ?? null,
    decision: signedDecision(decisionOf(k)), decisions: signedOf(k).map(signedDecision), opposed_decisions: opposed(k), pieces: (k.pieces ?? []).map(({ kind, id, s256, tool, first, last, jws, key }) => ({ kind, id, s256, ...(kind === "call" ? { tool, first_sent_at: iso(first), last_sent_at: iso(last) } : { signed: jws ?? null, site_key: key ?? null }) })) }; });
  const refuseHeld = h => refuse(409, `The site holds this action until ${date(h.until)}, or sooner if it lifts it. Nothing was sent. How to leave and how to object is on the page of holds.`);
  /** exit_tools of the rules in force (0016, section 5), or undefined while there are none to read. */
  const exits = async clientId => (await inForceOf(clientId))?.exit_tools;
  return { refresh, about, exits, take, tick, sending, stops, waiting, page, filePage, file, deliver, list, exported, refuseHeld };
}
