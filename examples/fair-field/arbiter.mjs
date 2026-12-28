// A small arbiter for tests (proposal 0010, sections 7.2 and 8): it takes the files of both sides, shows a person what each
// piece is worth, and brings what that person decided, signed, to the site and to the provider. It never sees a text, a value
// or a name of the case, and no program decides here. Not production-safe: its cases are in memory, and one button signs in.
import http from "node:http";
import { createPrivateKey, sign } from "node:crypto";
import { decodeJwt, random, sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { canonical } from "../../provider-kit/src/i-json.mjs";
import { newKey, publicPart } from "../../provider-kit/src/keys.mjs";
import { readCase, signedNotice } from "../../provider-kit/src/case.mjs";
import { caseEnd, DECISION, holdEnd, line, MAX_FILE, MAX_RULES, readRules, rulesEnd } from "../../provider-kit/src/field-rules.mjs";
import { safeFetch } from "../../provider-kit/src/safe-fetch.mjs";
import { allowedClientId, metadataProblem, ownAddress } from "../../provider-kit/src/sites.mjs";
import { inert } from "../../site-kit/src/index.mjs";

/**
 * id: the https address that names it in the rules files. sites: the client_id of each site that named it: it asks no other
 * one for anything because of a file. fetch: safeFetch, or something like it.
 */
export function createArbiter({ id, name, url, interest, sites, key = newKey(), fetch = safeFetch, now = Date.now }) {
  const cases = new Map(), signer = { kid: key.kid, sign: async b => sign("sha256", b, { key: createPrivateKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }) };
  const get = async (address, limit = 64 * 1024) => { const r = await fetch(address, { timeout: 5000, limit, headers: { accept: "application/json" } }); if (r.status !== 200) throw Object.assign(new Error(`${address} answered ${r.status}`), { gone: [404, 410].includes(r.status) }); return r; };
  /** What a side took away is not there: it does not keep anybody out. What is only out of reach is for later. */
  const published = (...a) => get(...a).catch(e => { if (e.gone) return undefined; throw e; });
  const tidy = () => { for (const [k, c] of cases) { for (const [side, f] of c.files) if (f.until * 1000 <= now()) c.files.delete(side); if (!c.files.size) cases.delete(k); } }; // what is over is gone
  const listOf = async address => { if (!address) return []; try { return (await get(address)).json?.retired_keys ?? []; } catch { return []; } };

  /**
   * What the site publishes: its keys, the ones before, and the rules with this hash. Of an address that it chose itself, never
   * one of a file. arbiter: who its newest rules name. endOf: until when a version of the rules counted, as the newest say
   * (section 4). broken: there are no newest rules that can be read, so no hold can be upheld on what is left of them.
   */
  async function siteOf(clientId, s256) {
    const u = allowedClientId(clientId), r = await fetch(clientId, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } }), problem = u ? metadataProblem(clientId, r) : "its client_id is not one"; if (problem) throw new Error(problem);
    const m = r.json, out = { broken: true, endOf: () => undefined, keys: m.jwks_uri ? (await published(m.jwks_uri))?.json?.keys : m.jwks?.keys, retired: await listOf(ownAddress(u, m.agent_retired_keys_url)) }, at = ownAddress(u, m.agent_rules_url); if (!at) return out;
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
  const start = n => canonical([n.iat, n.rule, n.facts]);
  /**
   * Takes the file of one side. Answers the key of its case. What either side publishes is read again each time. If nobody can
   * say that the site signed the notice, because its key is not published any more, the person is heard all the same: the
   * notice has to be as the site's own rules ask, those rules have to name us, and then the hold can be lifted and not upheld.
   * If the site does not publish those rules either, it is enough that its newest ones name us.
   *
   * Who can take what out of a case (section 8.2): each side has a place of its own, and only its own later file goes there. No
   * file takes out one of the other side, keeps it from coming in, or makes it go sooner. Two notices that the site signed and
   * that say different things are both kept, against the site. What is decided stays, and does not go sooner.
   */
  async function take(jws) {
    tidy(); const raw = String(jws).trim(); if (raw.length > MAX_FILE) throw new Error("The file is too large.");
    let c, n; try { c = decodeJwt(raw).claims; n = decodeJwt(c.notice).claims; } catch { throw new Error("That is not a file about a case."); }
    if (!sites.includes(n.iss)) throw new Error("That site did not name us in its rules."); if (n.aud === id) throw new Error("We do not decide a case of our own.");
    const k = sha256(JSON.stringify([n.iss, n.aud, n.sub, n.case_id])), side = c.iss === n.iss ? "field" : "provider", site = await siteOf(n.iss, n.rule?.s256), says = signedNotice(c.notice, { rules: site.rules, field: site });
    const refused = () => new Error("Nobody can say that the site signed that notice.");
    // The address of the provider came with the file, so the notice is looked at first.
    if (says === "no" || (says === "unknown" && !(side === "provider" && (site.rules === undefined ? site.arbiter : JSON.parse(site.rules).arbiter?.id) === id))) throw refused();
    const provider = await providerOf(n.aud), found = readCase([raw], { id, rules: site.rules, validUntil: site.endOf(n.rule.rules_version), field: site, provider, now: now() }); if (!found.read.length) throw new Error(found.problems[0]);
    if (says === "unknown" && site.rules !== undefined && !found.notice.follows) throw refused();

    // From here on nothing waits, so of two files that arrive together both are there.
    const x = cases.get(k) ?? { files: new Map(), texts: new Map(), signed: new Set(), decisions: [] }, own = start(n), until = caseEnd(n), held = x.files.get(side), last = x.decisions.at(-1), other = more => new Error(`There is a case with that number here, and its notice says something else.${more ?? ""}`);
    // A side does not take back what it gave. Only a notice that nobody can check gives way, to one of the same side that the site did sign.
    if (held && held.start !== own && (says !== "yes" || x.signed.has(held.start))) throw other();
    if (held && says === "unknown" && x.signed.size && !x.signed.has(own)) throw other(" Yours is kept beside it, and nobody can check it.");
    // Once a hold is lifted, nothing that the site says of it matters any more. The person can always come.
    if (side === "field" && last?.outcome === "lifted" && !last.starts.includes(own)) throw other();
    if (held && last && until < held.until) throw new Error("This case is decided, and no file makes it go sooner.");
    x.files.set(side, { raw, n, start: own, until }); Object.assign(x, { site, provider }); if (site.rules !== undefined) x.texts.set(n.rule.s256, site.rules);
    // What the site signed once stays so, also if it takes its key away afterwards, or if the file goes at its end.
    for (const f of x.files.values()) if (signedNotice(decodeJwt(f.raw).claims.notice, { rules: x.texts.get(f.n.rule.s256), field: site }) === "yes") x.signed.add(f.start);
    cases.set(k, x); return k;
  }
  /** What the files of a case are worth together. A notice that nobody can check is set aside if the site signed another one: it is told, and weighs nothing. */
  function look(c) {
    const all = [...c.files.entries()], sure = all.filter(([, f]) => c.signed.has(f.start)), counted = sure.length ? sure : all, [, f] = counted.find(([side]) => side === "provider") ?? counted[0];
    const found = readCase(counted.map(([, { raw }]) => raw), { id, rules: c.texts.get(f.n.rule.s256), validUntil: c.site.broken ? 0 : c.site.endOf(f.n.rule.rules_version), field: c.site, provider: c.provider, twice: c.signed.size > 1, now: now() });
    const aside = all.filter(x => !counted.includes(x)).map(([side]) => `The file of ${side === "field" ? "the site" : "the provider"} has another notice with this number. Nobody can say that the site signed it, so it does not count. If the site took a key away without saying so, that is its fault and not the person's.`);
    return { ...found, problems: [...found.problems, ...aside], lines: [...aside.map(t => `SET ASIDE: ${t}`), ...found.lines] };
  }
  const caseOf = k => { tidy(); const c = cases.get(k); if (!c) throw new Error("There is no such case here."); return c; };
  /** Brings a decision to both sides, to the addresses that they publish. Answers what each one said. It may be done again. */
  async function send(k) {
    const c = caseOf(k), d = c.decisions.at(-1); if (!d) throw new Error("Nothing is decided yet.");
    const to = async address => { if (!address) return "it takes none"; try { const r = await fetch(address, { method: "POST", timeout: 5000, limit: 1024, headers: { "content-type": "application/jwt" }, body: d.jws }); return r.status === 202 ? "taken" : `answered ${r.status}`; } catch { return "out of reach"; } };
    return d.sent = { site: await to(c.site.appealUrl), provider: await to(c.provider.decisionsUrl) };
  }
  /** A second look can only lift, and only if the first one did not, or if a notice came since that it was not about. */
  const open = (c, outcome) => { const last = c.decisions.at(-1); if (last && !(outcome === "lifted" && (last.outcome === "upheld" || [...c.files.values()].some(f => !last.starts.includes(f.start))))) throw new Error("This case is decided. A second look can only lift the hold."); };
  /** by: the person who decides. Nobody can tell a person from a program that uses their session, so give it to no program. */
  async function decide(by, k, { outcome, reason }) {
    if (typeof by !== "string" || !by) throw new Error("Only a signed-in person decides."); const c = caseOf(k), found = look(c);
    if (!["upheld", "lifted"].includes(outcome) || !line(reason, 200)) throw new Error("Lift it or not, with a reason of one line and at most 200 characters.");
    open(c, outcome);
    if (outcome === "upheld" && !found.mayUphold) throw new Error("What there is does not carry this hold: nothing that somebody else can check, or a notice that does not hold. It can only be lifted.");
    // Its end fits every notice that is here. Two that say different things may have none in common: without it, each side reads the end of its own (section 7.1).
    const all = [...c.files.values()], [{ n }] = all, starts = all.map(f => f.start), end = Math.min(...all.map(f => f.until)), fits = all.every(f => end >= holdEnd(f.n));
    const jws = await signJwt(signer, DECISION, { iss: id, aud: n.aud, sub: n.sub, iat: Math.floor(now() / 1000), jti: random(16), case_id: n.case_id, outcome, reason, decided_by: "person", ...(fits ? { until: end } : {}) });
    open(c, outcome); // somebody else may have decided while this one was signed
    c.decisions.push({ outcome, reason, by, jws, starts }); return { jws, sent: await send(k) };
  }
  const mayLift = k => { try { open(caseOf(k), "lifted"); return true; } catch { return false; } };
  return { id, entry: { id, name, url, ...(interest ? { interest } : {}), jwks: { keys: [publicPart(key)] } }, take, look: k => look(caseOf(k)), decide, send, mayLift, decided: k => caseOf(k).decisions, list: () => { tidy(); return [...cases.keys()]; }, signer };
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
    if (req.method === "POST") {
      const f = await form(req);
      if (u.pathname === "/give") { await arbiter.take(f.get("file") ?? ""); return say(res, "We have it", "<p>A person looks at it. The answer goes to the site and to your provider.</p>"); }
      if (u.pathname === "/enter") return res.writeHead(303, { location: "/cases", "set-cookie": "arbiter=noa; HttpOnly; SameSite=Lax; Path=/" }).end();
      if (!who(req)) throw new Error("Only a signed-in person decides.");
      if (u.pathname === "/decide") { await arbiter.decide(who(req), k, { outcome: f.get("outcome"), reason: f.get("reason") }); return back(`/case?case=${k}`); }
      if (u.pathname === "/send") { await arbiter.send(k); return back(`/case?case=${k}`); }
    }
    if (u.pathname === "/") return say(res, name, `<p>You asked a site to lift a hold, and it said no. Give us the file that your provider made for you. It has numbers and hashes, not what you said or did.</p><form method="post" action="/give"><p><label>The file<br><textarea name="file" required rows="8" cols="60"></textarea></label></p><button>Give it</button></form><p>Our interest in these cases: ${inert(interest)}</p><p><a href="/cases">For our team</a></p>`);
    if (!who(req)) return say(res, "Our team", button("/enter", "I work here"));
    if (u.pathname === "/cases") return say(res, "Cases", arbiter.list().map(c => `<p><a href="/case?case=${c}">${inert(arbiter.look(c).caseId)}</a></p>`).join("") || "<p>None.</p>");
    if (u.pathname === "/case") {
      const x = arbiter.look(k), done = arbiter.decided(k);
      return say(res, "A case", `<pre>${inert(x.lines.join("\n"))}</pre>${done.map(d => `<p>Decided by ${inert(d.by)}: ${d.outcome}. The site: ${inert(d.sent?.site)}. The provider: ${inert(d.sent?.provider)}.</p>`).join("")}${done.length ? button(`/send?case=${k}`, "Bring it again") : ""}${done.length && !arbiter.mayLift(k) ? "" : `<form method="post" action="/decide?case=${k}"><label>Reason <input name="reason" required maxlength="200"></label><button name="outcome" value="lifted">Lift the hold</button>${done.length ? "" : x.mayUphold ? '<button name="outcome" value="upheld">Do not lift it</button>' : "<p>It can only be lifted: what there is does not carry the hold.</p>"}</form>`}`);
    }
    res.writeHead(404).end();
  } catch (e) { if (!res.headersSent) res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); res.end(e.message); } });
  return { arbiter, browserOrigin, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
