// Proposal 0018 (draft): two organizations, each with its own operator, share documents under one matter.
// A reference for reading and testing, not for production: a JSON file or memory as store, plain HTTP on localhost.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { decodeJwt, random, sha256, signJwt, verifiedBy } from "../../provider-kit/src/jose.mjs";
import { canonical, parseIJson } from "../../provider-kit/src/i-json.mjs";
import { publicKey, startOf, verifyAssertion } from "../../provider-kit/src/passkey.mjs";

export const EXTENSION = "urn:agent-handle:a2a:organizations:1";
const JWS_TYPE = "agent-organization+jwt";
const MAX_BODY = 64 * 1024, SKEW = 60, LIFE = 300, MAX_TERM = 366 * 86400;
const ID = /^[A-Za-z0-9_-]{8,64}$/, HASH = /^[A-Za-z0-9_-]{43}$/;
/** Lower case A-labels with a dot: one spelling per organization. */
const DOMAIN = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const MEDIA = /^[a-z0-9.+-]{1,64}\/[a-z0-9.+-]{1,64}$/;
/** No control, direction or invisible characters in what a person reads. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\/\\]/u;
/** What the other side says when it will never take this. Anything else may be worth sending again. */
const FINAL = new Set(["refused", "refused_by_rules", "bad_matter", "bad_terms", "bad_claims", "bad_state", "bad_document", "matter_closed", "too_many"]);
const MAX_HOPS = 4, MAX_PENDING = 20, MAX_FETCHES = 50, MAX_DOCUMENTS = 500;
const text = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max && !HIDDEN.test(v);
const id8 = v => typeof v === "string" && ID.test(v);
const only = (o, keys) => !!o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every(k => keys.includes(k));
const DOCUMENT = ["id", "name", "mediaType", "size", "sha256", "until"];
const goodDocument = (d, m, at, max) => only(d, DOCUMENT) && id8(d.id) && typeof d.sha256 === "string" && HASH.test(d.sha256) &&
  Number.isInteger(d.size) && d.size > 0 && d.size <= max && Number.isInteger(d.until) && d.until > at && d.until <= m.terms.until &&
  text(d.name, 255) && d.name !== "." && d.name !== ".." && typeof d.mediaType === "string" && MEDIA.test(d.mediaType);
/** What another operator says of its approver: a role and the digest of what was signed, nothing else. */
const goodApproval = a => only(a, ["role", "statement_sha256", "via"]) && text(a.role, 64) && typeof a.statement_sha256 === "string" && HASH.test(a.statement_sha256) &&
  Array.isArray(a.via) && a.via.length <= MAX_HOPS && a.via.every(r => text(r, 64));

export class Refused extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}
const need = (ok, code, message) => { if (!ok) throw new Refused(code, message); };

/** The operator's signing key. Keep `secret` where keys are kept: it is not part of the state. */
export function keyPair(secret) {
  const pair = secret ? createPrivateKey({ key: secret, format: "jwk" }) : generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  const { d, x, y } = pair.export({ format: "jwk" });
  const kid = secret?.kid ?? random(9);
  return {
    jwk: { kty: "EC", crv: "P-256", x, y, alg: "ES256", use: "sig", kid },
    secret: { kty: "EC", crv: "P-256", x, y, d, kid },
    sign: bytes => sign("sha256", bytes, { key: pair, dsaEncoding: "ieee-p1363" }),
  };
}

/** The WebAuthn challenge that stands for one statement: what the person's passkey signs. */
export const approvalChallenge = statement => sha256(`xac-org-approval-v1\0${canonical(statement)}`);

export function verifyLog(exported, jwk) {
  let prev = "";
  for (const [i, { hash, ...entry }] of exported.entries.entries()) {
    if (entry.seq !== i || entry.prev !== prev || sha256(canonical(entry)) !== hash) return false;
    prev = hash;
  }
  if (!verifiedBy(exported.head, [jwk])) return false;
  const { header, claims: head } = decodeJwt(exported.head);
  return header.typ === "agent-organization-log+jwt" && head.iss === exported.organization && head.matter === exported.matter && head.count === exported.entries.length && head.hash === prev;
}

