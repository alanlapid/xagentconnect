// Proposal 0018 (draft): two organizations, each with its own operator, share documents under one matter.
// A reference for reading and testing, not for production: memory store, plain HTTP, no real passkeys.
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { createServer } from "node:http";
import { decodeJwt, random, sha256, signJwt, verifiedBy } from "../../provider-kit/src/jose.mjs";
import { canonical, parseIJson } from "../../provider-kit/src/i-json.mjs";

export const EXTENSION = "urn:agent-handle:a2a:organizations:1";
const JWS_TYPE = "agent-organization+jwt";
const MAX_BODY = 64 * 1024, SKEW = 60, LIFE = 300, MAX_TERM = 366 * 86400;
const ID = /^[A-Za-z0-9_-]{8,64}$/, HASH = /^[A-Za-z0-9_-]{43}$/;

export class Refused extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}
const need = (ok, code, message) => { if (!ok) throw new Refused(code, message); };

export function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  return {
    jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, alg: "ES256", use: "sig", kid: random(9) },
    sign: bytes => sign("sha256", bytes, { key: privateKey, dsaEncoding: "ieee-p1363" }),
  };
}

/** What a member signs. A real operator would use the passkey of proposal 0001 for this. */
export const approvalBytes = statement => Buffer.from(`xac-org-approval-v1\n${canonical(statement)}`);
export const approve = (key, statement) => key.sign(approvalBytes(statement)).toString("base64url");

export function verifyLog(exported, jwk) {
  let prev = "";
  for (const [i, { hash, ...entry }] of exported.entries.entries()) {
    if (entry.seq !== i || entry.prev !== prev || sha256(canonical(entry)) !== hash) return false;
    prev = hash;
  }
  if (!verifiedBy(exported.head, [jwk])) return false;
  const head = decodeJwt(exported.head).claims;
  return head.matter === exported.matter && head.count === exported.entries.length && head.hash === prev;
}

