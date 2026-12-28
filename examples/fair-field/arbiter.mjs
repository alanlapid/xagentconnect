// A small arbiter for tests (proposal 0010, sections 7.2 to 8.3): it takes the files of both sides, shows a person what each
// piece is worth, and brings what that person decided, signed, to the site and to the provider. It never sees a text, a value
// or a name of the case, and no program decides here. Not production-safe: its cases are in memory, and one button signs in.
import http from "node:http";
import { createPrivateKey, sign } from "node:crypto";
import { decodeJwt, random, sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { canonical } from "../../provider-kit/src/i-json.mjs";
import { newKey, publicPart } from "../../provider-kit/src/keys.mjs";
import { fileProblem, readCase, signedFile, signedNotice, vouched } from "../../provider-kit/src/case.mjs";
import { AGAINST } from "../../provider-kit/src/hold-notice.mjs";
import { CASE_REQUEST, caseEnd, DECISION, holdEnd, line, MAX_FILE, MAX_RULES, readRules, rulesEnd } from "../../provider-kit/src/field-rules.mjs";
import { safeFetch } from "../../provider-kit/src/safe-fetch.mjs";
import { allowedClientId, metadataProblem, ownAddress } from "../../provider-kit/src/sites.mjs";
import { inert } from "../../site-kit/src/index.mjs";

/** How long the person has to give their side before anybody upholds, and how long a site has at most to answer a question, in milliseconds (section 8.2). */
export const TO_ANSWER = 72 * 3600_000, TO_GIVE = 24 * 3600_000;
/** How many files one network may bring in a while (section 8.3). Each one makes us ask other servers. */
export const FILES = 20, WHILE = 600_000;
/** The network of an address: an IPv4 address, or the first half of an IPv6 one. */
export function networkOf(ip = "") { const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (v4) return v4[1]; const [a, b] = ip.toLowerCase().split("%")[0].split("::"), head = a ? a.split(":") : [], tail = b ? b.split(":") : []; return [...head, ...(b === undefined ? [] : Array(Math.max(0, 8 - head.length - tail.length)).fill("0")), ...tail].slice(0, 4).map(x => x.replace(/^0+(?=.)/, "")).join(":"); }

/**
 * id: the https address that names it in the rules files. sites: the client_id of each site that named it: it asks no other
 * one for anything because of a file. fetch: safeFetch, or something like it.
 */
export function createArbiter({ id, name, url, interest, sites, key = newKey(), fetch = safeFetch, now = Date.now }) {
  const cases = new Map(), came = new Map(), signer = { kid: key.kid, sign: async b => sign("sha256", b, { key: createPrivateKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }) };
  /** later: nobody could say now, so the same file may be given again. gone: there is nothing at that address. */
  const ask_ = async (address, limit) => { let r; try { r = await fetch(address, { timeout: 5000, limit, headers: { accept: "application/json" } }); } catch (e) { throw Object.assign(new Error(e.message), { later: true }); } const gone = [404, 410].includes(r.status); if (r.status !== 200) throw Object.assign(new Error(`${address} answered ${r.status}`), gone ? { gone } : { later: true }); return r; };
  const get = (address, limit = 64 * 1024) => ask_(address, limit);
  /** What a side took away is not there: it does not keep anybody out. What is only out of reach is for later. */
  const published = (...a) => get(...a).catch(e => { if (e.gone) return undefined; throw e; });
  /** What is over is gone. Of a decision whose own end came before that of the case, what stays is that there was one, so that nobody gets an opposite one. */
  const tidy = () => { const over = t => t !== undefined && t * 1000 <= now(); for (const [k, c] of cases) { for (const [side, f] of c.files) if (over(f.until)) c.files.delete(side); if (!c.files.size) cases.delete(k); c.decisions = c.decisions.map(d => over(d.until) ? { outcome: d.outcome, starts: d.starts, over: true } : d); } };
  const listOf = async address => { if (!address) return []; try { return (await get(address)).json?.retired_keys ?? []; } catch { return []; } };

  /** What the site publishes of itself: its keys and the ones before. */
  async function keysOf(clientId) {
    const u = allowedClientId(clientId), r = await get(clientId, 5 * 1024), problem = u ? metadataProblem(clientId, r) : "its client_id is not one"; if (problem) throw new Error(problem);
    const m = r.json; return { u, rulesAt: ownAddress(u, m.agent_rules_url), keys: m.jwks_uri ? (await published(m.jwks_uri))?.json?.keys : m.jwks?.keys, retired: await listOf(ownAddress(u, m.agent_retired_keys_url)) };
  }
  /**
   * The same, and the rules with this hash. Of an address that it chose itself, never one of a file. arbiter: who its newest rules name. endOf: until when a version of the rules counted, as the newest say
   * (section 4). broken: there are no newest rules that can be read, so no hold can be upheld on what is left of them.
   */
  async function siteOf({ u, rulesAt: at, keys, retired }, clientId, s256) {
    const out = { broken: true, endOf: () => undefined, keys, retired }; if (!at) return out;
    const first = await published(at, MAX_RULES); if (!first) return out;
    const newest = first.json ?? {}, { doc } = readRules(first.text, clientId), more = { ...out, appealUrl: ownAddress(u, newest.appeal_url), ...(doc ? { broken: false, arbiter: doc.arbiter?.id, endOf: version => rulesEnd(doc, version) } : {}) }; if (sha256(first.text) === s256) return { ...more, rules: first.text };
    const e = (Array.isArray(newest.earlier) ? newest.earlier : []).find(x => x?.s256 === s256), old = e && ownAddress(u, e.url), text = old && (await published(old, MAX_RULES))?.text;
    return { ...more, ...(text && sha256(text) === s256 ? { rules: text } : {}) };
  }
  async function providerOf(issuer) {
    const u = new URL(issuer); if (u.protocol !== "https:" || u.origin !== issuer) throw new Error("that provider is not an https origin");
    const { json: m } = await get(`${issuer}/.well-known/openid-configuration`); if (m?.issuer !== issuer) throw new Error("that provider does not name itself so");
    return { keys: (await get(ownAddress(u, m.jwks_uri))).json?.keys, retired: await listOf(ownAddress(u, m.agent_retired_keys_url)), decisionsUrl: ownAddress(u, m.agent_decisions_url) };
  }
  const start = n => sha256(canonical([n.iat, n.rule, n.facts]));
  /**
   * What can be said of a file before its case is looked at. Its form and its dates come first, because they ask nobody. Then the
   * keys of the site, with them the signature of its own file, and only then its rules. What we ask the site for is the same
   * whether we have the case or not: it would see the difference.
   */
  async function examine(jws) {
    tidy(); const raw = String(jws).trim(); if (raw.length > MAX_FILE) throw new Error("The file is too large.");
    let t, c, n; try { t = decodeJwt(raw); c = t.claims; n = decodeJwt(c.notice).claims; } catch { throw new Error("That is not a file about a case."); }
    if (!sites.includes(n.iss)) throw new Error("That site did not name us in its rules."); if (n.aud === id) throw new Error("We do not decide a case of our own.");
    const bad = fileProblem(t), s = Math.floor(now() / 1000); if (bad) throw new Error(`${bad[0].toUpperCase()}${bad.slice(1)}.`);
    if (c.aud !== id) throw new Error("It is for another arbiter."); if (![n.iss, n.aud].includes(c.iss) || c.case_id !== n.case_id) throw new Error("Its notice is not one of this case and of whoever signed the file.");
    if (c.iat > s + 30 || c.iat < n.iat || c.exp !== caseEnd(n) || c.exp <= s) throw new Error("Its time is over, or its dates do not fit.");
    const side = c.iss === n.iss ? "field" : "provider", keys = await keysOf(n.iss); if (side === "field" && signedFile(raw, keys) !== "yes") throw new Error("Nobody can say that the site signed that file.");
    const site = await siteOf(keys, n.iss, n.rule?.s256); let asked; return { raw, c, n, k: sha256(JSON.stringify([n.iss, n.aud, n.sub, n.case_id])), side, site, provider: () => asked ??= providerOf(n.aud) };
  }
  /**
   * What the file is worth: what there is to keep of it, or it throws. If nobody can say that the site signed the notice, because its key
   * is not published any more, the person is heard all the same: the notice has to be as the site's own rules ask, those rules
   * have to name us, and then the hold can be lifted and not upheld. If the site does not publish those rules either, it is
   * enough that its newest ones name us.
   *
   * What is found out here about a file is kept with it, with the keys and the rules that it was found out with, and it is
   * never worked out again from what a side publishes later. Only what nobody could check is looked at again.
   *
   * known: a file of the case with this very notice, which was good when it came. Then it still is, for its place in the case. Whoever
   * sent the file is never told what this answers with known: it would say that somebody else was here before (section 8.3).
   */
  async function worth({ raw, c, n, side, site, provider: ask }, known) {
    const notes = [], refused = () => new Error("Nobody can say that the site signed that notice."), rules = site.rules ?? known?.rules;
    let signed = signedNotice(c.notice, { rules, field: site }), field = site, end = site.broken ? 0 : site.endOf(n.rule?.rules_version);
    if (signed !== "yes" && known) { signed = "yes"; ({ end } = known); if (side === "provider") ({ field } = known); }
    // The name of a key is only a hint, and the site can put another key under it. A provider that signs that it checked the notice when it came is heard as if the key was gone.
    if (signed === "no" && side === "provider" && vouched(c)) { signed = "unknown"; notes.push("ANOTHER KEY: the site publishes a key with the name of the one that signed this notice, and it is not that one. The provider says that it checked the notice when it came. Either the site put another key under that name, or the notice is not the site's."); }
    // The address of the provider came with the file, so the notice is looked at first.
    if (signed === "no" || (signed === "unknown" && !(side === "provider" && (rules === undefined ? site.arbiter : JSON.parse(rules).arbiter?.id) === id))) throw refused();
    // The site may have written the end of those rules after the person had the notice. It keeps nobody out: such a hold can only be lifted in any case.
    if (signed === "unknown") { if (end !== undefined && !site.broken && n.facts?.to * 1000 > end) notes.push("ENDED: the newest rules file of the site says that these rules had ended before the facts. It could write that afterwards."); end = undefined; }
    const provider = await ask(), mine = { file: raw, iat: c.iat, notice: c.notice, n, start: start(n), until: caseEnd(n), signed, rules, validUntil: end, field, provider, notes };
    const found = readCase([mine], { id, now: now() }); if (!found.read.length) throw new Error(found.problems[0]);
    if (signed === "unknown" && rules !== undefined && !found.notice.follows) throw refused();
    return { mine, found };
  }
  const knownOf = ({ k, c }) => [...cases.get(k)?.files.values() ?? []].find(f => f.signed === "yes" && f.notice === c.notice);
  /**
   * Gives a file its place in the case, and answers the key of the case. Nothing here waits, so of two files that arrive together both are there.
   *
   * Who can take what out of a case (section 8.2): each side has a place of its own, and only its own later file goes there. No
   * file takes out one of the other side, keeps it from coming in, or makes it go sooner. Two notices that the site signed and
   * that say different things are both kept, against the site. What is decided stays, and does not go sooner.
   */
  function place({ c, n, k, side, site }, { mine, found }) {
    const { signed, rules } = mine;
    const x = cases.get(k) ?? { files: new Map(), signed: [], decisions: [] }, own = mine.start, held = x.files.get(side), last = x.decisions.at(-1), kept = text => Object.assign(new Error(text), { counts: true }), other = more => kept(`There is a case with that number here, and its notice says something else.${more ?? ""}`);
    // What the site signed stays signed. Two that say different things are all that there is to know: a third one adds nothing.
    const remember = f => { if (f.signed === "yes" && x.signed.length < 2 && !x.signed.includes(f.start)) x.signed.push(f.start); };
    // What nobody could check until now may be good with what the site publishes today. The text of rules is known by its hash, so it is the same for every file.
    for (const f of x.files.values()) { if (rules !== undefined && f.n.rule.s256 === n.rule.s256) f.rules ??= rules; if (f.signed === "unknown" && signedNotice(f.notice, { rules: f.rules, field: site }) === "yes") Object.assign(f, { signed: "yes", notes: [], validUntil: site.broken ? 0 : site.endOf(f.n.rule.rules_version) }); remember(f); }
    // An older file does not push out a newer one, unless nobody can check the notice of that one and the site did sign this one.
    // A side does not take back what it gave. Only a notice that nobody can check gives way, to one of the same side that the site did sign.
    if (held && held.start !== own && (signed !== "yes" || x.signed.includes(held.start))) throw other();
    if (held && held.start === own && c.iat < held.iat && !(held.signed === "unknown" && signed === "yes")) throw kept("There is a newer file of the same side here.");
    if (held && signed === "unknown" && x.signed.length && !x.signed.includes(own)) throw other(" Yours is kept beside it, and nobody can check it.");
    // Once a hold is lifted, nothing that the site says of it matters any more, unless nobody could tell that it was about a notice of the site. The person can always come.
    if (side === "field" && last?.outcome === "lifted" && !last.starts.includes(own) && last.starts.some(s => x.signed.includes(s))) throw other();
    if (side === "field" && x.signed.length === 2 && !x.signed.includes(own)) throw other(" The site signed two of them already.");
    // A later notice of the site does not keep the case for longer than the one that the person has. Only a second person makes a hold longer.
    const theirs = x.files.get("provider"); if (side === "field" && theirs?.signed === "yes" && !(theirs.start === own && n.confirmed)) mine.until = Math.min(mine.until, Math.max(theirs.until, held?.until ?? 0)); // what it had already stays: the same file may come again
    if (held && last && mine.until < held.until) throw kept("This case is decided, and no file makes it go sooner.");
    x.files.set(side, mine); remember(mine);
    // The person was heard, or the time to come begins: with the first file in which the site says that they objected and that it answered no after that (section 8.2). Who did not object was told nothing.
    const no = found.decisions.find(d => d.by === "field" && d.outcome === "upheld" && c.appealed_at >= n.iat && c.appealed_at <= d.at); if (side === "provider") x.heard = true; else if (no) x.from ??= Math.max(now(), no.at * 1000);
    // Where a decision goes: the address that a side publishes now, or the one before if it took it away.
    x.to = { site: site.appealUrl ?? x.to?.site, provider: mine.provider.decisionsUrl ?? x.to?.provider };
    cases.set(k, x); return k;
  }
  /** Takes the file of one side, and answers the key of its case. This is for in here: it says things of the case. receive() is for who sent it. */
  async function take(jws) { const f = await examine(jws); return place(f, await worth(f, knownOf(f))); }
  const at = ms => new Date(ms).toISOString();
  /** Until when nobody upholds, because the person was not heard: a time, Infinity if they were never told that they can come, or 0. */
  const waits = c => c.heard ? 0 : c.from === undefined ? Infinity : now() < c.from + TO_ANSWER ? c.from + TO_ANSWER : 0;
  /** What the files of a case are worth together. A notice that nobody can check is set aside if the site signed another one: it is told, and weighs nothing. */
  function look(c) {
    const all = [...c.files.entries()], sure = all.filter(([, f]) => f.signed === "yes" || c.signed.includes(f.start)), counted = sure.length ? sure : all;
    const found = readCase(counted.map(([, f]) => f), { id, twice: c.signed.length > 1, now: now() });
    // What the provider found about a notice that is set aside weighs nothing here, and whoever decides reads it all the same.
    const said = f => { const v = decodeJwt(f.file).claims.checked; return v ? ` The provider says what it found when it got that one: ${v.state}${v.why ? ` (${AGAINST[v.why]})` : ""}.` : ""; };
    const aside = all.filter(x => !counted.includes(x)).map(([side, f]) => `The file of ${side === "field" ? "the site" : "the provider"} has another notice with this number. Nobody can say that the site signed it, so it does not count. If the site took a key away without saying so, that is its fault and not the person's.${said(f)}`);
    const wait = waits(c), notes = [...all.flatMap(([, f]) => f.notes), ...(wait ? [`THE PERSON HAS NOT BEEN HEARD. ${wait === Infinity ? "The site does not show that they objected and that it answered, so nobody told them that they can come here. Do not uphold it without their file." : `They can still give their side until ${at(wait)}. Before that it cannot be upheld.`}`] : []), ...(sure.length || c.decisions.length ? [] : [`BEFORE YOU LIFT IT, ask the site for its file: nobody can say that this notice is the site's, and a hold that was lifted does not come back. ${!c.asked ? "Nobody asked yet." : `Asked ${at(c.asked.at)}: ${c.asked.said}.${c.asked.said === "taken" ? ` Wait for it until ${at(c.asked.until)}.` : " There is nothing to wait for."}`}`])];
    return { ...found, problems: [...found.problems, ...aside], lines: [...aside.map(t => `SET ASIDE: ${t}`), ...notes, ...found.lines] };
  }
  /** May this network bring one more now? */
  const room = network => { const t = now(); for (const [k, v] of came) if (v.until <= t) came.delete(k); const v = came.get(network) ?? { count: 0, until: t + WHILE }; came.set(network, v); return ++v.count <= FILES; };
  /**
   * After the answer, whatever it was: only here does anybody look whether there is a case, so neither the time nor what we ask says so.
   * alone: what the file is worth by itself, or { error }. Its notice may be good here all the same, because it was when it came with
   * another file. Nobody is asked for that.
   */
  async function settle(f, alone) {
    const known = knownOf(f); if (!known) return alone.error ? undefined : place(f, alone);
    return place(f, await worth(alone.error ? { ...f, provider: async () => known.provider } : f, known));
  }
  /**
   * What to answer to a file that somebody brings (section 8.3): { status, why }. 202 if it counts by itself, 400 if it does not,
   * 503 if nobody can say now, 429 if too many came from that network. It is worked out as if there was no case here, so it says nothing of one.
   */
  async function hear(jws, network = "") {
    if (Buffer.byteLength(String(jws)) > MAX_FILE) return { status: 413, why: "The file is too large." };
    if (!room(network)) return { status: 429, why: "Too many files came from your network. Try again in ten minutes." };
    try {
      const f = await examine(jws), alone = await worth(f).catch(error => ({ error })); if (!alone.error?.later) setImmediate(() => settle(f, alone).catch(() => {}));
      if (alone.error) throw alone.error; return { status: 202 };
    } catch (e) { return { status: e.later ? 503 : 400, why: e.message }; }
  }
  const receive = async (...a) => (await hear(...a)).status;
  const caseOf = k => { tidy(); const c = cases.get(k); if (!c) throw new Error("There is no such case here."); return c; };
  const post = async (address, body) => { if (!address) return "it takes none"; try { const r = await fetch(address, { method: "POST", timeout: 5000, limit: 1024, headers: { "content-type": "application/jwt" }, body }); return r.status === 202 ? "taken" : `answered ${r.status}`; } catch { return "out of reach"; } };
  /** Asks the site for its file (section 8.3), where the decisions go. A person of the site gives it, or nobody does. */
  async function ask(k) {
    const c = caseOf(k), [{ n }] = [...c.files.values()], jws = await signJwt(signer, CASE_REQUEST, { iss: id, aud: n.iss, iat: Math.floor(now() / 1000), jti: random(16), case_id: n.case_id });
    const said = await post(c.to.site, jws); if (c.asked?.said === "taken") return said;
    // The wait does not use up a short hold: it is a quarter of the time that is left of it, at most. One that is over stops nobody.
    const at = now(), left = Math.min(...[...c.files.values()].map(f => holdEnd(f.n))) * 1000 - at; c.asked = { at, said, until: at + (left > 0 ? Math.min(TO_GIVE, left / 4) : TO_GIVE) }; return said;
  }
  /** Brings a decision to both sides, to the addresses that they publish. Answers what each one said. It may be done again. */
  async function send(k) {
    const c = caseOf(k), d = c.decisions.at(-1); if (!d) throw new Error("Nothing is decided yet."); if (d.over) throw new Error("That decision is over.");
    return d.sent = { site: await post(c.to.site, d.jws), provider: await post(c.to.provider, d.jws) };
  }
  /** A second look can only lift, and only if the first one did not, or if a notice came since that it was not about. */
  const open = (c, outcome) => { const last = c.decisions.at(-1); if (last && !(outcome === "lifted" && (last.outcome === "upheld" || [...c.files.values()].some(f => !last.starts.includes(f.start))))) throw new Error("This case is decided. A second look can only lift the hold."); };
  /** by: the person who decides. Nobody can tell a person from a program that uses their session, so give it to no program. */
  async function decide(by, k, { outcome, reason }) {
    if (typeof by !== "string" || !by) throw new Error("Only a signed-in person decides."); const c = caseOf(k), found = look(c);
    if (!["upheld", "lifted"].includes(outcome) || !line(reason, 200)) throw new Error("Lift it or not, with a reason of one line and at most 200 characters.");
    open(c, outcome);
    if (outcome === "upheld" && !found.mayUphold) throw new Error("What there is does not carry this hold: nothing that somebody else can check, or a notice that does not hold. It can only be lifted.");
    if (outcome === "upheld" && waits(c)) throw new Error("The person has not been heard, and has not had 72 hours to come. Until then it can only be lifted.");
    // Its end fits every notice that is here. Two that say different things may have none in common: without it, each side reads the end of its own (section 7.1).
    const all = [...c.files.values()], [{ n }] = all, starts = all.map(f => f.start), end = Math.min(...all.map(f => f.until)), fits = all.every(f => end >= holdEnd(f.n));
    const jws = await signJwt(signer, DECISION, { iss: id, aud: n.aud, sub: n.sub, iat: Math.floor(now() / 1000), jti: random(16), case_id: n.case_id, outcome, reason, decided_by: "person", ...(fits ? { until: end } : {}) });
    open(c, outcome); // somebody else may have decided while this one was signed
    c.decisions.push({ outcome, reason, by, jws, starts, ...(fits ? { until: end } : {}) }); return { jws, sent: await send(k) };
  }
  const may = outcome => k => { try { open(caseOf(k), outcome); return true; } catch { return false; } }, mayLift = may("lifted"), mayUphold = k => may("upheld")(k) && !waits(caseOf(k)) && look(caseOf(k)).mayUphold;
  return { id, entry: { id, name, url, files_url: `${id}/files`, ...(interest ? { interest } : {}), jwks: { keys: [publicPart(key)] } }, take, hear, receive, ask, look: k => look(caseOf(k)), decide, send, mayLift, mayUphold, decided: k => caseOf(k).decisions.filter(d => !d.over), list: () => { tidy(); return [...cases.keys()]; }, signer };
}

/** The arbiter with its pages on this machine. origins: { origin on the wire: where it is here }. */
export async function startArbiter({ port = 5000, id = "https://arbiter.example", origins, sites, now = Date.now, name = "Example Arbiter", interest = "None. It is a test.", key } = {}) {
  const server = http.createServer(); await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done)); const browserOrigin = `http://localhost:${server.address().port}`;
  const local = async (url, init = {}) => { const u = new URL(url), to = origins[u.origin]; if (!to) throw new Error(`${u.origin} is not on this machine`); const { timeout, limit, ...rest } = init, r = await globalThis.fetch(new URL(to).origin + u.pathname + u.search, { redirect: "manual", signal: AbortSignal.timeout(timeout ?? 5000), ...rest }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json }; };
  const arbiter = createArbiter({ id, name, url: `${id}/`, interest, sites, now, key, fetch: local });
  const say = (res, title, body) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${inert(title)}</title><h1>${inert(title)}</h1>${body}</html>`);
  const who = req => /(?:^|; )arbiter=(\w+)/.exec(req.headers.cookie ?? "")?.[1], button = (action, label) => `<form method="post" action="${action}"><button>${label}</button></form>`;
  const form = async req => { if (req.headers.origin !== browserOrigin) throw new Error("Another site sent this form."); let t = ""; for await (const c of req) if ((t += c).length > MAX_FILE + 1024) throw new Error("The file is too large."); return new URLSearchParams(t); };
  server.on("request", async (req, res) => { try {
    const u = new URL(req.url, id), k = u.searchParams.get("case") ?? "", back = to => res.writeHead(303, { location: to }).end();
    if (u.pathname === "/files") {
      const answer = (status, more = {}) => res.writeHead(status, { "content-type": "application/json", ...more }).end(status === 400 ? '{"error":"invalid_request"}' : "");
      if (req.method !== "POST") return answer(405, { allow: "POST" }); if (!/^application\/jwt\b/i.test(req.headers["content-type"] ?? "")) return answer(415);
      let t = ""; for await (const c of req) if ((t += c).length > MAX_FILE) return answer(413, { connection: "close" });
      const status = await arbiter.receive(t, networkOf(req.socket.remoteAddress)); return answer(status, [429, 503].includes(status) ? { "retry-after": "600" } : {});
    }
    if (req.method === "POST") {
      const f = await form(req);
      if (u.pathname === "/give") { const { status, why } = await arbiter.hear(f.get("file") ?? "", networkOf(req.socket.remoteAddress)); if (status !== 202) { res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }); return res.end(why); } return say(res, "We have it", "<p>A person looks at it. The answer goes to the site and to your provider.</p>"); }
      if (u.pathname === "/enter") return res.writeHead(303, { location: "/cases", "set-cookie": "arbiter=noa; HttpOnly; SameSite=Lax; Path=/" }).end();
      if (!who(req)) throw new Error("Only a signed-in person decides.");
      if (u.pathname === "/decide") { await arbiter.decide(who(req), k, { outcome: f.get("outcome"), reason: f.get("reason") }); return back(`/case?case=${k}`); }
      if (u.pathname === "/ask") { await arbiter.ask(k); return back(`/case?case=${k}`); }
      if (u.pathname === "/send") { await arbiter.send(k); return back(`/case?case=${k}`); }
    }
    if (u.pathname === "/") return say(res, name, `<p>You asked a site to lift a hold, and it said no. Give us the file that your provider made for you. It has numbers and hashes, not what you said or did.</p><form method="post" action="/give"><p><label>The file<br><textarea name="file" required rows="8" cols="60"></textarea></label></p><button>Give it</button></form><p>Our interest in these cases: ${inert(interest)}</p><p><a href="/cases">For our team</a></p>`);
    if (!who(req)) return say(res, "Our team", button("/enter", "I work here"));
    if (u.pathname === "/cases") return say(res, "Cases", arbiter.list().map(c => `<p><a href="/case?case=${c}">${inert(arbiter.look(c).caseId)}</a></p>`).join("") || "<p>None.</p>");
    if (u.pathname === "/case") {
      const x = arbiter.look(k), done = arbiter.decided(k);
      return say(res, "A case", `<pre>${inert(x.lines.join("\n"))}</pre>${done.map(d => `<p>Decided by ${inert(d.by)}: ${d.outcome}. The site: ${inert(d.sent?.site)}. The provider: ${inert(d.sent?.provider)}.</p>`).join("")}${done.length ? button(`/send?case=${k}`, "Bring it again") : ""}${x.read.includes("field") ? "" : button(`/ask?case=${k}`, "Ask the site for its file")}${!arbiter.mayLift(k) ? "" : `<form method="post" action="/decide?case=${k}"><label>Reason <input name="reason" required maxlength="200"></label><button name="outcome" value="lifted">Lift the hold</button>${done.length ? "" : arbiter.mayUphold(k) ? '<button name="outcome" value="upheld">Do not lift it</button>' : "<p>It can only be lifted now: see above why.</p>"}</form>`}`);
    }
    res.writeHead(404).end();
  } catch (e) { if (!res.headersSent) res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); res.end(e.message); } });
  return { arbiter, browserOrigin, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
