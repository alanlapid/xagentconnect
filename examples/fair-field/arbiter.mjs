// A small arbiter for tests (proposal 0010, sections 7.2 and 8): it takes the files of both sides, shows a person what each
// piece is worth, and brings what that person decided, signed, to the site and to the provider. It never sees a text, a value
// or a name of the case, and no program decides here. Not production-safe: its cases are in memory, and one button signs in.
import http from "node:http";
import { createPrivateKey, sign } from "node:crypto";
import { decodeJwt, random, sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { canonical } from "../../provider-kit/src/i-json.mjs";
import { newKey, publicPart } from "../../provider-kit/src/keys.mjs";
import { readCase, signedNotice } from "../../provider-kit/src/case.mjs";
import { caseEnd, DECISION, line, MAX_FILE, MAX_RULES, rulesEnd } from "../../provider-kit/src/field-rules.mjs";
import { safeFetch } from "../../provider-kit/src/safe-fetch.mjs";
import { allowedClientId, metadataProblem, ownAddress } from "../../provider-kit/src/sites.mjs";
import { inert } from "../../site-kit/src/index.mjs";

/**
 * id: the https address that names it in the rules files. sites: the client_id of each site that named it: it asks no other
 * one for anything because of a file. fetch: safeFetch, or something like it.
 */
export function createArbiter({ id, name, url, interest, sites, key = newKey(), fetch = safeFetch, now = Date.now }) {
  const cases = new Map(), signer = { kid: key.kid, sign: async b => sign("sha256", b, { key: createPrivateKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }) };
  const get = async (address, limit = 64 * 1024) => { const r = await fetch(address, { timeout: 5000, limit, headers: { accept: "application/json" } }); if (r.status !== 200) throw new Error(`${address} answered ${r.status}`); return r; };
  const tidy = () => { for (const [k, c] of cases) { for (const [side, f] of c.files) if (f.until * 1000 <= now()) c.files.delete(side); if (!c.files.size) cases.delete(k); } }; // what is over is gone
  const listOf = async address => { if (!address) return []; try { return (await get(address)).json?.retired_keys ?? []; } catch { return []; } };

  /** What the site publishes: its keys, the ones before, and the rules with this hash. Of an address that it chose itself, never one of a file. */
  async function siteOf(clientId, s256) {
    const u = allowedClientId(clientId), r = await fetch(clientId, { timeout: 5000, limit: 5 * 1024, headers: { accept: "application/json" } }), problem = u ? metadataProblem(clientId, r) : "its client_id is not one"; if (problem) throw new Error(problem);
    const m = r.json, out = { keys: m.jwks_uri ? (await get(m.jwks_uri)).json?.keys : m.jwks?.keys, retired: await listOf(ownAddress(u, m.agent_retired_keys_url)) }, at = ownAddress(u, m.agent_rules_url); if (!at) return out;
    const first = await get(at, MAX_RULES), newest = first.json, more = { ...out, appealUrl: ownAddress(u, newest?.appeal_url) }; if (sha256(first.text) === s256) return { ...more, rules: first.text };
    const e = (Array.isArray(newest?.earlier) ? newest.earlier : []).find(x => x?.s256 === s256), old = e && ownAddress(u, e.url), text = old && (await get(old, MAX_RULES)).text;
    // A version stopped counting when the next one began, and the newest file says when (section 4).
    return { ...more, ...(text && sha256(text) === s256 ? { rules: text, validUntil: rulesEnd(newest, e.rules_version) } : {}) };
  }
  async function providerOf(issuer) {
    const u = new URL(issuer); if (u.protocol !== "https:" || u.origin !== issuer) throw new Error("that provider is not an https origin");
    const { json: m } = await get(`${issuer}/.well-known/openid-configuration`); if (m?.issuer !== issuer) throw new Error("that provider does not name itself so");
    return { keys: (await get(ownAddress(u, m.jwks_uri))).json?.keys, retired: await listOf(ownAddress(u, m.agent_retired_keys_url)), decisionsUrl: ownAddress(u, m.agent_decisions_url) };
  }
  const look = c => readCase([...c.files.values()].map(f => f.raw), { id, rules: c.site.rules, validUntil: c.site.validUntil, field: c.site, provider: c.provider, now: now() });

  const start = n => canonical([n.iat, n.rule, n.facts]);
  /**
   * Takes the file of one side. Answers the key of its case. What either side publishes is read again each time. If nobody can
   * say that the site signed the notice, because its key is not published any more, the person is heard all the same: the
   * notice has to be as the site's own rules ask, those rules have to name us, and then the hold can be lifted and not upheld.
   */
  async function take(jws) {
    tidy(); const raw = String(jws).trim(); if (raw.length > MAX_FILE) throw new Error("The file is too large.");
    let c, n; try { c = decodeJwt(raw).claims; n = decodeJwt(c.notice).claims; } catch { throw new Error("That is not a file about a case."); }
    if (!sites.includes(n.iss)) throw new Error("That site did not name us in its rules."); if (n.aud === id) throw new Error("We do not decide a case of our own.");
    const k = sha256(JSON.stringify([n.iss, n.aud, n.sub, n.case_id])), side = c.iss === n.iss ? "field" : "provider", site = await siteOf(n.iss, n.rule?.s256), says = signedNotice(c.notice, { rules: site.rules, field: site });
    const read = provider => readCase([raw], { id, rules: site.rules, validUntil: site.validUntil, field: site, provider, now: now() }), refused = () => new Error("Nobody can say that the site signed that notice.");
    // The address of the provider came with the file, so the notice is looked at first.
    if (says === "no" || (says === "unknown" && !(side === "provider" && namesUs(site.rules)))) throw refused();
    const provider = await providerOf(n.aud), found = read(provider); if (!found.read.length) throw new Error(found.problems[0]); if (says === "unknown" && !found.notice.follows) throw refused();
    // From here on nothing waits, so of two files that arrive together both are there.
    const before = cases.get(k), sure = says === "yes", fits = !before || start(before.first) === start(n);
    if (!fits && (before.sure || !sure)) throw new Error("There is a case with that number here, and its notice says something else.");
    // Each file goes at its own end, and the case with the last one. So nobody makes the case of the other side go by naming an earlier end.
    const kept = fits ? before : undefined, files = new Map([...(kept?.files ?? []), [side, { raw, until: caseEnd(n) }]]);
    cases.set(k, { files, site, provider, first: kept?.first ?? n, sure: sure || !!kept?.sure, decisions: before?.decisions ?? [] }); return k;
  }
  const namesUs = text => { try { return JSON.parse(text).arbiter?.id === id; } catch { return false; } };
  const caseOf = k => { tidy(); const c = cases.get(k); if (!c) throw new Error("There is no such case here."); return c; };
  /** Brings a decision to both sides, to the addresses that they publish. Answers what each one said. It may be done again. */
  async function send(k) {
    const c = caseOf(k), d = c.decisions.at(-1); if (!d) throw new Error("Nothing is decided yet.");
    const to = async address => { if (!address) return "it takes none"; try { const r = await fetch(address, { method: "POST", timeout: 5000, limit: 1024, headers: { "content-type": "application/jwt" }, body: d.jws }); return r.status === 202 ? "taken" : `answered ${r.status}`; } catch { return "out of reach"; } };
    return d.sent = { site: await to(c.site.appealUrl), provider: await to(c.provider.decisionsUrl) };
  }
  const open = (c, outcome) => { const first = c.decisions.at(-1); if (first && !(first.outcome === "upheld" && outcome === "lifted")) throw new Error("This case is decided. A second look can only lift the hold."); };
  /** by: the person who decides. Nobody can tell a person from a program that uses their session, so give it to no program. */
  async function decide(by, k, { outcome, reason }) {
    if (typeof by !== "string" || !by) throw new Error("Only a signed-in person decides."); const c = caseOf(k), found = look(c);
    if (!["upheld", "lifted"].includes(outcome) || !line(reason, 200)) throw new Error("Lift it or not, with a reason of one line and at most 200 characters.");
    open(c, outcome);
    if (outcome === "upheld" && !found.mayUphold) throw new Error("What there is does not carry this hold: nothing that somebody else can check, or a notice that does not hold. It can only be lifted.");
    const n = found.notice.claims, jws = await signJwt(signer, DECISION, { iss: id, aud: n.aud, sub: n.sub, iat: Math.floor(now() / 1000), jti: random(16), case_id: n.case_id, outcome, reason, decided_by: "person", until: found.until });
    open(c, outcome); // somebody else may have decided while this one was signed
    c.decisions.push({ outcome, reason, by, jws }); return { jws, sent: await send(k) };
  }
  return { id, entry: { id, name, url, ...(interest ? { interest } : {}), jwks: { keys: [publicPart(key)] } }, take, look: k => look(caseOf(k)), decide, send, decided: k => caseOf(k).decisions, list: () => { tidy(); return [...cases.keys()]; }, signer };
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
      return say(res, "A case", `<pre>${inert(x.lines.join("\n"))}</pre>${done.map(d => `<p>Decided by ${inert(d.by)}: ${d.outcome}. The site: ${inert(d.sent?.site)}. The provider: ${inert(d.sent?.provider)}.</p>`).join("")}${done.length ? button(`/send?case=${k}`, "Bring it again") : `<form method="post" action="/decide?case=${k}"><label>Reason <input name="reason" required maxlength="200"></label><button name="outcome" value="lifted">Lift the hold</button>${x.mayUphold ? '<button name="outcome" value="upheld">Do not lift it</button>' : "<p>It can only be lifted: what there is does not carry the hold.</p>"}</form>`}`);
    }
    res.writeHead(404).end();
  } catch (e) { if (!res.headersSent) res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); res.end(e.message); } });
  return { arbiter, browserOrigin, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
