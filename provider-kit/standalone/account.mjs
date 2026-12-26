// The one account of a self-hosted provider: its passkeys, its sessions and its settings (section 8.2 rule 5).
// A company replaces this file with the accounts it already has. See "The interfaces" in ../README.md.
import { random, sha256 } from "../src/jose.mjs";
import { esc } from "../src/pages.mjs";
import { publicKey, verifyAssertion } from "../src/passkey.mjs";
import { network } from "../src/network.mjs";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const MINUTE = 60_000, HOUR = 60 * MINUTE, CHALLENGE = 5 * MINUTE;
/** A recovered passkey waits this long before it can approve anything. */
export const RECOVERY_DELAY = 72 * HOUR;
export const OWNER = "owner";

export const CREATE_SCRIPT = `"use strict";
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const text = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const button = document.querySelector("[data-create]");
button.addEventListener("click", async () => {
  const form = button.form, o = JSON.parse(button.dataset.create), say = form.querySelector("[data-say]");
  o.challenge = bytes(o.challenge); o.user.id = bytes(o.user.id);
  for (const c of o.excludeCredentials) c.id = bytes(c.id);
  try {
    const r = (await navigator.credentials.create({ publicKey: o })).response;
    form.elements.created.value = JSON.stringify({ clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.getAuthenticatorData()), publicKey: text(r.getPublicKey()) });
    form.submit();
  } catch { say.textContent = "The passkey was not created. You can try again."; }
});
`;

