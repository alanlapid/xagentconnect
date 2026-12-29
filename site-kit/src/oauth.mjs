// The OAuth client: starting a connection, coming back from the provider, refreshing and revoking (section 6).
import { createHash, randomUUID } from "node:crypto";
import { decodeJwt, providerKeys, random, sha256, signJwt, thumbprint, verifiedBy } from "./jose.mjs";
import { refuse, retryAfter, unavailable } from "./errors.mjs";
import { approvalKeyOf } from "./proof.mjs";
import { connectionId } from "./connections.mjs";
import { referenceOf } from "./revocation.mjs";
import { CLAIM as CHANGE_CLAIM } from "./change.mjs";
import { readAnswer } from "./data-rules.mjs";

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
/** The provider does not say how long a refresh token lives. After this without a use, none is taken to be good (8.3 suspends a connection after 30 days). */
const TOKEN_LIFE = 90 * DAY;
export const SKEW = 30;
const text = v => typeof v === "string" && v !== "";

export function createOAuth({ store, connections, discovery, fetch, now, wait, clientId, redirectUri, signingKey, wantsActions, proofs, grants, localOrigins, onError, change }) {
  /** A new assertion for each request, for one issuer and never for an endpoint (6.1). */
  function client(issuer) {
    const iat = Math.floor(now() / 1000);
    return { client_id: clientId, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: signJwt(signingKey, "client-authentication+jwt", { iss: clientId, sub: clientId, aud: issuer, jti: randomUUID(), iat, exp: iat + 60 }) };
  }
  const post = (url, issuer, fields) => fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams({ ...fields, ...client(issuer) }).toString() });

  /** One request to end the whole grant at the provider (RFC 7009). Answers { ok, status, after }: after is how long it asks us to wait, in milliseconds. */
  async function askToEnd({ iss, endpoints, refresh }) {
    try { const r = await post(endpoints.revocation, iss, { token: refresh, token_type_hint: "refresh_token" }); return { ok: r.status === 200, status: r.status, after: retryAfter(r.headers, now()) * 1000 }; } catch { return { ok: false, status: 0, after: 0 }; }
  }
  /** The same, once more if the provider could not answer. Answers whether the provider confirmed it. */
  async function revoke(tokens) {
    for (let n = 0; n < 2; n++) { const r = await askToEnd(tokens); if (r.ok) return true; if (r.status && r.status < 500) return false; }
    return false;
  }

  // An end that the provider has not confirmed: one record for each agent, with the refresh token and nothing about the
  // account. It is only ever used to end that grant. A new connection of the same agent replaces the grant at the provider
  // (6.5), so there is nothing left to end then, and the record goes.
  const owe = (id, { iss, endpoints, refresh, refreshedAt, grant, connectedAt }, at) => overwrite(id, { iss, endpoints: { revocation: endpoints.revocation }, refresh, grant, since: connectedAt, tries: 0, until: refreshedAt + TOKEN_LIFE }, { at, expiresAt: refreshedAt + TOKEN_LIFE });
  async function overwrite(id, value, options) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("revoke", id);
      // A newer end of this agent stays: a very slow answer about an older grant must not take its place.
      if (held && held.value.grant !== value.grant && held.value.since > value.since) return;
      if (held ? await store.replace("revoke", id, held.version, value, options) : await store.create("revoke", id, value, options)) return;
    }
    throw new Error("a record is changing too often");
  }
  /** Nothing to end any more, for this grant (or for whatever there is). */
  async function paid(id, grant, { keep } = {}) {
    for (let n = 0; n < 20; n++) { const held = await store.get("revoke", id); if (!held || (grant !== undefined && held.value.grant !== grant) || (keep !== undefined && held.value.grant === keep) || await store.replace("revoke", id, held.version, {}, { expiresAt: now() - 1 })) return; }
  }
  /** Asks again for the ends that no provider confirmed yet: after a minute, then twice as long each time, a day at most, until the refresh token is over. */
  async function settle(limit = 20) {
    await Promise.all((await store.due("revoke", now(), limit)).map(async ({ id, value, version }) => {
      try {
        const expiresAt = value.until, wait = Math.min(MINUTE * 2 ** Math.min(value.tries, 12), DAY);
        // Claimed before asking, so that two processes do not ask at once.
        if (!await store.replace("revoke", id, version, { ...value, tries: value.tries + 1 }, { at: now() + wait, expiresAt })) return;
        const r = await askToEnd(value); if (r.ok) return void await paid(id, value.grant);
        if (r.after > wait) { const held = await store.get("revoke", id); if (held?.value.grant === value.grant) await store.replace("revoke", id, held.version, held.value, { at: now() + Math.min(r.after, DAY), expiresAt }); }
      } catch (e) { onError(e, "revoke"); }
    }));
  }

  /**
   * Ends a connection: here at once, whatever the provider answers, then at the provider. Answers whether it confirmed. If
   * it did not, settle() goes on asking. Written down before the connection goes, so that a crash loses neither.
   * before and after are given the connection, just before it goes and once it went, without waiting for the provider.
   */
  async function end(held, { before, after } = {}) {
    const ended = await connections.forget(held, async v => { await owe(held.id, v, now() + MINUTE); await before?.(v); });
    const [confirmed] = await Promise.all([!ended || revoke(ended), ended && after?.(ended)]);
    if (confirmed) { if (ended) await paid(held.id, ended.grant); }
    else onError(new Error("the provider did not confirm the end of a connection. It is asked again"), "revoke");
    return confirmed;
  }

  /** Discovery and the request. Answers where to send the browser, and the secret that goes in its cookie.
      `create`: the issuer of a provider the person chose, to make a new agent there (6.6).
      `ask`: the data for one task (proposal 0008), { name, request, transaction }. A provider that does not know it is not asked. */
  async function start(typed, account, { create, ask } = {}) {
    const d = create ? { ...await discovery.signUp(create), create: true } : await discovery.discover(typed), secret = random(), tx = { ...d, account, state: random(), nonce: random(), verifier: random() };
    // A site that requires proofs asks no actions of a provider that cannot give them (0001, section 4).
    tx.scopes = ["openid", "agent:inbox", ...(wantsActions && d.offersActions && (proofs !== "required" || d.offersProofs) ? ["agent:act"] : [])];
    if (ask) tx.ask = { ...ask, sent: !!d.offersData };
    await store.create("signin", sha256(secret), tx, { expiresAt: now() + 15 * MINUTE });
    const url = new URL(d.endpoints.authorization), params = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: tx.scopes.join(" "), ...(create ? { prompt: "create" } : { resource: d.inbox, login_hint: d.handle }), agent_profile_version: d.version,
      state: tx.state, nonce: tx.nonce, code_challenge: createHash("sha256").update(tx.verifier).digest("base64url"), code_challenge_method: "S256" };
    for (const [k, v] of Object.entries(tx.ask?.sent ? { client_id: clientId, request_uri: await push(d, { ...params, authorization_details: JSON.stringify([ask.request]) }) } : params)) url.searchParams.set(k, v);
    return { url: url.href, secret };
  }
  /** The request goes from this server to the provider (RFC 9126), so that nothing in the browser adds or changes an item. */
  async function push(d, params) {
    const no = cause => refuse("provider_error", "The provider did not take the request. Try again, or do it here without an agent.", { status: 502, cause });
    let r; try { r = await post(d.endpoints.push, d.issuer, params); } catch (e) { throw no(e); }
    if (r.status !== 201 || !text(r.json?.request_uri) || r.json.request_uri.length > 1000) throw no(new Error(`the pushed request was answered ${r.status}`));
    return r.json.request_uri;
  }

  /** The answer of a code exchange, checked in full. Answers the claims and the provider's signing keys. */
  async function identity(tx, t) {
    if (!text(t.id_token)) throw new Error("no ID token");
    const jwks = await discovery.document(tx.endpoints.jwks), keys = providerKeys(jwks.keys);
    if (!verifiedBy(t.id_token, keys)) throw new Error("the ID token is not signed by the provider");
    const { claims: c } = decodeJwt(t.id_token), s = now() / 1000;
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (c.iss !== tx.issuer || aud.length !== 1 || aud[0] !== clientId || (c.azp !== undefined && c.azp !== clientId)) throw new Error("the ID token is for somebody else");
    if (!Number.isFinite(c.exp) || !Number.isFinite(c.iat) || c.exp <= s - SKEW || c.iat > s + SKEW) throw new Error("the ID token is not valid now");
    if (c.nonce !== tx.nonce) throw new Error("the ID token belongs to another sign-in");
    if (!text(c.sub) || c.sub.length > 255) throw new Error("the ID token has no usable sub");
    // The version travels through the person's browser. Under 0.2 the provider signs the one it recorded (proposal 0013,
    // section 4), so that nobody on the way leaves the two sides with different ones. v0.1 has no such claim.
    if ((c.agent_profile_version ?? "0.1") !== tx.version) throw new Error("the provider made the connection under another version");
    // A new agent has no typed handle to compare with: its own address must lead back to the chosen provider (6.6).
    if (tx.create) return { claims: c, keys, agent: await created(tx, c.agent_handle) };
    if (c.agent_handle !== tx.handle) throw new Error("another agent answered than the one that was typed");
    return { claims: c, keys, agent: tx };
  }

  async function created(tx, handle) {
    if (!text(handle)) throw new Error("the ID token names no agent");
    const d = await discovery.discover(handle);
    if (d.issuer !== tx.issuer) throw new Error("the new address belongs to another provider");
    return d;
  }

  /** The way back. secret: from the cookie of this browser. account: who is signed in now. */
  async function finish(query, secret, account) {
    const one = name => { const all = query.getAll(name); if (all.length > 1) throw refuse("bad_answer", "The provider's answer cannot be read. Start again."); return all[0]; };
    const mine = () => refuse("wrong_browser", "This does not belong to a connection started in this browser. Start again.");
    const id = secret && sha256(secret), seen = id && (await store.get("signin", id))?.value;
    // Looked at before it is used up, so that a link from elsewhere cannot spoil a connection under way.
    if (!seen || one("state") !== seen.state) throw mine();
    if (seen.account !== account) throw refuse("wrong_account", "You signed in to another account meanwhile. Start again.", { status: 403 });
    const tx = await store.take("signin", id);
    if (!tx || tx.state !== seen.state) throw mine();
    if (one("iss") !== tx.issuer) throw refuse("wrong_issuer", "The answer came from an unexpected provider. Nothing was connected.");
    const error = one("error"), code = one("code");
    if (error !== undefined) throw refuse(error === "access_denied" ? "denied" : "provider_error", error === "access_denied" ? "The connection was not allowed. Nothing was connected." : "The provider could not complete the connection.");
    if (!text(code)) throw refuse("bad_answer", "The provider's answer has no code. Start again.");

    // A code exchange is never repeated (6.4).
    let r; try { r = await post(tx.endpoints.token, tx.issuer, { grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: tx.verifier, ...(tx.create ? {} : { resource: tx.inbox }) }); }
    catch (e) { throw refuse("provider_error", "The provider did not answer. Start again.", { status: 502, cause: e }); }
    const t = r.json;
    if (r.status !== 200 || !t || typeof t !== "object") throw refuse("provider_error", "The provider refused to complete the connection. Start again.", { status: 502 });
    const tokens = { iss: tx.issuer, endpoints: tx.endpoints, refresh: t.refresh_token };
    let who, scopes;
    try {
      if (!text(t.access_token) || !text(t.refresh_token) || !/^bearer$/i.test(t.token_type)) throw new Error("a token is missing");
      who = await identity(tx, t);
      scopes = text(t.scope) ? [...new Set(t.scope.split(" "))].filter(x => tx.scopes.includes(x)) : [];
      if (!scopes.includes("agent:inbox")) throw new Error("the inbox was not granted");
    } catch (e) {
      if (text(t.refresh_token)) await revoke(tokens);
      throw refuse("identity", `The provider's answer does not match ${tx.create ? "the provider you chose" : "the address you typed"}. Nothing was connected.`, { status: 502, cause: e });
    }
    // The key is taken here and nowhere else (0001, section 5). No key, no actions, when the site requires one, when the
    // provider said it gives one (section 4), or when this account had one: a key never just goes away.
    const approvalKey = proofs && scopes.includes("agent:act") ? approvalKeyOf(who.claims, localOrigins) : null;
    const before = proofs ? (await store.get("proofkey", sha256(account)))?.value.thumbprint : undefined;
    if (proofs && !approvalKey && (proofs === "required" || tx.offersProofs || before)) scopes = scopes.filter(x => x !== "agent:act");
    const { handle, inbox, tenant } = who.agent;
    // An address says who somebody is as little as a telephone number does. If this account knew it with another agent
    // behind, the person is told (proposal 0013, section 6). Only this account: that others here knew it is their affair.
    const name = sha256(handle), agent = connectionId(tx.issuer, who.claims.sub), live = await connections.ofAccount(account);
    const known = (await store.get("address", sha256(account)))?.value.agents[name] ?? (live?.value.handle === handle ? live.id : undefined);
    // It fails only if this site could not keep what it holds against the connection before (section 8): then nothing is connected.
    let changed; if (change && who.claims[CHANGE_CLAIM] !== undefined) try { changed = await change.accept(who.claims[CHANGE_CLAIM], { issuer: tx.issuer, sub: who.claims.sub, handle, account }); } catch (e) { await revoke(tokens); throw e; }
    // A statement that does not count changes nothing: the connection is then a new one, as without it (proposal 0017, section 7).
    if (changed?.refused) onError(new Error(`a statement about a change of provider was not taken: ${changed.refused}`), "change");
    // The person moved the agent themselves, and the provider before says so: the address has the same owner behind.
    const addressChanged = known !== undefined && known !== agent && known !== changed?.id;
    // The provider's name for this connection, from here and never from a refresh (0003, section 4). One that was used
    // before names the earlier connection, and a notice about that one must not end this one.
    const named = grants && referenceOf(who.claims.agent_connection), ref = named && (await connections.get(agent))?.value.ref !== named && !await grants.get(grants.idOf({ iss: tx.issuer, sub: who.claims.sub, ref: named })) ? named : undefined;
    const value = { ...(changed?.from ? { changedFrom: changed.from } : {}), ...(ref ? { ref } : {}), ...(approvalKey ? { approvalKey } : {}), ...(addressChanged ? { addressChanged } : {}), ...tokens, sub: who.claims.sub, account, handle, version: tx.version, inbox, tenant, scopes, access: t.access_token, pinned: who.keys,
      grant: random(12), connectedAt: now(), refreshedAt: now(), maintainAt: now() + 7 * DAY };
    let other; try { other = await connections.link(value); } catch (e) { await revoke(tokens); throw e; }
    // The provider ended the earlier grant of this agent when it took the code (6.5).
    // Not the end of this new grant: the person may have pressed Disconnect already.
    try { await paid(agent, undefined, { keep: value.grant }); } catch (e) { onError(e, "replace"); }
    // The new connection stands, and nothing accepts the other one any more: a failure here is not a failure to connect.
    if (other) try { await end(other); } catch (e) { onError(e, "replace"); }
    // Once more, now that the connection before is over: what it was held for in the meantime comes along too.
    if (changed?.id) try { await change.carry(changed.id, { iss: tx.issuer, sub: who.claims.sub }); } catch (e) { onError(e, "change"); }
    try {
      for (let n = 0, id = sha256(account); n < 5; n++) {
        const held = await store.get("address", id), { [name]: old, ...rest } = held?.value.agents ?? {}, agents = { ...Object.fromEntries(Object.entries(rest).slice(-19)), [name]: agent }; // the last 20
        if (old === agent || (held ? await store.replace("address", id, held.version, { agents }) : await store.create("address", id, { agents }))) break;
      }
    } catch (e) { onError(e, "address"); }
    // For the site to know: a key that changed is a risk event (section 5). It outlives a disconnection.
    let keyChanged = false;
    if (approvalKey) {
      const mark = thumbprint(approvalKey.jwk), id = sha256(account);
      keyChanged = !!before && before !== mark;
      if (!await store.create("proofkey", id, { thumbprint: mark })) {
        const held = await store.get("proofkey", id);
        if (held) await store.replace("proofkey", id, held.version, { thumbprint: mark });
      }
    }
    // Only now, with every check passed and the connection made (0008, section 7). Not kept here: it goes to your code once.
    // One thing that was not asked for, or that does not fit, and none of it counts.
    const given = tx.ask?.sent ? readAnswer(tx.ask.request, t.authorization_details) : new Map();
    if (!given) onError(new Error("the provider's answer holds something that was not asked for, or that does not fit: none of it was taken"), "data");
    return { ...value, keyChanged, ...(tx.ask ? { asked: { name: tx.ask.name, transaction: tx.ask.transaction, given: given ?? new Map() } } : {}) };
  }

  // --- refresh: one at a time for each connection, also between instances (6.4) ------------------------
  const running = new Map();
  function refresh(held) {
    const key = `${held.id} ${held.value.grant}`;
    if (!running.has(key)) running.set(key, renew(held).finally(() => running.delete(key)));
    return running.get(key);
  }
  /** Answers the connection with a new access token, the suspended connection, or null if it ended. Throws if the provider cannot be reached. */
  async function renew({ id, value: old }) {
    const read = async () => { const c = await connections.get(id); return c?.value.grant === old.grant ? c : null; }, moved = c => !c || c.value.suspended || c.value.access !== old.access;
    // The lease outlives the work: nothing below starts a request later than 45 seconds in, and a request takes 10 at most.
    const lease = () => store.create("refresh", id, {}, { expiresAt: now() + 70_000 });
    for (let n = 0; !await lease(); n++) {
      if (n === 40) throw unavailable();
      await wait(250);
      const c = await read(); if (moved(c)) return c;
    }
    try {
      const c = await read(); if (moved(c)) return c; // another instance was faster
      const began = now(); let r, busy = 0;
      for (let n = 0; n < 3; n++) {
        if (n) { const s = Math.min(busy, 30); if (now() - began + s * 1000 > 45_000) break; if (s) await wait(s * 1000); }
        try { r = await post(old.endpoints.token, old.iss, { grant_type: "refresh_token", refresh_token: c.value.refresh, resource: old.inbox }); } catch { r = undefined; }
        if (r && r.status < 500) break;
        busy = r ? retryAfter(r.headers, now()) : 0;
      }
      if (!r || r.status >= 500) throw unavailable("The provider cannot be reached at the moment.", busy || 10);
      if (r.status === 429) throw unavailable("The provider asks us to wait.", retryAfter(r.headers, now()) || 30);
      const t = r.json;
      if (r.status === 200 && text(t?.access_token)) {
        const kept = await connections.update(id, old.grant, v => ({ ...v, refresh: text(t.refresh_token) ? t.refresh_token : v.refresh, access: t.access_token,
          scopes: text(t.scope) ? v.scopes.filter(x => t.scope.split(" ").includes(x)) : v.scopes, refreshedAt: now(), maintainAt: now() + 7 * DAY }));
        // Disconnected meanwhile: this token must not outlive it. If the agent is connected again, the provider ended this grant.
        if (!kept && text(t.refresh_token)) {
          const last = { ...old, refresh: t.refresh_token, refreshedAt: now() }, again = await connections.get(id);
          if (!again) await owe(id, last, now() + MINUTE);
          if (await revoke(last)) await paid(id, old.grant);
        }
        return kept;
      }
      if (t?.error === "invalid_grant") return await suspend({ id, value: old }, "ended");
      throw refuse("provider_error", "The provider refused to renew the connection.", { status: 502 });
    } finally { await store.take("refresh", id); }
  }
  const suspend = ({ id, value }, why) => connections.update(id, value.grant, v => ({ ...v, suspended: why }));

  return { start, finish, refresh, end, settle, paid, suspend };
}