export function createOrganization({ id, name, resolve, now = () => Math.floor(Date.now() / 1000), maxDocument = 50 * 1024 * 1024 }) {
  const key = keyPair();
  const members = new Map(), matters = new Map(), seen = new Map();

  const signer = { kid: key.jwk.kid, sign: key.sign };
  const matter = m => { const found = matters.get(m); need(found, "unknown_matter"); return found; };

  function log(m, event, detail = {}) {
    const entry = { seq: m.log.length, at: now(), prev: m.log.at(-1)?.hash ?? "", event, ...detail };
    m.log.push({ ...entry, hash: sha256(canonical(entry)) });
  }

  /** A member on this matter, not behind a wall, with a role that may do this. */
  function actor(m, memberId, action) {
    const who = members.get(memberId);
    need(who && who.active, "unknown_member");
    need(m.team.has(memberId), "not_on_matter");
    need(!who.walls.has(m.peer), "ethical_wall");
    if (action) need(m.policy[action]?.includes(who.role), "role_not_allowed");
    return who;
  }

  /** The member signed exactly this statement, once. */
  function approved(m, memberId, action, statement, signature) {
    const who = actor(m, memberId, action);
    const publicKey = createPublicKey({ key: who.jwk, format: "jwk" });
    need(typeof signature === "string" && verify("sha256", approvalBytes(statement), { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")), "bad_approval");
    const used = sha256(canonical(statement));
    need(!m.approvals.has(used), "approval_used");
    m.approvals.add(used);
    return { role: who.role, statement_sha256: used };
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

  async function send(peerId, m, claims) {
    const peer = await resolve(peerId);
    const jws = await token(peerId, claims);
    const response = await fetch(peer.url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", "a2a-version": "1.0", "a2a-extensions": EXTENSION },
      body: JSON.stringify({ jsonrpc: "2.0", id: random(8), method: "SendMessage", params: { message: {
        messageId: random(16), contextId: m.id, role: "ROLE_AGENT", extensions: [EXTENSION],
        parts: [{ data: { jws }, mediaType: "application/json" }],
      } } }),
    });
    const body = await response.json();
    need(!body.error, body.error?.data?.code ?? "peer_error");
    const answer = read(body.result.message.parts[0].data.jws, m.peerKeys, peerId);
    need(answer.answers === decodeJwt(jws).claims.jti && answer.matter === m.id, "wrong_receipt");
    return answer;
  }

  // ---- What the other organization asks of us ----

  const handlers = {
    async propose(c) {
      need(ID.test(c.matter ?? "") && !matters.has(c.matter), "bad_matter");
      need(c.terms?.from === c.iss && c.terms.to === id && Number.isInteger(c.terms.until) &&
        c.terms.until > now() && c.terms.until <= now() + MAX_TERM, "bad_terms");
      const card = await resolve(c.iss);
      matters.set(c.matter, newMatter(c.matter, c.iss, c.terms, card.keys, "proposed"));
      log(matters.get(c.matter), "matter_proposed_to_us", { by_role: c.approval.role, terms: c.terms });
      return { state: "proposed" };
    },
    accept(c, m) {
      need(m.state === "proposed_by_us" && canonical(c.terms) === canonical(m.terms), "bad_state");
      m.state = "open";
      log(m, "matter_accepted_by_peer", { by_role: c.approval.role });
      return { state: "open" };
    },
    share(c, m) {
      need(m.state === "open" && now() < m.terms.until, "matter_closed");
      const d = c.document;
      need(d && ID.test(d.id) && HASH.test(d.sha256) && Number.isInteger(d.size) && d.size > 0 && d.size <= maxDocument &&
        Number.isInteger(d.until) && d.until > now() && d.until <= m.terms.until &&
        typeof d.name === "string" && d.name.length <= 255 && !/[\x00-\x1f/\\]/.test(d.name) &&
        typeof d.mediaType === "string" && d.mediaType.length <= 100 && !m.inbox.has(d.id), "bad_document");
      m.inbox.set(d.id, { ...d, ended: false });
      log(m, "document_offered_to_us", { document: d.id, sha256: d.sha256, by_role: c.approval.role });
      return { state: "received", sha256: d.sha256 };
    },
    end(c, m) {
      if (c.document) {
        const d = m.inbox.get(c.document) ?? m.outbox.get(c.document);
        need(d, "unknown_document");
        d.ended = true;
        log(m, "document_ended_by_peer", { document: c.document });
      } else {
        m.state = "ended";
        log(m, "matter_ended_by_peer");
      }
      return { state: "ended" };
    },
  };

  const newMatter = (mid, peer, terms, peerKeys, state) => ({
    id: mid, peer, terms, peerKeys, state, team: new Set(), policy: {}, approvals: new Set(),
    outbox: new Map(), inbox: new Map(), log: [],
  });

  async function receive(body) {
    const message = body?.params?.message;
    need(body?.method === "SendMessage" && message?.extensions?.includes(EXTENSION), "not_supported");
    const jws = message.parts?.[0]?.data?.jws;
    need(typeof jws === "string", "bad_message");
    const hint = decodeJwt(jws).claims;
    need(typeof hint.iss === "string" && typeof hint.matter === "string", "bad_message");
    const existing = matters.get(hint.matter);
    if (existing) need(existing.peer === hint.iss, "unknown_matter"); // nobody else learns that it exists
    else need(hint.type === "propose", "unknown_matter");
    const claims = read(jws, existing ? existing.peerKeys : (await resolve(hint.iss)).keys, hint.iss);
    need(Object.hasOwn(handlers, claims.type), "unknown_type");
    const replayKey = `${claims.iss}\n${claims.jti}`, digest = sha256(jws), before = seen.get(replayKey);
    if (before) { need(before.digest === digest, "replay"); return before.answer; }
    const result = await handlers[claims.type](claims, existing);
    const answer = await token(claims.iss, { type: "receipt", answers: claims.jti, matter: claims.matter, ...result });
    seen.set(replayKey, { digest, answer });
    return answer;
  }

  /** The bytes go from the owner's operator to the other one, and only against a fresh proof of its key. */
  function serveDocument(mid, docId, proof) {
    const m = matter(mid);
    const c = read(proof, m.peerKeys, m.peer);
    need(c.type === "fetch" && c.matter === mid && c.document === docId, "wrong_token");
    const replayKey = `${c.iss}\n${c.jti}`;
    need(!seen.has(replayKey), "replay");
    seen.set(replayKey, {});
    const d = m.outbox.get(docId);
    need(d && m.state === "open" && !d.ended && now() < d.until && now() < m.terms.until, "not_available");
    log(m, "document_fetched_by_peer", { document: docId, sha256: d.sha256 });
    return d;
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
      reply(req.method === "GET" ? 403 : 200, { jsonrpc: "2.0", id: rpcId, error: { code: -32000, message: "refused", data: { code } } });
    }
  });

  const card = base => ({
    name, description: `Agent of ${name}`, version: "0.1.0",
    supportedInterfaces: [{ url: `${base}/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { extensions: [{ uri: EXTENSION, required: true, params: { organization: id, jwks: { keys: [key.jwk] } } }] },
    defaultInputModes: ["application/json"], defaultOutputModes: ["application/json"],
    skills: [{ id: "matters", name: "Matters", description: "Shares documents under an agreed matter", tags: ["organizations"] }],
  });

  return {
    id, key: key.jwk, server,

    // ---- What the organization's own people do ----
    addMember(memberId, { role, jwk }) { members.set(memberId, { role, jwk, active: true, walls: new Set() }); },
    removeMember(memberId) { const who = members.get(memberId); if (who) who.active = false; },
    wall(memberId, peerId) { members.get(memberId).walls.add(peerId); },
    /** Who works on a matter here, and which roles may open, share and end. Never leaves this operator. */
    staff(mid, { team, policy }) { const m = matter(mid); m.team = new Set(team); m.policy = policy; },

    /** Step 1: a local draft, so that there is something to staff and to sign. */
    draft(peerId, until) {
      const mid = random(16), terms = { from: id, to: peerId, until };
      matters.set(mid, newMatter(mid, peerId, terms, [], "draft"));
      return { matter: mid, statement: { action: "open", matter: mid, terms } };
    },
    async propose(mid, memberId, signature) {
      const m = matter(mid);
      need(m.state === "draft", "bad_state");
      const approval = approved(m, memberId, "open", { action: "open", matter: mid, terms: m.terms }, signature);
      m.peerKeys = (await resolve(m.peer)).keys; // pinned here: a later change of the card changes nothing
      m.state = "proposed_by_us";
      log(m, "matter_proposed", { member: memberId, role: approval.role, terms: m.terms });
      await send(m.peer, m, { type: "propose", matter: mid, terms: m.terms, approval });
    },
    openStatement(mid) { const m = matter(mid); return { action: "open", matter: mid, terms: m.terms }; },
    async accept(mid, memberId, signature) {
      const m = matter(mid);
      need(m.state === "proposed", "bad_state");
      const approval = approved(m, memberId, "open", this.openStatement(mid), signature);
      await send(m.peer, m, { type: "accept", matter: mid, terms: m.terms, approval });
      m.state = "open";
      log(m, "matter_accepted", { member: memberId, role: approval.role });
    },

    /** The statement that a member sees and signs: the exact file, for whom, until when. */
    prepare(mid, { name: fileName, mediaType, bytes, until }) {
      const m = matter(mid);
      need(bytes.length > 0 && bytes.length <= maxDocument, "bad_document");
      const document = { id: random(16), name: fileName, mediaType, size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("base64url"), until };
      m.outbox.set(document.id, { ...document, bytes: Buffer.from(bytes), ended: false, approved: false });
      return { document: document.id, statement: { action: "share", matter: mid, to: m.peer, document } };
    },
    async share(mid, memberId, statement, signature) {
      const m = matter(mid);
      need(m.state === "open" && now() < m.terms.until, "matter_closed");
      const d = m.outbox.get(statement?.document?.id);
      need(d && !d.approved, "unknown_document");
      const { bytes, ended, approved: _, ...document } = d;
      need(canonical(statement) === canonical({ action: "share", matter: mid, to: m.peer, document }), "statement_changed");
      const approval = approved(m, memberId, "share", statement, signature);
      d.approved = true;
      log(m, "document_shared", { document: d.id, sha256: d.sha256, member: memberId, role: approval.role });
      try {
        const receipt = await send(m.peer, m, { type: "share", matter: mid, document, approval });
        log(m, "peer_receipt", { document: d.id, sha256: receipt.sha256 });
      } catch (error) {
        d.ended = true; // not acknowledged: not served
        log(m, "share_failed", { document: d.id });
        throw error;
      }
    },
    /** The other side of a share: a member on the matter fetches the file and checks it. */
    async fetchDocument(mid, docId, memberId) {
      const m = matter(mid);
      actor(m, memberId);
      const d = m.inbox.get(docId);
      need(d && m.state === "open" && !d.ended && now() < d.until, "not_available");
      const peer = await resolve(m.peer);
      const proof = await token(m.peer, { type: "fetch", matter: mid, document: docId });
      const response = await fetch(new URL(`/documents/${mid}/${docId}`, peer.url),
        { headers: { authorization: `Bearer ${proof}` }, redirect: "error", signal: AbortSignal.timeout(30_000) });
      need(response.ok, "not_available");
      const parts = [];
      let size = 0;
      for await (const chunk of response.body) { size += chunk.length; need(size <= d.size, "wrong_file"); parts.push(chunk); }
      const bytes = Buffer.concat(parts);
      need(bytes.length === d.size && createHash("sha256").update(bytes).digest("base64url") === d.sha256, "wrong_file");
      log(m, "document_read", { document: docId, sha256: d.sha256, member: memberId });
      return { name: d.name, mediaType: d.mediaType, bytes };
    },
    /** One step, no signature: ending only ever takes access away. */
    async end(mid, memberId, docId) {
      const m = matter(mid);
      actor(m, memberId);
      if (docId) {
        const d = m.outbox.get(docId) ?? m.inbox.get(docId);
        need(d, "unknown_document");
        d.ended = true;
      } else m.state = "ended";
      log(m, docId ? "document_ended" : "matter_ended", { member: memberId, ...(docId && { document: docId }) });
      try { await send(m.peer, m, { type: "end", matter: mid, ...(docId && { document: docId }) }); return { told: true }; }
      catch { return { told: false }; }
    },
    state: mid => matter(mid).state,
    offered: mid => [...matter(mid).inbox.values()].map(d => ({ ...d })),
    async exportLog(mid) {
      const m = matter(mid);
      const entries = structuredClone(m.log);
      return { organization: id, matter: mid, entries,
        head: await signJwt(signer, "agent-organization-log+jwt", { iss: id, iat: now(), matter: mid, count: entries.length, hash: entries.at(-1)?.hash ?? "" }) };
    },
  };
}