/** handles: more agents of the same person. asks: there is a page /ask. */
export function createAccount({ store, origin, rpId, name, handle, handles = [], asks = false, now = Date.now, secure = true, notify = async () => {}, onError = (e, where) => console.error(`[xagentconnect] ${where}: ${e.message}`), layout, asset }) {
  const cookie = secure ? "__Host-xac" : "xac", sha = v => createHash("sha256").update(v).digest();
  const get = async () => (await store.get("account", OWNER)) ?? { value: { passkeys: [], discoverable: true }, version: 0 };
  async function change(fn) {
    for (let n = 0; n < 10; n++) {
      const held = await get(), value = fn(structuredClone(held.value)); if (!value) return null;
      if (held.version ? await store.replace("account", OWNER, held.version, value) : await store.create("account", OWNER, value)) return value;
    }
    throw new Error("the account is changing too often");
  }

  /** Can sites find this handle? */
  const found = (a, h) => h === handle ? a.discoverable : !a.hidden?.includes(h);

  // --- codes from the terminal: whoever can run commands on this machine is the owner ----------------
  async function code() { const c = random(15); await store.take("setup", OWNER); await store.create("setup", OWNER, { hash: sha256(c) }, { expiresAt: now() + HOUR }); return c; }
  /** The code for the first passkey, or null if there is an account. */
  const setupCode = async () => (await get()).value.passkeys.length ? null : code();
  const recoveryCode = async () => { if (!(await get()).value.passkeys.length) throw new Error("there is no account yet: start the provider and use its setup code"); return code(); };

  // --- sessions ---------------------------------------------------------------------------------------
  const cookieOf = request => new RegExp(`(?:^|; )${cookie}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(request.headers.get("cookie") ?? "")?.[1];
  async function owner(request) {
    const id = cookieOf(request), s = id && (await store.get("session", sha256(id)))?.value;
    // A session ends with the passkey that opened it.
    return s && (await get()).value.passkeys.some(p => p.id === s.passkey) ? { id: OWNER, session: id, mayAddUntil: s.mayAddUntil ?? 0, passkey: s.passkey } : null;
  }
  async function signIn(passkey) { const id = random(); await store.create("session", sha256(id), { passkey }, { expiresAt: now() + 12 * HOUR }); return `${cookie}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secure ? "; Secure" : ""}`; }

  // --- ceremonies ---------------------------------------------------------------------------------------
  // A challenge carries its own proof, so that a visitor who only opens pages leaves nothing in the store. What is kept,
  // after everything else about the answer is right, is that it was used. The key lives as long as this process.
  const secret = randomBytes(32), seal = (head, purpose) => createHmac("sha256", secret).update(head).update(purpose).digest();
  function challenge(purpose) { const head = Buffer.alloc(24); randomBytes(16).copy(head); head.writeBigUInt64BE(BigInt(now() + CHALLENGE), 16); return Buffer.concat([head, seal(head, purpose)]).toString("base64url"); }
  function challengeOf(raw, purpose) {
    let c; try { c = String(JSON.parse(Buffer.from(JSON.parse(raw).clientDataJSON, "base64url")).challenge); } catch { throw new Error("a passkey is needed"); }
    const bytes = Buffer.from(c, "base64url"), head = bytes.subarray(0, 24);
    if (bytes.length !== 56 || bytes.toString("base64url") !== c || !timingSafeEqual(bytes.subarray(24), seal(head, purpose)) || Number(head.readBigUInt64BE(16)) <= now()) throw new Error("that confirmation is too old");
    return c;
  }
  const spend = async c => { if (!await store.create("challenge", sha256(c), {}, { expiresAt: now() + CHALLENGE })) throw new Error("that confirmation was used already"); };
  async function assertion(raw, purpose, { mature = false } = {}) {
    const c = challengeOf(raw, purpose), credentials = (await get()).value.passkeys.map(p => mature ? p : { ...p, usableFrom: undefined });
    verifyAssertion(raw, { challenge: c, origin, rpId, credentials, now: now() });
    await spend(c);
    return JSON.parse(raw).id;
  }
  async function created(raw, purpose) {
    const c = challengeOf(raw, purpose), a = JSON.parse(raw), client = JSON.parse(Buffer.from(a.clientDataJSON, "base64url")), data = Buffer.from(a.authenticatorData, "base64url");
    if (client.type !== "webauthn.create" || client.challenge !== c || client.origin !== origin || client.crossOrigin === true || !data.subarray(0, 32).equals(sha(rpId)) || (data[32] & 0x45) !== 0x45) throw new Error("the passkey was not created on this page, with user verification");
    const length = data.readUInt16BE(53), id = data.subarray(55, 55 + length).toString("base64url");
    if (!length || data.length < 55 + length) throw new Error("the passkey cannot be read");
    publicKey(a.publicKey); // it must be a key the kit can verify with
    await spend(c);
    return { id, publicKey: a.publicKey, addedAt: now() };
  }

  // --- tries ----------------------------------------------------------------------------------------------
  // Only failures count, and only for the network they came from: strangers cannot lock the owner out.
  const blocked = async key => !!await store.get("blocked", key);
  async function failure(key, max) { if (await store.count(`failed:${key}`, MINUTE) >= max) await store.create("blocked", key, {}, { expiresAt: now() + MINUTE }); }
  /** A notice about the account must not decide whether the page works. */
  const tell = event => Promise.resolve().then(() => notify({ ownerId: OWNER, url: `${origin}/account`, ...event })).catch(e => onError(e, "notify"));

  // --- pages --------------------------------------------------------------------------------------------
  const field = (n, v = "") => `<input type="hidden" name="${n}" value="${esc(v)}">`;
  const createButton = async (label, purpose) => { const { passkeys } = (await get()).value;
    return `${field("created")}<button type="button" class="main" data-create="${esc(JSON.stringify({ challenge: challenge(purpose), rp: { id: rpId, name }, user: { id: Buffer.from(sha256(handle)).toString("base64url"), name: handle, displayName: handle },
      pubKeyCredParams: [-7, -8, -257].map(alg => ({ type: "public-key", alg })), authenticatorSelection: { residentKey: "required", userVerification: "required" }, attestation: "none",
      excludeCredentials: passkeys.map(p => ({ type: "public-key", id: p.id })) }))}">${esc(label)}</button><p role="alert" data-say></p>`; };
  const passkeyButton = async (label, purpose, list = []) => `${field("assertion")}${field("decision")}<button type="button" class="main" data-passkey="${esc(JSON.stringify({ challenge: challenge(purpose), rpId, userVerification: "required", allowCredentials: list.map(p => ({ type: "public-key", id: p.id })) }))}">${esc(label)}</button><p role="alert" data-say></p>`;
  const csrf = o => sha256(`account\n${o.session}`);
  const html = (title, body, script, status = 200, headers = {}) => new Response(layout(title, body + (script ? `<script src="${script}"></script>` : "")), { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff",
    "x-frame-options": "DENY", "referrer-policy": "same-origin", "content-security-policy": "default-src 'none'; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...headers } });
  const go = (location, headers = {}) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...headers } });
  const safe = next => /^\/(authorize\?|connections(\/|$)|ask$)/.test(next ?? "") ? next : "/connections/";
  const date = t => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";

  async function fetch(request, form, { ip } = {}) {
    const url = new URL(request.url), p = url.pathname, post = request.method === "POST";
    if (p === "/") return go("/connections/");
    if (p === "/account/create.js") return new Response(CREATE_SCRIPT, { headers: { "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" } });
    if (!p.startsWith("/account")) return null;
    const f = post ? await form() : null, account = (await get()).value;
    if (post && request.headers.get("origin") !== origin) return html("That did not work", "<p>That form came from another site.</p>", null, 403);
    const failed = e => html("That did not work", `<p>${esc(e.message)}.</p><p><a href="/account">Back</a></p>`, null, 403);

    if (p === "/account/setup") {
      const recovery = account.passkeys.length > 0;
      if (!post) return html(recovery ? "Recover your account" : "Create your account", `<form method="post" action="/account/setup"><p>Your handle is <b>${esc(handle)}</b>.</p><label for="code">Code from the terminal</label><input id="code" name="code" autocomplete="off" required>
        ${recovery ? "<p>The new passkey can sign in now. It can approve after 72 hours, and until then any of your passkeys can cancel it.</p>" : ""}${await createButton("Create a passkey", "setup")}</form>`, "/account/create.js");
      const from = `setup:${network(ip)}`; if (await blocked(from)) return failed(new Error("too many tries: wait a minute"));
      const held = await store.get("setup", OWNER);
      if (!held || held.value.hash !== sha256(f.get("code") ?? "")) { await failure(from, 10); return failed(new Error("that code is not valid, or it is older than an hour")); }
      try {
        const passkey = await created(f.get("created"), "setup"); if (!await store.take("setup", OWNER)) throw new Error("that code was used already");
        let waits = false;
        await change(a => { waits = a.passkeys.length > 0; a.passkeys.push({ ...passkey, ...(waits ? { usableFrom: now() + RECOVERY_DELAY } : {}) }); return a; });
        if (waits) await tell({ type: "recovery_started" });
        return go("/account", { "set-cookie": await signIn(passkey.id) });
      } catch (e) { return failed(e); }
    }
    if (p === "/account/signin") {
      if (!account.passkeys.length) return go("/account/setup");
      const next = safe(post ? f.get("next") : url.searchParams.get("next"));
      if (!post) return html("Sign in", `<form method="post" action="/account/signin">${field("next", next)}${await passkeyButton("Sign in with passkey", "signin")}</form>`, asset);
      const from = `signin:${network(ip)}`; if (await blocked(from)) return failed(new Error("too many tries: wait a minute"));
      try { return go(next, { "set-cookie": await signIn(await assertion(f.get("assertion"), "signin")) }); } catch (e) { await failure(from, 30); return failed(e); }
    }
    const me = await owner(request); if (!me) return go("/account/signin");
    const usable = account.passkeys.filter(x => !(x.usableFrom > now()));
    if (!post && p === "/account") return html("Your account", `<p><b>${esc(handle)}</b></p><p><a href="/connections/">Messages and connected sites</a></p>${asks ? `<p><a href="/ask">Tell your agent what to do</a></p>` : ""}
      <h2>Passkeys</h2>${account.passkeys.map(x => `<section>Added ${date(x.addedAt)}${x.id === me.passkey ? " (in use now)" : ""}${x.usableFrom > now() ? `<p><b>Recovery under way.</b> This passkey can approve from ${date(x.usableFrom)}. If this was not you, cancel it.</p>
        <form method="post" action="/account/cancel">${field("csrf", csrf(me))}${field("id", x.id)}<button>Cancel this passkey</button></form>` : ""}</section>`).join("")}
      ${me.mayAddUntil > now() ? `<form method="post" action="/account/add">${field("csrf", csrf(me))}${await createButton("Create the new passkey", "add")}</form>` : `<form method="post" action="/account/confirm">${await passkeyButton("Add a passkey", "confirm", usable)}</form>`}
      <h2>Discovery</h2>${[handle, ...handles].map(h => { const on = found(account, h); return `<p>Sites ${on ? "can" : "cannot"} find ${esc(h)}. Sites already connected keep working either way.</p>
      <form method="post" action="/account/discovery">${field("csrf", csrf(me))}${field("handle", h)}<button>${on ? "Turn discovery off" : "Turn discovery on"}</button></form>`; }).join("")}
      <h2>Session</h2><form method="post" action="/account/signout">${field("csrf", csrf(me))}<button>Sign out</button></form>`, me.mayAddUntil > now() ? "/account/create.js" : asset);
    if (post && p === "/account/confirm") {
      try { await assertion(f.get("assertion"), "confirm", { mature: true }); } catch (e) { return failed(e); }
      const id = sha256(me.session), s = await store.get("session", id);
      if (s) await store.replace("session", id, s.version, { ...s.value, mayAddUntil: now() + 5 * MINUTE }, { expiresAt: now() + 12 * HOUR });
      return go("/account");
    }
    if (post && f.get("csrf") !== csrf(me)) return failed(new Error("that page was too old: open it again"));
    if (post && p === "/account/add") {
      if (!(me.mayAddUntil > now())) return failed(new Error("confirm with a passkey you already have first"));
      try { const passkey = await created(f.get("created"), "add"); await change(a => { a.passkeys.push(passkey); return a; }); await tell({ type: "passkey_added" }); return go("/account"); } catch (e) { return failed(e); }
    }
    if (post && p === "/account/cancel") { await change(a => ({ ...a, passkeys: a.passkeys.filter(x => !(x.id === f.get("id") && x.usableFrom > now())) })); return go("/account"); }
    if (post && p === "/account/discovery") {
      const h = f.get("handle") ?? handle; if (h !== handle && !handles.includes(h)) return failed(new Error("there is no such handle"));
      await change(a => h === handle ? { ...a, discoverable: !a.discoverable } : { ...a, hidden: found(a, h) ? [...(a.hidden ?? []), h] : a.hidden.filter(x => x !== h) }); return go("/account");
    }
    if (post && p === "/account/signout") { await store.take("session", sha256(me.session)); return go("/account/signin", { "set-cookie": `${cookie}=; Path=/; Max-Age=0${secure ? "; Secure" : ""}; HttpOnly; SameSite=Lax` }); }
    return html("Not found", "<p>There is nothing at this address.</p>", null, 404);
  }

  // The first agent keeps the id it always had. The others are named by their handle, so no id ever passes to another one.
  const all = async () => { const { value } = await get(); return value.passkeys.length ? [handle, ...handles].map(h => ({ id: h === handle ? "agent-1" : `agent:${h}`, ownerId: OWNER, handle: h, discoverable: found(value, h) })) : []; };
  const agent = async ok => (await all()).find(ok) ?? null;
  return {
    fetch, setupCode, recoveryCode,
    // What the kit asks for: these two objects are the whole connection between a product and the kit.
    agents: { byHandle: h => agent(a => a.handle === h), byId: id => agent(a => a.id === id), ofOwner: all },
    auth: { rpId, owner, signInUrl: next => `/account/signin?next=${encodeURIComponent(next)}`, passkeys: async () => (await get()).value.passkeys },
  };
}
