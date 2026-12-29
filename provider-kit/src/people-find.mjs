// People (proposal 0015, section 4): who serves an address, where its people inbox is, and what this provider publishes
// about its own. And the budget for what a stranger makes us fetch (section 11).
import { normalizeHandle } from "./handle.mjs";
import { decodeJwt, sha256, signingKeys, signJwt, thumbprint, verifiedBy } from "./jose.mjs";
import { parseIJson } from "./i-json.mjs";

export const PEOPLE = "urn:agent-handle:ext:people:1", INBOX_TYPE = "agent-people-inbox+jwt";
export const PEOPLE_FILE = "/.well-known/agent-client/people.json", METADATA = "/.well-known/openid-configuration";
export const INBOX_PATH = "/people/inbox", CARD_PATH = "/people/agent-card.json";
const HOUR = 3600, DAY = 24 * HOUR, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

/** An issuer as v0.1, 4.2 has it: https, nothing after the path, and written the way it is read. */
export function isIssuer(v) { try { const u = new URL(v); return typeof v === "string" && v.length <= 500 && u.protocol === "https:" && !u.username && !u.password && !/[?#\\\s]/.test(v) && (u.href === v || u.href === `${v}/`); } catch { return false; } }
/** An address of the origin of the issuer, without query, fragment or credentials. */
const ofIssuer = (v, issuer) => { try { const u = new URL(v); return typeof v === "string" && u.href === v && u.protocol === "https:" && u.origin === new URL(issuer).origin && !/[?#]/.test(v) && !u.username && !u.password; } catch { return false; } };

// --- what this provider publishes ---------------------------------------------------------------------------------
const PROOF_LIFE = 3 * HOUR;
/** The card of the people inbox, one for the whole provider. Its proof is signed again every hour: a copy lives for one, and a short one leaves a thief of the domain less. */
export function createCard({ issuer, name, keys, now }) {
  let made; const inbox = issuer + INBOX_PATH;
  return async () => {
    const s = Math.floor(now() / 1000), signer = keys.current();
    if (!made || s - made.at >= HOUR || s < made.at || made.kid !== signer.kid) made = { at: s, kid: signer.kid, proof: await signJwt(signer, INBOX_TYPE, { iss: issuer, inbox, iat: s, exp: s + PROOF_LIFE }) };
    return { name: `People inbox of ${name}`, description: "Takes contact requests and messages for the people of this provider", version: "1",
      supportedInterfaces: [{ url: inbox, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
      capabilities: { streaming: false, pushNotifications: false, extensions: [{ uri: PEOPLE, required: true, description: "Person to person, with permission first", params: { inbox_proof: made.proof } }] },
      securitySchemes: { provider: { httpAuthSecurityScheme: { scheme: "Bearer", bearerFormat: "JWT" } } }, securityRequirements: [{ schemes: { provider: { list: [] } } }],
      defaultInputModes: ["text/plain", "application/json"], defaultOutputModes: ["application/json"], skills: [{ id: "people", name: "Write to a person", description: "Delivers to the person, never to a tool", tags: ["people"] }] };
  };
}

// --- reading documents --------------------------------------------------------------------------------------------
const NO_ANSWER = Symbol("no answer");
/** One document: its JSON, null if there is an answer that is no good, NO_ANSWER if there is none. No redirect counts. */
async function read(get, url, limit) {
  let r; try { r = await get(url, { limit, timeout: 5000, headers: { accept: "application/json" } }); } catch (e) { return e?.code === "too_large" ? null : NO_ANSWER; }
  if (r.status === 429 || r.status >= 500) return NO_ANSWER;
  if (r.status !== 200 || !/^application\/json *(;|$)/i.test(r.headers.get("content-type") ?? "") || Buffer.byteLength(r.text) > limit) return null;
  try { const v = parseIJson(r.text); return isObject(v) ? v : null; } catch { return null; }
}
export const readHost = async (get, host) => { const d = await read(get, `https://${host}${PEOPLE_FILE}`, 4096); return d === NO_ANSWER ? { away: true } : { issuer: isIssuer(d?.issuer) ? d.issuer : null }; };
/** The metadata and the keys of an issuer: what a request of it needs. mayRead(url): is there room to fetch the keys there? They may be on the host of somebody else. */
export async function readIssuer(get, issuer, mayRead = async () => true) {
  const m = await read(get, `${issuer.replace(/\/$/, "")}${METADATA}`, 64 * 1024); if (m === NO_ANSWER) return { away: true };
  if (m?.issuer !== issuer || !isIssuer(issuer) || typeof m.jwks_uri !== "string" || !m.jwks_uri.startsWith("https://")) return { bad: true };
  if (!await mayRead(m.jwks_uri)) return { away: true };
  const j = await read(get, m.jwks_uri, 64 * 1024); if (j === NO_ANSWER) return { away: true };
  // Only what a key needs is kept: it goes into the books of our people.
  return { keys: signingKeys(j?.keys).filter(k => k.kid.length <= 500).slice(0, 20).map(({ kty, crv, x, y, kid }) => ({ kty, crv, x, y, kid })), endorsements: (Array.isArray(m.agent_key_endorsements) ? m.agent_key_endorsements : []).filter(x => typeof x === "string").slice(0, 100), card: m.agent_people_card_url ?? null };
}
export async function readCard(get, url) { const c = await read(get, url, 64 * 1024); return c === NO_ANSWER ? { away: true } : { card: c }; }

/** The inbox that a card names and proves, and the kid of the proof. Null if any check fails: the keys are checked by the caller. */
export function readInbox(card, issuer, now) {
  const list = Array.isArray(card?.supportedInterfaces) ? card.supportedInterfaces.filter(isObject) : [], first = list.find(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0");
  const ext = (Array.isArray(card?.capabilities?.extensions) ? card.capabilities.extensions : []).find(x => x?.uri === PEOPLE);
  if (!first || card.tenant !== undefined || list.some(i => i.tenant !== undefined) || !ofIssuer(first.url, issuer) || ext?.required !== true || !Array.isArray(card.defaultInputModes) || !card.defaultInputModes.includes("application/json")) return null;
  let t; try { t = decodeJwt(ext.params.inbox_proof); } catch { return null; } const { header: h, claims: c } = t;
  if (h.typ !== INBOX_TYPE || h.alg !== "ES256" || h.crit !== undefined || c.iss !== issuer || c.inbox !== first.url || !Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp)) return null;
  if (c.exp <= c.iat || c.exp - c.iat > DAY || c.iat > now + 30 || c.exp < now - 30) return null;
  return { inbox: first.url, proof: ext.params.inbox_proof, kid: h.kid };
}

/** The current keys that are pinned, or that a pinned one endorsed, step by step (v0.1, 8.3). */
export function reached({ issuer, keys, endorsements }, pins) {
  const trusted = new Map(signingKeys(pins).map(k => [thumbprint(k), k])); let left = endorsements.flatMap(jws => { try { const { header: h, claims: c } = decodeJwt(jws); return h.typ === "agent-key+jwt" && c.iss === issuer && signingKeys([c.jwk]).length ? [{ jws, jwk: c.jwk }] : []; } catch { return []; } });
  for (let more = true; more;) { more = false; for (const x of left) if ([...trusted.values()].some(k => verifiedBy(x.jws, [k]))) { trusted.set(thumbprint(x.jwk), x.jwk); left = left.filter(y => y !== x); more = true; } }
  return keys.filter(k => trusted.has(thumbprint(k)));
}

/**
 * Where to write to this address (section 4). source: { host(host), issuer(issuer), card(url) }, each like the functions
 * above. contact: { issuer, keys } if there is one: its issuer and its pinned keys count. Answers { issuer, inbox, keys,
 * suspend, away }, with null in inbox if nothing may be sent. away: a document did not answer, so try again.
 */
export async function findInbox(address, source, { now, contact } = {}) {
  const no = (more = {}) => ({ issuer: null, inbox: null, suspend: false, ...more }), bad = names => no({ suspend: !!contact, names }), away = () => no({ away: true });
  let host; try { ({ host } = normalizeHandle(address)); } catch { return bad(); }
  const h = await source.host(host); if (h.away) return away(); const { issuer } = h; if (!issuer || (contact && issuer !== contact.issuer)) return bad(issuer);
  const m = await source.issuer(issuer); if (m.away) return away(); if (m.bad || !ofIssuer(m.card, issuer)) return bad(issuer);
  const { away: gone, card } = await source.card(m.card); if (gone) return away();
  const found = readInbox(card, issuer, now), current = contact?.keys ? reached({ issuer, ...m }, contact.keys) : m.keys;
  if (!found || !verifiedBy(found.proof, current)) return bad(issuer);
  return { issuer, inbox: found.inbox, keys: current, suspend: false };
}

/**
 * Copies of documents and the budget of section 11. get({ url, kind, by, bound, own, again }, load): kind is "issuer" or
 * "host". bound: the issuer that causes it has a contact here, and pays from its own share. own: one of our people causes
 * it. again: a copy did not serve, so it is read once more, if the copy is 5 minutes old. load() answers { away: true } if
 * nothing answered, and gets mayRead(url) for what it finds on the way (readIssuer). Answers { value } or { busy: true }; told(what) hears "fetch", "copy", "join" or "503".
 */
export function createFetches({ store, now, registrableDomain, limits = {}, told = () => {} }) {
  const { eachDomain = 30, inTotal = 1000 } = limits, under = new Map(), WINDOW = HOUR * 1000, FAILED = 600_000, AGAIN = 300_000;
  const room = async (name, max) => await store.count(`people-fetch:${name}`, WINDOW) <= max;
  const domainOf = url => { const { hostname } = new URL(url); return registrableDomain(hostname) ?? hostname; };
  const mayRead = ({ url, bound, own }) => async other => own || bound || domainOf(other) === domainOf(url) || room(`keys:${domainOf(other)}`, eachDomain);
  async function allowed({ url, kind, by, bound, own }) {
    if (own) return true; if (bound) return room(`bound:${sha256(by ?? url)}`, eachDomain);
    if (await store.get("people-full", kind)) return false; // nothing is counted while the total is used up: an invented name costs a stranger nothing, and a counter is a record here
    const u = new URL(url), domain = domainOf(url), itself = u.hostname === domain && !u.port && (kind === "host" || u.href === `${url}/` || u.href === url && u.pathname === "/");
    if (!await room(`${kind}:${itself ? "" : "*."}${domain}`, eachDomain)) return false; if (await room(`${kind}s`, inTotal)) return true;
    await store.create("people-full", kind, {}, { expiresAt: now() + 60_000 }); return false;
  }
  return async function get(what, load) {
    const key = `${what.kind} ${what.url}`, id = sha256(key), at = now(), held = (await store.get("people-doc", id))?.value, age = held && at - held.at;
    if (under.has(key)) { told("join"); return under.get(key); }
    if (held?.away && at < held.at + FAILED && !what.own) { told("503"); return { busy: true }; }
    if (held && !held.away && age < WINDOW && (!what.again || age < AGAIN)) { told("copy"); return { value: held.value }; }
    // From here to `under.set` nobody else may start the same: what follows is one promise that all share.
    const work = (async () => {
      if (!await allowed(what)) { told("503"); return { busy: true }; }
      told("fetch"); const value = await load(mayRead(what)), record = value.away ? { at: now(), away: true } : { at, value };
      for (let n = 0; n < 5; n++) { const old = await store.get("people-doc", id); if (old ? await store.replace("people-doc", id, old.version, record, { expiresAt: at + WINDOW }) : await store.create("people-doc", id, record, { expiresAt: at + WINDOW })) break; }
      return value.away ? { busy: true, away: true } : { value };
    })().finally(() => under.delete(key));
    under.set(key, work); return work;
  };
}
