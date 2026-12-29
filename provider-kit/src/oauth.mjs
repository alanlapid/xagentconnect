// Authorization: consent, codes, tokens, refresh, revocation (section 6).
import { random, sha256, signJwt } from "./jose.mjs";
import { normalizeHandle } from "./handle.mjs";
import { refuse } from "./sites.mjs";
import { isStorable } from "./store.mjs";
import { createSignUp } from "./sign-up.mjs";
import { network } from "./network.mjs";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, PUSHED = "urn:ietf:params:oauth:request_uri:";

export function createOAuth(x) {
  const { store, issuer, now, keys, sites, connections, agents, auth, pages, respond, limit, limitVisitor, inboxUrl, inboxOnly, local, subjects, versions, verify, experimental, data } = x;

  // --- the authorization request, in the owner's browser (6.1, 6.3) --------------------------------
  async function authorize(request, url) {
    if (request.method === "POST") return respond.redirect(`/authorize?${await respond.form(request)}`); // OpenID Connect asks for both methods
    // Anything else with "create" in it is refused below, in read().
    const { q, link, pushed } = await opened(url.searchParams), owner = await auth.owner(request), creating = !!signUp && q.get("prompt") === "create";
    if (!owner && creating) return signUp.ask(request, q, link);
    // Nothing is fetched and nobody is told anything before the owner has signed in.
    if (!owner) return respond.redirect(await auth.signInUrl(url.pathname + url.search));
    await x.closing.refuseNew();
    if (!await limit(`authorize:${owner.id}`, 30)) throw refuse(429, "Too many connection requests. Wait a minute.");
    const r = await read(q, owner.id, { link, pushed });
    if (r.answer) return r.answer;

    let agent;
    if (creating) {
      // Somebody who has an account signs in instead, and 6.3 applies in full (6.6). The hint only chooses among their own.
      const mine = []; for (const a of await agents.ofOwner(owner.id)) { const served = await agents.byHandle(a.handle); if (served?.ownerId === owner.id && served.discoverable !== false) mine.push(served); }
      agent = mine.find(a => a.handle === (hintOf(link) ?? hintOf(q))) ?? (mine.length === 1 ? mine[0] : undefined);
      if (!agent) return respond.page(pages.whichAgent({ siteHost: r.s.host, back: backUrl(r.redirectUri, q.get("state"), { error: "access_denied" }),
        agents: mine.map(a => { const to = new URLSearchParams(link); to.set("login_hint", a.handle); return { handle: a.handle, url: `/authorize?${to}` }; }) }));
    } else {
      // The grant belongs to the account that signed in, never to the hint. One answer for every mismatch.
      const handle = hintOf(q); agent = handle && await agents.byHandle(handle);
      if (!agent || agent.ownerId !== owner.id || agent.discoverable === false || q.get("resource") !== inboxUrl(agent.handle))
        // On a page, and not at once: a site that got the answer without a press could try addresses until one is the visitor's.
        return respond.page(pages.notYours({ siteHost: r.s.host, back: backUrl(r.redirectUri, q.get("state"), { error: "access_denied" }) }));
    }

    const id = random(), pending = { ...r.pending, ownerId: owner.id, session: sha256(owner.session), agentId: agent.id, handle: agent.handle }, { s } = r;
    let held = await connections.find(agent.id, pending.clientId); if (held?.value.ownerId !== owner.id) held = null; // of a person before: nothing of it carries over
    // Proposal 0001: the site asks for a passkey of its own. A live connection keeps the one it has.
    const proof = r.wantsProof ? (keyOf(held?.value) ? "kept" : "new") : undefined;
    const p = { ...pending, ...(proof ? { proof } : {}), ...(pending.data ? { data: { ...pending.data, replaces: !!held && connections.live(held.value) } } : {}) };
    await store.create("request", id, p, waiting(owner));
    if (p.data) return details(owner, id, p, (await store.get("request", id)).version);
    return respond.page(pages.consent({ siteHost: s.host, claimedName: r.claimedName, handle: agent.handle, act: r.act, proof, replaces: !!held && connections.live(held.value),
      fields: { request: id }, options: await verify.options(owner, "connect", binding(id, pending)) }), 200, [new URL(browserUrl(r.redirectUri)).origin]);
  }
  const hintOf = q => { try { return normalizeHandle(q.get("login_hint") ?? "").handle; } catch { /* no agent has it */ } };

  // --- requests that the site pushed itself (RFC 9126), only with experimental.data (proposal 0008, section 4) ---
  /** What an address of ours stands for: { q, link, pushed }. Of a pushed request nothing else in the address counts, so the browser changes nothing. */
  async function opened(link) {
    const uri = link.get("request_uri"); if (!data || !uri?.startsWith(PUSHED)) return { q: link, link };
    const id = sha256(uri.slice(PUSHED.length)), held = link.getAll("request_uri").length === 1 && link.getAll("client_id").length === 1 ? await store.get("pushed", id) : null;
    if (!held || held.value.clientId !== link.get("client_id") || held.value.openUntil <= now()) throw refuse(400, "This request was answered already, or it is too old. Start again at the site.");
    const hint = link.get("login_hint"); // only of our own page, for somebody with several agents
    return { q: new URLSearchParams(held.value.params), pushed: id, link: new URLSearchParams({ client_id: held.value.clientId, request_uri: uri, ...(hint ? { login_hint: hint } : {}) }) };
  }
  /** The endpoint of RFC 9126. Nobody is signed in and the site may be new here, so what it makes the kit fetch is counted by network. */
  async function push(request, ip) {
    const wait = () => respond.json({ error: "temporarily_unavailable" }, 429, { "retry-after": "60" });
    if (!await limitVisitor("par", ip, 120)) return wait();
    const form = new URLSearchParams(await respond.form(request)), clientId = form.get("client_id") ?? "";
    if ([...new Set(form.keys())].some(k => form.getAll(k).length > 1)) return oauthError("invalid_request");
    if (!form.get("client_assertion")) return oauthError("invalid_client", 401, { "www-authenticate": "Bearer" }); // a public client cannot use it
    if (!await sites.isHeld(clientId) && !await limitVisitor("par-site", ip, 30)) return wait();
    let s; try { s = await sites.authenticate(form, true, `network ${network(ip)}`); } catch (e) { return clientError(e, form); }
    if (s.method !== "private_key_jwt") return oauthError("invalid_client", 401, { "www-authenticate": "Bearer" });
    if (!await limit(`par:${s.domain}`, x.limits.perDomain)) return wait();
    for (const k of ["client_assertion", "client_assertion_type"]) form.delete(k);
    let r; try { r = await read(form, undefined, { pushed: "now" }); } catch (e) { if (!e.expected) throw e; return oauthError("invalid_request"); }
    if (r.error) return oauthError(r.error);
    const uri = random();
    await store.create("pushed", sha256(uri), { clientId, params: form.toString(), openUntil: now() + 10 * MINUTE }, { expiresAt: now() + 40 * MINUTE }); // whoever opened it in time may take a while with the form
    return respond.json({ request_uri: PUSHED + uri, expires_in: 600 }, 201);
  }

  /** The items of proposal 0008, on the consent screen. */
  const details = async (owner, id, p, version, form) => data.step({ id, p, form, kept: await data.savedFor(owner.id, p.data.request.items, p.data.domain), at: { action: `${x.path}/consent/data`, refuse: `${x.path}/consent` }, formTo: [new URL(browserUrl(p.redirectUri)).origin],
    change: next => store.replace("request", id, version, next, waiting(owner)),
    review: async (next, open, given) => respond.page(pages.consent({ siteHost: p.data.host, claimedName: p.data.claimedName, handle: p.handle, act: p.data.act, proof: p.proof, replaces: p.data.replaces, given,
      fields: { request: id, open }, options: await verify.options(owner, "connect", binding(id, next)) }), 200, [new URL(browserUrl(p.redirectUri)).origin]) });
  async function dataStep(owner, form) {
    const id = form.get("request") ?? "", held = await store.get("request", id), p = held?.value;
    if (!p?.data || p.allowed || p.ownerId !== owner.id || p.session !== sha256(owner.session)) throw refuse(403, "This request was answered already, or it is too old. Start again at the site.");
    return details(owner, id, p, held.version, form);
  }

  /** What 6.1 and 6.6 ask of a request, whoever sends it. by: the person or the network that it counts for. Answers what the grant will be made of, or { answer } for the site. */
  async function read(q, by, { link = q, pushed } = {}) {
    const clientId = q.get("client_id"), redirectUri = q.get("redirect_uri"), s = await sites.site(clientId ?? "", { by });
    if (!redirectUri || q.getAll("client_id").length > 1 || q.getAll("redirect_uri").length > 1 || !s.metadata.redirect_uris.includes(redirectUri))
      throw refuse(400, "The site asked to return to an address it has not declared."); // never send anyone there
    const back = params => pushed === "now" ? { error: params.error } : ({ answer: respond.redirect(backUrl(redirectUri, q.get("state"), params)) });
    if ([...new Set(q.keys())].some(k => q.getAll(k).length > 1)) return back({ error: "invalid_request" });
    if (q.get("request") || q.get("request_uri")) return back({ error: q.get("request") ? "request_not_supported" : "request_uri_not_supported" });
    if (q.get("response_type") !== "code") return back({ error: "unsupported_response_type" });
    const prompts = (q.get("prompt") ?? "").split(" ");
    if (![null, "query"].includes(q.get("response_mode")) || q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(q.get("code_challenge") ?? "") ||
      !versions.includes(q.get("agent_profile_version")) || !q.get("state") || !q.get("nonce") || !isStorable(JSON.stringify([q.get("state"), q.get("nonce")])) || (prompts.includes("create") && !(signUp && prompts.length === 1 && !q.has("resource")))) return back({ error: "invalid_request" });
    if (prompts.includes("none")) return back({ error: "interaction_required" });
    const asked = (q.get("scope") ?? "").split(" ");
    if (!asked.includes("openid") || !asked.includes("agent:inbox")) return back({ error: "invalid_scope" });

    let ask; if (data && q.has("authorization_details")) {
      // Only from the site itself, never from the browser, and only with a privacy notice (0008, section 4).
      ask = pushed && s.policyUrl ? data.read(q.get("authorization_details")) : null;
      if (!ask) return back({ error: "invalid_authorization_details" });
    }
    const act = !inboxOnly && asked.includes("agent:act") && s.mcpUrl !== undefined;
    return { s, redirectUri, act, claimedName: String(s.metadata.client_name ?? "").slice(0, 100), wantsProof: act && !!experimental.approvalProofs && s.approvalProof,
      pending: { clientId, redirectUri, scopes: ["openid", "agent:inbox", ...(act ? ["agent:act"] : [])], state: q.get("state"), nonce: q.get("nonce"), challenge: q.get("code_challenge"), version: q.get("agent_profile_version"), again: `/authorize?${link}`, ...(pushed ? { pushed } : {}),
        ...(ask ? { data: { request: ask, host: s.host, domain: s.domain, claimedName: String(s.metadata.client_name ?? "").slice(0, 100), act, policy: s.policyUrl } } : {}) } };
  }
  /** The passkey that a live connection has for its site, if it still works here. */
  const keyOf = c => connections.live(c) && verify.siteKeyFits(c.proofKey) ? c.proofKey : undefined;
  const binding = (id, p) => [id, p.clientId, p.handle, p.scopes, ...(data?.binding(p) ?? [])];
  const browserUrl = u => local ? local.browser(u) : u;
  const backUrl = (redirectUri, state, params) => { const u = new URL(browserUrl(redirectUri)); for (const [k, v] of Object.entries({ ...params, iss: issuer, ...(state ? { state } : {}) })) u.searchParams.set(k, v); return u.href; };
  const backTo = (...a) => respond.redirect(backUrl(...a));

  async function consent(owner, form) {
    const id = form.get("request") ?? "", held = await store.get("request", id);
    if (!held || held.value.ownerId !== owner.id || held.value.session !== sha256(owner.session)) throw refuse(403, "This request was answered already, or it is too old. Start again at the site.");
    const p = held.value;
    if (form.get("decision") !== "approve") { await store.take("request", id); await answered(p); return backTo(p.redirectUri, p.state, { error: "access_denied" }); }
    try { await verify.check(owner, "connect", binding(id, p), form.get("assertion")); } catch (e) { throw Object.assign(e, { again: p.again }); }
    const picked = p.data && data.approved(id, p, form.get("open"));
    if (p.proof === "new") {
      // The passkey of the account has allowed the connection. Now the one for this site is made, on a page of its own: a browser wants a press for each.
      const next = { ...p, allowed: true };
      if (p.allowed || !await store.replace("request", id, held.version, next, waiting(owner))) throw refuse(403, "This request was answered already.");
      return askSitePasskey(owner, id, p, form.get("open"));
    }
    if (!await store.take("request", id)) throw refuse(403, "This request was answered already.");
    const kept = p.proof ? (await connections.find(p.agentId, p.clientId))?.value : undefined;
    return finish(owner, p, kept?.ownerId === owner.id ? keyOf(kept) : undefined, picked);
  }

  /** What waits for a person counts as theirs, so that eraseOwner finds it. */
  const waiting = owner => ({ group: owner.id, expiresAt: now() + 10 * MINUTE });
  /** Nobody answered it yet. To look before an account is made: answered() below is what decides. */
  const isOpen = async p => !p.pushed || !!await store.get("pushed", p.pushed);
  /** A pushed request is good for one answer. */
  async function answered(p) { return !p.pushed || !!await store.take("pushed", p.pushed); }

  async function askSitePasskey(owner, id, p, open) {
    const host = new URL(p.clientId).host;
    return respond.page(pages.sitePasskey({ siteHost: host, fields: { request: id, ...(p.data ? { open } : {}) }, options: await verify.createOptions(owner, binding(id, p), { of: connections.idOf(p.agentId, p.clientId), name: `${p.handle} · ${host}` }) }), 200, [new URL(browserUrl(p.redirectUri)).origin]);
  }

  /** The second step, for a site that asked for a passkey of its own (proposal 0001, section 5). */
  async function sitePasskey(owner, form) {
    const id = form.get("request") ?? "", held = await store.get("request", id), p = held?.value;
    if (!p?.allowed || p.ownerId !== owner.id || p.session !== sha256(owner.session)) throw refuse(403, "This request was answered already, or it is too old. Start again at the site.");
    if (form.get("decision") !== "approve") { await store.take("request", id); await answered(p); return backTo(p.redirectUri, p.state, { error: "access_denied" }); }
    const picked = p.data && data.approved(id, p, form.get("open"));
    let key; try { key = await verify.created(owner, binding(id, p), form.get("created")); } catch (e) { throw Object.assign(e, { again: p.again }); }
    if (!await store.take("request", id)) throw refuse(403, "This request was answered already.");
    return finish(owner, p, key, picked);
  }

  /** picked: what the person gives, already checked against what was on screen. */
  async function finish(owner, p, proofKey, picked) {
    if (p.proof && !proofKey) throw refuse(403, "The connection changed meanwhile. Start again at the site.");
    await x.closing.refuseNew();
    const s = await sites.site(p.clientId, { by: owner.id }); // still allowed?
    if (!await answered(p)) throw refuse(403, "This request was answered already. Start again at the site.");
    if (p.data) await data.keepAll(owner.id, p, picked);
    const code = random(), { data: _, sealed: __, pushed: ___, ...grant } = p;
    await store.create("code", sha256(code), { ...grant, ...(p.data ? data.forCode(code, p, picked) : {}), again: undefined, act: p.scopes.includes("agent:act"), grantId: random(16), host: s.host, ...(proofKey ? { proofKey } : {}), ...(experimental.revocationNotices && s.revocationUrl ? { ref: random(16) } : {}) }, { group: owner.id, expiresAt: now() + MINUTE });
    return backTo(p.redirectUri, p.state, { code });
  }

  // People without a handle (6.6), only with the option signUp. It ends in the same finish() as every other grant.
  const signUp = x.signUp && createSignUp({ ...x, read, opened, isOpen, answered, binding, backTo, browserUrl, finish: async (owner, p, picked) => {
    if (p.proof !== "new") return finish(owner, p, undefined, picked);
    const id = random(), again = p.data && data.again(id, p, picked), next = again ? again.p : p; await store.create("request", id, { ...next, allowed: true }, waiting(owner));
    return askSitePasskey(owner, id, next, again?.open);
  } }, x.signUp);

  // --- the token endpoint (6.4) --------------------------------------------------------------------
  async function issue(connection, id, { nonce, more } = {}) {
    const access = random(), refresh = random(), t = Math.floor(now() / 1000);
    await store.create("access", sha256(access), { connection: id, grantId: connection.grantId }, { expiresAt: now() + 60 * MINUTE });
    await store.create("refresh", sha256(refresh), { connection: id, grantId: connection.grantId, clientId: connection.clientId }, { expiresAt: now() + 90 * DAY });
    const idToken = await signJwt(keys.current(), "JWT", { iss: issuer, sub: connection.sub, aud: connection.clientId, iat: t, exp: t + 600, agent_handle: connection.handle, ...(nonce ? { nonce } : {}), ...more,
      ...((connection.version ?? "0.1") === "0.1" ? {} : { agent_profile_version: connection.version }) }); // so that the site knows which one was recorded here (0013, section 4)
    return { refresh, answer: { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: connection.scopes.join(" "), id_token: idToken } };
  }

  async function token(request, ip) {
    if (!await limitVisitor("token", ip, 120)) return respond.json({ error: "temporarily_unavailable" }, 429, { "retry-after": "60" });
    const form = new URLSearchParams(await respond.form(request)), type = form.get("grant_type");
    if ([...new Set(form.keys())].some(k => form.getAll(k).length > 1)) return oauthError("invalid_request");
    if (type !== "authorization_code" && type !== "refresh_token") return oauthError("unsupported_grant_type");
    const kind = type === "refresh_token" ? "refresh" : "code", id = sha256(form.get(type === "refresh_token" ? "refresh_token" : "code") ?? "");
    const held = await store.get(kind, id);
    let who; try { who = await sites.authenticate(form, !!held); } catch (e) { return clientError(e, form); }
    if (!held || held.value.clientId !== who.clientId) return oauthError("invalid_grant");
    return kind === "code" ? exchange(form, who, id, held) : renew(form, who, id);
  }

  async function exchange(form, who, id, held) {
    const c = held.value, connectionId = connections.idOf(c.agentId, c.clientId);
    // The code is spent by the first attempt, right or wrong. If it comes back later, what it gave ends too.
    const spent = { group: c.ownerId, expiresAt: now() + 10 * MINUTE };
    if (c.used || !await store.replace("code", id, held.version, { ...c, sealed: undefined, used: true }, spent)) {
      for (let n = 0; n < 5; n++) { const again = await store.get("code", id); if (!again || again.value.repeated || await store.replace("code", id, again.version, { ...again.value, repeated: true }, spent)) break; }
      await connections.end(connectionId, "code_reused", c.grantId);
      return oauthError("invalid_grant");
    }
    if (form.get("redirect_uri") !== c.redirectUri || sha256(form.get("code_verifier") ?? "") !== c.challenge) return oauthError("invalid_grant");
    const agent = await agents.byId(c.agentId);
    if (!agent || agent.handle !== c.handle || agent.ownerId !== c.ownerId) return oauthError("invalid_grant");
    if (form.get("resource") !== null && form.get("resource") !== inboxUrl(c.handle)) return oauthError("invalid_target");
    if (c.data && !data) return oauthError("invalid_grant"); // turned off meanwhile: what the person approved cannot be given
    if ((c.act || c.data) && who.method !== "private_key_jwt") return oauthError("invalid_grant");
    const sub = await subjects.of(c.agentId, c.clientId, c.ownerId), before = (await connections.get(connectionId))?.value;
    if (connections.live(before) && before.ownerId !== c.ownerId) await connections.end(connectionId, "handle_changed", before.grantId); // it was another person's
    const connection = await connections.start(connectionId, { agentId: c.agentId, ownerId: c.ownerId, handle: c.handle, clientId: c.clientId, host: who.host, domain: who.domain, scopes: c.scopes, act: c.act,
      grantId: c.grantId, method: who.method, version: c.version, sub, ...(c.proofKey ? { proofKey: c.proofKey } : {}), ...(c.ref ? { ref: c.ref } : {}) });
    // A second use at the very same moment may have looked before there was a connection to end.
    if ((await store.get("code", id))?.value.repeated) { await connections.end(connectionId, "code_reused", c.grantId); return oauthError("invalid_grant"); }
    // Only here: a site takes neither from the answer to a refresh.
    const more = { ...(c.proofKey ? { agent_approval_key: { type: "webauthn-1", ...c.proofKey } } : {}), ...(c.ref ? { agent_connection: c.ref } : {}), ...(x.change ? await x.change.carried(c, who) : {}) };
    const { answer } = await issue(connection, connectionId, { nonce: c.nonce, more });
    return respond.json(c.data ? { ...answer, authorization_details: await data.answer(form.get("code"), c) } : answer); // here and nowhere else (0008, section 6)
  }

  async function renew(form, who, id) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const held = await store.get("refresh", id); if (!held) return oauthError("invalid_grant");
      const r = held.value, connection = await connections.usable(r.connection, r.grantId);
      if (!connection || connection.method !== who.method) return oauthError(connection ? "invalid_client" : "invalid_grant");
      if (form.get("resource") !== null && form.get("resource") !== inboxUrl(connection.handle)) return oauthError("invalid_target");
      await subjects.keep(connection.agentId, connection.clientId, connection.ownerId); // one from before the kit kept marks gets its own here
      const reused = async () => { await connections.end(r.connection, "token_reused", r.grantId); return oauthError("invalid_grant"); };
      if (r.voided) return reused();
      if (r.usedAt !== undefined) {
        // The first answer may have been lost. For 60 seconds, and only while the token it gave has not been used,
        // the same client gets a new answer, and the refresh token of the first stops working (6.4).
        const next = await store.get("refresh", r.next);
        if (now() - r.usedAt > MINUTE || !next || next.value.usedAt !== undefined || next.value.voided) return reused();
        if (!await store.replace("refresh", r.next, next.version, { ...next.value, voided: true }, { expiresAt: now() + 90 * DAY })) continue;
      }
      const { refresh, answer } = await issue(connection, r.connection);
      // Two requests at once: one wins, and the other starts again as a repeated one.
      if (await store.replace("refresh", id, held.version, { ...r, usedAt: r.usedAt ?? now(), next: sha256(refresh) }, { expiresAt: now() + 90 * DAY })) return respond.json(answer);
      await store.take("refresh", sha256(refresh)); await store.take("access", sha256(answer.access_token));
      if (r.usedAt !== undefined) return respond.json({ error: "temporarily_unavailable" }, 503, { "retry-after": "1" });
    }
    return respond.json({ error: "temporarily_unavailable" }, 503, { "retry-after": "1" });
  }

  /** RFC 7009. The end of a refresh token is the end of the connection (6.5). */
  async function revoke(request, ip) {
    if (!await limitVisitor("token", ip, 120)) return respond.json({ error: "temporarily_unavailable" }, 429, { "retry-after": "60" });
    const form = new URLSearchParams(await respond.form(request)), id = sha256(form.get("token") ?? "");
    const refresh = await store.get("refresh", id), access = refresh ? null : await store.get("access", id), held = refresh ?? access;
    let who; try { who = await sites.authenticate(form, !!held); } catch (e) { return clientError(e, form); }
    const connection = held && await connections.usable(held.value.connection, held.value.grantId);
    if (connection && connection.clientId === who.clientId) {
      if (connection.method !== who.method) return oauthError("invalid_client");
      if (refresh) await connections.end(held.value.connection, "site", held.value.grantId); else await store.take("access", id);
    }
    return respond.empty(200);
  }

  const oauthError = (error, status = 400, headers) => respond.json({ error }, status, headers);
  function clientError(e, form) {
    if (!e.expected) throw e;
    if (e.status === 502) return oauthError("temporarily_unavailable", 503, { "retry-after": "5" }); // the site's own description or keys are out of reach
    return e.status === 401 ? oauthError("invalid_client", 401, { "www-authenticate": form.get("client_assertion") ? 'Bearer error="invalid_token"' : "Bearer" }) : oauthError("invalid_client");
  }

  return { authorize, push, dataStep, consent, sitePasskey, signUp, token, revoke };
}