const DAY = 86400;

/**
 * passkeys: { rpId, origin } of the page where members approve.
 * accepts: this organization's own rule for what arrives. A function of the configuration, so a restart never drops it.
 * store: fileStore(directory) to survive a restart; without it everything is in memory.
 */
export function createOrganization({ id, name, resolve, passkeys, accepts = () => true, store, signingKey,
  now = () => Math.floor(Date.now() / 1000), maxDocument = 50 * 1024 * 1024 }) {
  // Peers pin the public key: a new one at each start would break every open matter.
  need(!store || (signingKey?.d && signingKey.kid), "signing_key_required");
  const key = keyPair(signingKey);
  const saved = store?.load() ?? {};
  const fingerprint = sha256(canonical(key.jwk));
  need(!saved.key || saved.key === fingerprint, "wrong_signing_key"); // peers pinned the other one
  const members = new Map(saved.members), walls = new Map(saved.walls?.map(([m, list]) => [m, new Set(list)])), seen = new Map(saved.seen);
  /** What came in from others and who read it: the sequence rules need it. */
  const history = saved.history ?? [];
  const matters = new Map(saved.matters?.map(m => [m.id, { ...m, team: new Set(m.team), approvals: new Set(m.approvals),
    inbox: new Map(m.inbox), pending: new Map(m.pending),
    outbox: new Map(m.outbox) }]));

  /** Called before anything leaves and after anything changes. */
  function commit() {
    store?.save({
      key: fingerprint, members: [...members], walls: [...walls].map(([m, set]) => [m, [...set]]), seen: [...seen], history,
      matters: [...matters.values()].map(m => ({ ...m, team: [...m.team], approvals: [...m.approvals], inbox: [...m.inbox],
        pending: [...m.pending], outbox: [...m.outbox].map(([k, { bytes, ...d }]) => [k, store ? d : { ...d, bytes }]) })),
    });
  }

  const signer = { kid: key.jwk.kid, sign: key.sign };
  const matter = m => { const found = matters.get(m); need(found, "unknown_matter"); return found; };

  function log(m, event, detail = {}) {
    const entry = JSON.parse(JSON.stringify({ seq: m.log.length, at: now(), prev: m.log.at(-1)?.hash ?? "", event, ...detail }));
    m.log.push({ ...entry, hash: sha256(canonical(entry)) });
  }

  /** A member on this matter, not behind a wall, with a role that may do this. */
  function actor(m, memberId, action) {
    const who = members.get(memberId);
    need(who && who.active, "unknown_member");
    need(m.team.has(memberId), "not_on_matter");
    need(!walls.get(memberId)?.has(m.peer), "ethical_wall");
    if (action) need(m.policy[action]?.includes(who.role), "role_not_allowed");
    return who;
  }

  /** The member's passkey signed exactly this statement, with user verification, once. */
  function approved(m, memberId, action, statement, assertion) {
    const who = actor(m, memberId, action);
    try {
      verifyAssertion(assertion, { challenge: approvalChallenge(statement), origin: passkeys.origin, rpId: passkeys.rpId,
        credentials: who.passkeys, now: now() * 1000 });
    } catch { throw new Refused("bad_approval"); }
    const used = sha256(canonical(statement));
    need(!m.approvals.has(used), "approval_used");
    // The chain of who handed the authority on. A person signs here, so it has no hop.
    return { role: who.role, statement_sha256: used, via: [] };
  }

  const token = (aud, claims) => signJwt(signer, JWS_TYPE,
    { iss: id, aud, iat: now(), exp: now() + LIFE, jti: random(16), ...claims });

  /** A token of a peer: its pinned key, meant for us, fresh. */
  function read(jws, keys, from) {
    need(typeof jws === "string" && verifiedBy(jws, keys), "bad_signature");
    const { header, claims } = decodeJwt(jws);
    need(header.typ === JWS_TYPE && claims.iss === from && claims.aud === id, "wrong_token");
    need(Number.isInteger(claims.iat) && Number.isInteger(claims.exp) && claims.iat <= now() + SKEW && claims.exp >= now() - SKEW &&
      claims.exp - claims.iat <= LIFE && ID.test(claims.jti ?? ""), "stale_token");
    return claims;
  }

  /** Only public names reach the resolver. A real one must also refuse private addresses, and bound time and size. */
  async function find(peerId) {
    need(typeof peerId === "string" && DOMAIN.test(peerId), "bad_organization");
    return resolve(peerId);
  }

  async function capped(response, max, code) {
    const parts = [];
    let size = 0;
    for await (const chunk of response.body) { size += chunk.length; need(size <= max, code); parts.push(chunk); }
    return Buffer.concat(parts);
  }

  /** `still` runs after every wait and just before the bytes leave: what was ended or walled meanwhile is not sent. */
  async function send(peerId, m, claims, expect, still = () => {}) {
    const peer = await find(peerId);
    const jws = await token(peerId, claims);
    try { still(); } catch (error) { error.local = true; throw error; }
    commit(); // what we are about to say is on disk before it is said
    const response = await fetch(peer.url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", "a2a-version": "1.0", "a2a-extensions": EXTENSION },
      body: JSON.stringify({ jsonrpc: "2.0", id: random(8), method: "SendMessage", params: { message: {
        messageId: random(16), contextId: m.id, role: "ROLE_USER", extensions: [EXTENSION],
        parts: [{ data: { jws }, mediaType: "application/json" }],
      } } }),
    });
    const body = parseIJson((await capped(response, MAX_BODY, "peer_error")).toString("utf8"));
    if (body.error) {
      const code = body.error.data?.code;
      const refusal = new Refused(typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : "peer_error");
      refusal.final = FINAL.has(refusal.code);
      throw refusal;
    }
    let receipt, answer;
    try {
      receipt = body.result.message.parts[0].data.jws;
      answer = read(receipt, m.peerKeys, peerId);
    } catch { throw new Refused("wrong_receipt"); }
    need(answer.type === "receipt" && answer.answers === decodeJwt(jws).claims.jti && answer.matter === m.id && answer.state === expect, "wrong_receipt");
    if (claims.type === "share") need(answer.sha256 === claims.document.sha256, "wrong_receipt");
    log(m, "peer_receipt", { answers: claims.type, ...(claims.document && { document: claims.document.id ?? claims.document }), receipt_sha256: sha256(receipt) });
    return answer;
  }

  /** Is what was approved still allowed to leave? Asked again just before it does. */
  function still(m, claims, memberId) {
    const second = claims.type === "share" && m.outbox.get(claims.document.id)?.second;
    if (second) actor(m, second, "share");
    if (claims.type === "share") {
      const d = m.outbox.get(claims.document.id);
      need(m.state === "open" && d && !d.ended && now() < d.until && now() < m.terms.until, "matter_closed");
      actor(m, memberId, "share");
    } else if (claims.type !== "end") {
      need(m.state !== "ended", "matter_closed");
      actor(m, memberId, "open");
    }
  }

  /** Kept until the other side acknowledges it, so that a lost message or a lost answer can be sent again. */
  async function deliver(m, slot, claims, expect, memberId) {
    const job = { claims, expect, memberId };
    m.pending.set(slot, job);
    try { await send(m.peer, m, claims, expect, () => still(m, claims, memberId)); }
    catch (error) {
      // A listed "no" is final. A lost or unreadable answer, or any other error, can be sent again.
      if (error instanceof Refused && (error.final || error.local)) {
        if (m.pending.get(slot) === job) m.pending.delete(slot);
        log(m, "delivery_refused", { type: claims.type, ...(claims.document && { document: claims.document.id }), code: String(error.code).slice(0, 64) });
        const d = claims.document && m.outbox.get(claims.document.id);
        if (d) d.ended = true;
        // Our own member may no longer accept: the matter waits for another one.
        if (claims.type === "accept" && m.state === "accepting") {
          if (error.local) { m.state = "proposed"; m.approvals.delete(claims.approval.statement_sha256); }
          else m.state = "ended";
        }
      }
      throw error;
    }
    if (m.pending.get(slot)?.claims === claims) m.pending.delete(slot);
  }

  // ---- What the other organization asks of us. Every handler checks all of it, then changes, with no await between ----

  const handlers = {
    propose(c, old, card, jws) {
      need(id8(c.matter), "bad_matter");
      need(only(c.terms, ["from", "to", "until"]) && c.terms.from === c.iss && c.terms.to === id && Number.isInteger(c.terms.until) &&
        c.terms.until > now() && c.terms.until <= now() + MAX_TERM, "bad_terms");
      need(goodApproval(c.approval) && c.approval.statement_sha256 === sha256(canonical({ action: "open", matter: c.matter, terms: c.terms })), "bad_claims");
      if (old) { // the same proposal again, because our answer was lost
        need(old.proposal === canonical(c.approval) && old.state !== "ended", "bad_matter");
        return { state: "proposed" };
      }
      need([...matters.values()].filter(m => m.peer === c.iss && !m.opened && !m.ours && m.terms.until > now() && m.at > now() - 86400).length < MAX_PENDING, "too_many");
      const m = newMatter(c.matter, c.iss, c.terms, card.keys, "proposed");
      m.proposal = canonical(c.approval);
      log(m, "matter_proposed_to_us", { by_role: c.approval.role, via: c.approval.via, terms: c.terms, message_sha256: sha256(jws) });
      matters.set(m.id, m);
      return { state: "proposed" };
    },
    accept(c, m, _, jws) {
      need(now() < m.terms.until && canonical(c.terms) === canonical(m.terms) && goodApproval(c.approval) &&
        c.approval.statement_sha256 === sha256(canonical({ action: "open", matter: m.id, terms: m.terms })), "bad_state");
      if (m.state === "open" && m.ours) { // our answer was lost: the same acceptance again, or one by another of their people
        if (m.acceptance !== canonical(c.approval)) {
          log(m, "matter_accepted_by_peer", { by_role: c.approval.role, via: c.approval.via, message_sha256: sha256(jws) });
          m.acceptance = canonical(c.approval);
        }
        return { state: "open" };
      }
      need(m.state === "proposed_by_us", "bad_state");
      log(m, "matter_accepted_by_peer", { by_role: c.approval.role, via: c.approval.via, message_sha256: sha256(jws) });
      m.acceptance = canonical(c.approval);
      m.state = "open";
      m.opened = true;
      m.pending.delete("matter");
      return { state: "open" };
    },
    share(c, m, _, jws) {
      // "accepting": the other side already has our answer, although its receipt has not reached us.
      need((m.state === "open" || m.state === "accepting") && now() < m.terms.until, "matter_closed");
      const d = c.document;
      need(goodApproval(c.approval) && goodDocument(d, m, now(), maxDocument) && !m.outbox.has(d.id) &&
        c.approval.statement_sha256 === sha256(canonical({ action: "share", matter: m.id, to: id, document: d })), "bad_document");
      const had = m.inbox.get(d.id);
      const offer = canonical({ statement: c.approval.statement_sha256, role: c.approval.role, via: c.approval.via });
      if (had) { need(had.offer === offer && !had.ended, "bad_document"); return { state: "received", sha256: d.sha256 }; }
      need(m.inbox.size < MAX_DOCUMENTS, "too_many");
      // Both sides' rules hold: ours can only narrow what theirs allowed.
      need(accepts({ matter: m.id, document: structuredClone(d), role: c.approval.role, via: [...c.approval.via], from: m.peer }) === true, "refused_by_rules");
      log(m, "document_offered_to_us", { document: d.id, sha256: d.sha256, by_role: c.approval.role, via: c.approval.via, message_sha256: sha256(jws) });
      m.inbox.set(d.id, { ...d, offer, ended: false });
      return { state: "received", sha256: d.sha256 };
    },
    end(c, m, _, jws) {
      if (c.document !== undefined) {
        need(id8(c.document), "unknown_document");
        const d = m.inbox.get(c.document) ?? m.outbox.get(c.document);
        need(d && (m.inbox.has(c.document) || d.approved), "unknown_document");
        m.pending.delete(c.document);
        if (!d.ended) { d.ended = true; log(m, "document_ended_by_peer", { document: c.document, message_sha256: sha256(jws) }); }
      } else if (m.state !== "ended") {
        m.state = "ended";
        m.pending.clear();
        log(m, "matter_ended_by_peer", { message_sha256: sha256(jws) });
      }
      return { state: "ended" };
    },
  };

  /**
   * Rules on a sequence of actions, not on one alone. Either answers why a second person is needed:
   * the file came from another organization, or its sender read another organization's files in the last day.
   */
  function sequence(m, memberId, document) {
    const other = e => e.from !== m.peer;
    if (history.some(e => other(e) && e.sha256 === document.sha256) ||
      [...matters.values()].some(x => x.peer !== m.peer && [...x.inbox.values()].some(d => d.sha256 === document.sha256))) return "file_of_another_organization";
    if (history.some(e => other(e) && e.member === memberId && e.at > now() - DAY)) return "read_another_organization_today";
    return null;
  }

  const newMatter = (mid, peer, terms, peerKeys, state) => ({
    id: mid, peer, terms, peerKeys, state, team: new Set(), policy: {}, approvals: new Set(),
    outbox: new Map(), inbox: new Map(), log: [],
    pending: new Map(), at: now(), proposal: null, opened: false, ours: state === "draft",
  });

  async function receive(body) {
    const message = body?.params?.message;
    need(body?.jsonrpc === "2.0" && body.method === "SendMessage" && message?.extensions?.includes(EXTENSION) &&
      message.role === "ROLE_USER" && typeof message.messageId === "string", "not_supported");
    const jws = message.parts?.[0]?.data?.jws;
    need(typeof jws === "string", "bad_message");
    const hint = decodeJwt(jws).claims;
    need(typeof hint.iss === "string" && id8(hint.matter) && typeof hint.type === "string", "bad_message");
    const known = matters.get(hint.matter);
    // One refusal for "no such matter", "not yours" and "bad signature", so that none tells the others apart.
    let card, claims;
    try {
      need(known ? known.peer === hint.iss : hint.type === "propose", "refused");
      card = known ? { keys: known.peerKeys } : await find(hint.iss);
      claims = read(jws, card.keys, hint.iss);
    } catch { throw new Refused("refused"); }
    need(Object.hasOwn(handlers, claims.type), "unknown_type");
    const replayKey = `${claims.iss}\n${claims.jti}`, digest = sha256(jws), before = seen.get(replayKey);
    if (before) { need(before.digest === digest, "replay"); return answer(claims, before.outcome); }
    // Looked up again: a matter may have appeared while the card was fetched.
    const m = matters.get(claims.matter);
    need(m ? m.peer === claims.iss : claims.type === "propose", "refused");
    let outcome;
    try { outcome = { result: handlers[claims.type](claims, m, card, jws) }; }
    catch (error) { if (!(error instanceof Refused)) throw error; outcome = { refused: error.code }; }
    // Remembered before anything is awaited, refusals too: the same bytes get the same answer.
    seen.set(replayKey, { digest, outcome, until: claims.exp + SKEW });
    for (const [k, v] of seen) { if (v.until >= now()) break; seen.delete(k); }
    commit();
    return answer(claims, outcome);
  }

  async function answer(claims, outcome) {
    if (outcome.refused) throw new Refused(outcome.refused);
    return token(claims.iss, { type: "receipt", answers: claims.jti, matter: claims.matter, ...outcome.result });
  }

  /** The bytes go from the owner's operator to the other one, and only against a fresh proof of its key. */
  function serveDocument(mid, docId, proof) {
    const m = matters.get(mid);
    let c;
    try { need(m, "refused"); c = read(proof, m.peerKeys, m.peer); } catch { throw new Refused("refused"); }
    need(c.type === "fetch" && c.matter === mid && c.document === docId, "wrong_token");
    const replayKey = `${c.iss}\n${c.jti}`;
    need(!seen.has(replayKey), "replay");
    seen.set(replayKey, { until: c.exp + SKEW });
    const d = m.outbox.get(docId);
    need(d && d.approved && m.state === "open" && !d.ended && now() < d.until && now() < m.terms.until && d.fetches < MAX_FETCHES, "not_available");
    // Read first: a file that cannot be read costs no download and leaves no "fetched" in the log.
    const bytes = d.bytes ?? store.bytes(docId);
    d.fetches += 1;
    log(m, "document_fetched_by_peer", { document: docId, sha256: d.sha256 });
    commit();
    return { bytes };
  }

  const server = createServer(async (req, res) => {
    const reply = (status, value, type = "application/json") => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(type === "application/json" ? JSON.stringify(value) : value);
    };
    let rpcId = null;
    try {
      const url = new URL(req.url, "http://local");
      if (req.method === "GET" && url.pathname === "/.well-known/agent-card.json") return reply(200, card(`http://${req.headers.host}`));
      const doc = /^\/documents\/([A-Za-z0-9_-]{8,64})\/([A-Za-z0-9_-]{8,64})$/.exec(url.pathname);
      if (req.method === "GET" && doc) {
        const proof = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
        return reply(200, serveDocument(doc[1], doc[2], proof).bytes, "application/octet-stream");
      }
      need(req.method === "POST" && url.pathname === "/a2a", "not_found");
      need(req.headers["a2a-version"] === "1.0", "version_not_supported");
      need(String(req.headers["a2a-extensions"] ?? "").split(",").map(v => v.trim()).includes(EXTENSION), "extension_required");
      const chunks = [];
      let size = 0;
      for await (const chunk of req) { size += chunk.length; need(size <= MAX_BODY, "too_large"); chunks.push(chunk); }
      const body = parseIJson(Buffer.concat(chunks).toString("utf8"));
      rpcId = body?.id ?? null;
      const jws = await receive(body);
      reply(200, { jsonrpc: "2.0", id: rpcId, result: { message: {
        messageId: random(16), role: "ROLE_AGENT", extensions: [EXTENSION], parts: [{ data: { jws }, mediaType: "application/json" }],
      } } });
    } catch (error) {
      // One answer for every unexpected failure, so that nothing inside gets out.
      const code = error instanceof Refused ? error.code : "bad_request";
      const rpc = { version_not_supported: -32009, extension_required: -32008 }[code] ?? -32000;
      reply(req.method === "GET" ? 403 : 200, { jsonrpc: "2.0", id: rpcId, error: { code: rpc, message: "refused", data: { code } } });
    }
  });

  const card = base => ({
    name, description: `Agent of ${name}`, version: "0.1.0",
    supportedInterfaces: [{ url: `${base}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { extensions: [{ uri: EXTENSION, required: true, params: { organization: id, jwks: { keys: [key.jwk] } } }] },
    defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
    skills: [{ id: "matters", name: "Matters", description: "Shares documents under an agreed matter", tags: ["organizations"] }],
  });

  const api = {
    id, key: key.jwk, server,

    // ---- What the organization's own people do ----
    /** passkeys: [{ id, publicKey }], registered by your own product, as in the starter kit. */
    addMember(memberId, { role, passkeys: list }) {
      need(text(role, 64), "bad_role");
      // Kept in one form that survives being written down; what cannot be read is refused now, not let in later.
      const kept = list.map(p => ({ id: p.id, publicKey: publicKey(p.publicKey).export({ format: "jwk" }), usableFrom: startOf(p.usableFrom) }));
      members.set(memberId, { role, passkeys: kept, active: true });
    },
    removeMember(memberId) { const who = members.get(memberId); if (who) who.active = false; },
    /** Kept apart from the member, so that changing a role never lifts a wall. */
    wall(memberId, peerId) { need(DOMAIN.test(peerId), "bad_organization"); walls.set(memberId, (walls.get(memberId) ?? new Set()).add(peerId)); },
    /** Who works on a matter here, and which roles may open, share and end. Never leaves this operator. */
    staff(mid, { team, policy }) { const m = matter(mid); m.team = new Set(team); m.policy = policy; },

    /** Step 1: a local draft, so that there is something to staff and to sign. */
    draft(peerId, until) {
      need(DOMAIN.test(peerId), "bad_organization");
      need(Number.isInteger(until) && until > now() && until <= now() + MAX_TERM, "bad_terms");
      const mid = random(16), terms = { from: id, to: peerId, until };
      matters.set(mid, newMatter(mid, peerId, terms, [], "draft"));
      return { matter: mid, statement: { action: "open", matter: mid, terms: { ...terms } } };
    },
    /** Logged and signed for before it leaves. If it does not arrive, or the answer is lost, `retry` sends it again. */
    async propose(mid, memberId, signature) {
      const m = matter(mid);
      need(m.state === "draft", "bad_state");
      const approval = approved(m, memberId, "open", { action: "open", matter: mid, terms: m.terms }, signature);
      const card = await find(m.peer);
      need(m.state === "draft", "bad_state");
      m.peerKeys = card.keys; // pinned here: a later change of the card changes nothing
      m.state = "proposed_by_us";
      m.approvals.add(approval.statement_sha256);
      log(m, "matter_proposed", { member: memberId, role: approval.role, terms: m.terms });
      await deliver(m, "matter", { type: "propose", matter: mid, terms: m.terms, approval }, "proposed", memberId);
    },
    openStatement(mid) { const m = matter(mid); return { action: "open", matter: mid, terms: { ...m.terms } }; },
    async accept(mid, memberId, signature) {
      const m = matter(mid);
      need(m.state === "proposed" && now() < m.terms.until, "bad_state");
      const approval = approved(m, memberId, "open", this.openStatement(mid), signature);
      m.state = "accepting";
      m.approvals.add(approval.statement_sha256);
      log(m, "matter_accepted", { member: memberId, role: approval.role });
      await deliver(m, "matter", { type: "accept", matter: mid, terms: m.terms, approval }, "open", memberId);
      need(m.state !== "ended", "matter_closed"); // ended while we waited: it stays ended
      m.state = "open";
      m.opened = true;
    },
    /** Sends again whatever the other side has not acknowledged. */
    async retry(mid, memberId) {
      const m = matter(mid);
      actor(m, memberId);
      const failed = [];
      for (const [slot, job] of [...m.pending]) {
        if (m.pending.get(slot) !== job) continue; // ended while we were busy with another one
        const { claims, expect, memberId: approver } = job;
        try {
          await deliver(m, slot, claims, expect, approver);
          if (claims.type === "accept" && m.state === "accepting") { m.state = "open"; m.opened = true; }
        } catch (error) { failed.push(error); } // one that fails never holds back the others
      }
      if (failed.length) throw failed[0];
    },

    /** The statement that a member sees and signs: the exact file, for whom, until when. */
    prepare(mid, { name: fileName, mediaType, bytes, until }) {
      const m = matter(mid);
      need(m.state === "open", "matter_closed");
      const document = { id: random(16), name: fileName, mediaType, size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("base64url"), until };
      need(goodDocument(document, m, now(), maxDocument) && m.outbox.size < MAX_DOCUMENTS, "bad_document");
      store?.keep(document.id, bytes);
      m.outbox.set(document.id, { ...document, bytes: Buffer.from(bytes), ended: false, approved: false, fetches: 0 });
      return { document: document.id, statement: { action: "share", matter: mid, to: m.peer, document } };
    },
    /** second: { memberId, assertion } of another person, when a sequence rule asks for it. */
    async share(mid, memberId, statement, signature, second) {
      const m = matter(mid);
      need(m.state === "open" && now() < m.terms.until, "matter_closed");
      const d = m.outbox.get(statement?.document?.id);
      need(d && !d.approved && !d.ended, "unknown_document");
      const { bytes, ended, approved: _, fetches, second: __, ...document } = d;
      need(canonical(statement) === canonical({ action: "share", matter: mid, to: m.peer, document }), "statement_changed");
      const approval = approved(m, memberId, "share", statement, signature);
      // What happened before decides how much this takes: see `sequence`.
      const why = sequence(m, memberId, d);
      if (why) {
        // One device is one person, under whatever name it was registered.
        const mine = new Set(members.get(memberId).passkeys.flatMap(p => [p.id, canonical(p.publicKey)]));
        need(second && second.memberId !== memberId && !members.get(second.memberId)?.passkeys.some(p => mine.has(p.id) || mine.has(canonical(p.publicKey))), "second_approval_needed", why);
        approved(m, second.memberId, "share", { ...statement, second_to: memberId }, second.assertion);
        d.second = second.memberId;
        log(m, "second_approval", { why, member: second.memberId });
      }
      d.approved = true;
      m.approvals.add(approval.statement_sha256);
      log(m, "document_shared", { document: d.id, sha256: d.sha256, member: memberId, role: approval.role });
      await deliver(m, d.id, { type: "share", matter: mid, document, approval }, "received", memberId);
    },
    /** The other side of a share: a member on the matter fetches the file and checks it. */
    async fetchDocument(mid, docId, memberId) {
      const m = matter(mid);
      actor(m, memberId);
      const d = m.inbox.get(docId);
      need(d && m.state === "open" && !d.ended && now() < d.until, "not_available");
      const peer = await find(m.peer);
      const proof = await token(m.peer, { type: "fetch", matter: mid, document: docId });
      const response = await fetch(new URL(`/documents/${mid}/${docId}`, peer.url),
        { headers: { authorization: `Bearer ${proof}` }, redirect: "error", signal: AbortSignal.timeout(30_000) });
      need(response.ok, "not_available");
      const bytes = await capped(response, d.size, "wrong_file");
      need(bytes.length === d.size && createHash("sha256").update(bytes).digest("base64url") === d.sha256, "wrong_file");
      actor(m, memberId); // walled, removed or ended while it came in
      need(m.state === "open" && !d.ended, "not_available");
      history.push({ member: memberId, from: m.peer, sha256: d.sha256, at: now() });
      log(m, "document_read", { document: docId, sha256: d.sha256, member: memberId });
      return { name: d.name, mediaType: d.mediaType, bytes };
    },
    /** One step, no signature: anybody on the matter may, whatever the role, because ending only takes access away. */
    async end(mid, memberId, docId) {
      const m = matter(mid);
      actor(m, memberId);
      const told = m.state !== "draft" && (docId === undefined || !!(m.inbox.get(docId) ?? m.outbox.get(docId)?.approved));
      if (docId !== undefined) {
        const d = m.outbox.get(docId) ?? m.inbox.get(docId);
        need(d, "unknown_document");
        d.ended = true;
        m.pending.delete(docId);
      } else { m.state = "ended"; m.pending.clear(); }
      log(m, docId !== undefined ? "document_ended" : "matter_ended", { member: memberId, ...(docId !== undefined && { document: docId }) });
      commit(); // on disk before the other side is even looked up
      if (!told) return { told: false };
      try { await send(m.peer, m, { type: "end", matter: mid, ...(docId !== undefined && { document: docId }) }, "ended"); return { told: true }; }
      catch { return { told: false }; }
    },
    state: mid => matter(mid).state,
    offered: mid => [...matter(mid).inbox.values()].map(({ offer, ...d }) => ({ ...d })),
    async exportLog(mid) {
      const m = matter(mid);
      const entries = structuredClone(m.log);
      return { organization: id, matter: mid, entries,
        head: await signJwt(signer, "agent-organization-log+jwt", { iss: id, iat: now(), matter: mid, count: entries.length, hash: entries.at(-1)?.hash ?? "" }) };
    },
  };
  // Whatever a person does is written down when it ends, also when it ends badly.
  const changes = ["addMember", "removeMember", "wall", "staff", "draft", "propose", "accept", "retry", "prepare", "share", "fetchDocument", "end"];
  for (const name of changes) {
    const run = api[name];
    api[name] = (...args) => {
      const done = () => commit();
      let result;
      try { result = run.apply(api, args); } catch (error) { done(); throw error; }
      if (result instanceof Promise) return result.finally(done);
      done();
      return result;
    };
  }
  return api;
}
