// A small reader of the vectors of proposal 0015, written from its text. It exists to check the vectors, not to be used:
// what it knows is in memory, it fetches nothing, and it answers one question.
//   node conformance/module-vectors.mjs --module 0015 -- node conformance/test/people-reader.mjs
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { normalizeHandle } from "../lib/handle.mjs";
import { decodeJwt, signingKeys, thumbprint, verifyEs256 } from "../lib/jwt.mjs";
import { validate } from "../lib/validate.mjs";
import { parseStrict } from "../../drafts/v0.2/site.mjs";

export const PEOPLE = "urn:agent-handle:ext:people:1";
const schema = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.3/schemas/${name}.schema.json`, import.meta.url), "utf8"));
export const fits = (name, v) => validate(schema(name), v).length === 0;
const attempt = f => { try { return f(); } catch { return undefined; } }, sha = v => createHash("sha256").update(v).digest("base64url");
const DAY = 24 * 3600, originOf = u => attempt(() => new URL(u).origin), json = type => /^application\/json *(;|$)/i.test(type ?? "");
const plain = u => attempt(() => new URL(u).href === u && !/[?#]/.test(u)) === true;
const wellFormed = v => typeof v === "string" ? v.isWellFormed() : v === null || typeof v !== "object" || Object.entries(v).every(([k, x]) => k.isWellFormed() && wellFormed(x));
const isAddress = v => attempt(() => normalizeHandle(v).handle) === v;

/** v0.1, 8.3: the current keys that a pinned one reaches, link by link. Without pins, all current ones. */
function trusted(current, pins, endorsements, issuer) {
  if (!pins) return current;
  const good = [...pins], links = [].concat(endorsements ?? []).flatMap(jws => attempt(() => ({ jws, ...decodeJwt(jws) })) ?? []).filter(t => t.header.typ === "agent-key+jwt" && t.claims.iss === issuer && signingKeys([t.claims.jwk]).length);
  for (let i = 0; i <= links.length; i++) for (const t of links) if (good.some(k => k.kid === t.header.kid && verifyEs256(t.jws, k)) && !good.some(k => thumbprint(k) === thumbprint(t.claims.jwk))) good.push(t.claims.jwk);
  return current.filter(k => good.some(g => thumbprint(g) === thumbprint(k)));
}

/** Section 4. documents: what each address answers, { status, content_type, body }; what is not in it does not answer.
 *  contact: the issuer and the keys that a contact is bound to; then the answer also says if it is suspended. */
function find(_, { address, documents, now, contact: c }) {
  const nothing = suspend => ({ issuer: null, inbox: null, ...(c ? { suspend } : {}) }), none = nothing(false), bad = nothing(true), host = attempt(() => normalizeHandle(address).host); if (!host) return none;
  const get = (url, most = 256 * 1024) => { const d = documents[url]; return d?.status === 200 && json(d.content_type) && Buffer.byteLength(d.body) <= most ? attempt(() => parseStrict(d.body)) : undefined; };
  const file = get(`https://${host}/.well-known/agent-client/people.json`, 4096); if (!file) return none; if (!fits("people-host", file) || (c && file.issuer !== c.issuer)) return bad;
  const { issuer } = file, meta = get(`${issuer}/.well-known/openid-configuration`); if (!meta) return none; if (!fits("people-provider-members", meta) || meta.issuer !== issuer) return bad;
  const own = u => plain(u) && originOf(u) === originOf(issuer), card = own(meta.agent_people_card_url) ? get(meta.agent_people_card_url) : {}, set = get(meta.jwks_uri); if (!card || !set) return none; if (!fits("people-card", card)) return bad;
  const inbox = card.supportedInterfaces.find(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0").url;
  // Whoever has the domain can serve the old keys and an inbox of their own. They cannot sign for it.
  const proof = card.capabilities.extensions.find(x => x.uri === PEOPLE).params.inbox_proof, t = attempt(() => decodeJwt(proof));
  const good = t && fits("people-inbox", { header: t.header, claims: t.claims }) && t.claims.iss === issuer && t.claims.inbox === inbox && t.claims.iat <= now + 30 && t.claims.exp > t.claims.iat && t.claims.exp - t.claims.iat <= DAY && t.claims.exp >= now - 30
    && trusted(signingKeys(set.keys), c?.keys, meta.agent_key_endorsements, issuer).some(k => k.kid === t.header.kid && verifyEs256(proof, k));
  return own(inbox) && good ? { issuer, inbox, ...(c ? { suspend: false } : {}) } : bad;
}

/** The registrable domain of an issuer or URL: the longest suffix of the list and one label more. */
const domainOf = (url, suffixes = []) => { const l = new URL(url).hostname.split("."), n = Math.max(1, ...suffixes.filter(x => l.join(".").endsWith(`.${x}`)).map(x => x.split(".").length)); return l.slice(-n - 1).join("."); };

/** Section 6.3, up to the one answer. hosts: what people.json of each host names; null is out of reach.
 *  bound_issuers have an open or waiting contact or a knock of ours, looked up here before any fetch: only their own limits count.
 *  limited_domains and limited_issuers are past their limits, no_fetch_left says that the budget of section 11 is used, and fresh_hosts is what a host says now, if not the same. */
function request({ provider, senders, hosts }, { headers, body: words, body_base64: raw, now, used_jti, used_messages, refused_issuers, bound_issuers = [], limited_issuers = [], limited_domains = [], no_fetch_left = false, fresh_hosts = {} }) {
  const t = attempt(() => decodeJwt(/^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1])), no = { status: 401 }, bytes = raw === undefined ? Buffer.from(words) : Buffer.from(raw, "base64"), body = attempt(() => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  if (bytes.length > 64 * 1024) return { status: 413 };
  if (!json(headers["content-type"])) return { status: 415 };
  if (!t || !fits("people-token", { header: t.header, claims: t.claims })) return no;
  const c = t.claims, keys = senders[c.iss]; if (c.aud !== provider.issuer || c.htu !== provider.inbox || c.exp - c.iat > 60 || c.exp <= c.iat || c.iat > now + 30 || c.exp < now - 30 || c.body_sha256 !== sha(bytes)) return no;
  const bound = bound_issuers.includes(c.iss); if (limited_issuers.includes(c.iss) || (!bound && limited_domains.includes(domainOf(c.iss)))) return { status: 429 };
  if (keys === null) return { status: 503 };
  if (!signingKeys(keys).some(k => k.kid === t.header.kid && verifyEs256(headers.authorization.slice(7), k)) || used_jti.some(u => u.iss === c.iss && u.jti === c.jti)) return no;
  if (refused_issuers.includes(c.iss)) return { status: 403 };
  const error = (code, reason) => ({ status: 200, code, ...(reason ? { reason } : {}) }), m = attempt(() => parseStrict(body));
  if (headers["a2a-version"] !== "1.0") return error(-32009);
  if (!(headers["a2a-extensions"] ?? "").split(",").some(x => x.trim() === PEOPLE)) return error(-32008);
  const any = m ?? attempt(() => JSON.parse(body)); if (any === undefined) return error(-32700);
  if (any === null || typeof any !== "object" || Array.isArray(any)) return error(-32600); if (m === undefined) return error(-32602, "MALFORMED");
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string" || !(typeof m.id === "string" || Number.isInteger(m.id))) return error(-32600);
  if (m.method === "GetTask") return error(-32001);
  if (/^(Create|Get|List|Delete)TaskPushNotificationConfigs?$/.test(m.method)) return error(-32003);
  if (["SendStreamingMessage", "SubscribeToTask", "ListTasks", "CancelTask", "GetExtendedAgentCard"].includes(m.method)) return error(-32004);
  if (m.method !== "SendMessage") return error(-32601);
  const msg = m.params?.message, x = msg?.metadata?.[PEOPLE];
  if (!wellFormed(m) || !fits("people-request", m) || !isAddress(x.from) || !isAddress(x.to)) return error(-32602, "MALFORMED");
  if (x.kind === "moved" && (!isAddress(x.old_address) || !isAddress(x.new_address))) return error(-32602, "MALFORMED");
  const { host } = normalizeHandle(x.from); let named = hosts[host]; if (named === null) return { status: 503 };
  // A copy can be older than a move: it is read once more before the answer is no.
  if (named !== c.iss) { if (no_fetch_left && !bound) return { status: 503 }; named = Object.hasOwn(fresh_hosts, host) ? fresh_hosts[host] : named; if (named === null) return { status: 503 }; if (named !== c.iss) return error(-32602, "SENDER_NOT_YOURS"); }
  const before = used_messages.find(u => u.iss === c.iss && u.message_id === msg.messageId); if (before && before.body_sha256 !== c.body_sha256) return error(-32602, "MESSAGE_ID_REUSED");
  return { status: 200, received: msg.messageId, new: !before };
}

/** Both forms of a name are one address (0013, section 6). */
const one = a => a.replace("@", ".");

/** Sections 7 and 9 at one provider, for one person. in: what came and passed 6.3, for whatever address. person: what the person
 *  tapped. found: what the check before a sending attempt found. delivery: how the sending of a `moved` ended. */
export function createPerson({ address, issuer, knocks = true, contact_day = 200, person_day = 1000, moved_day = 1000 }) {
  const contacts = new Map(), blocked = new Set(), hosts = new Set(), lastKnock = new Map(), ended = new Map(), sent = [], shown = []; let taken = [], toldLimit = -Infinity, toldDropped = -Infinity, said = [], later = [];
  const send = (kind, c, id, more = {}) => sent.push({ kind, to: c.peer, contact: id, ...more }), show = (what, id, more = {}) => shown.push({ what, contact: id, ...more });
  const isBlocked = a => blocked.has(one(a)) || [...hosts].some(h => one(a) === h || one(a).endsWith(`.${h}`));
  const openWith = (peer, states = ["open"]) => [...contacts].find(([, c]) => states.includes(c.state) && one(c.peer) === one(peer));
  const recent = (key, at, days) => lastKnock.has(key) && at - lastKnock.get(key) < days * DAY;
  function open(id, c) { for (const [i, o] of contacts) if (i !== id && one(o.peer) === one(c.peer) && ["open", "suspended", "asked", "knocked"].includes(o.state)) { o.replaced = o.state; o.state = "void"; o.by = id; } c.state = "open"; }
  /** A move made this a second contact with the same person: the lower identifier stays, here and there. */
  function merge(id, c, at) {
    for (const [i, o] of contacts) if (i !== id && one(o.peer) === one(c.peer)) {
      if (["asked", "knocked"].includes(o.state)) { o.replaced = o.state; o.state = "void"; }
      if (["open", "suspended"].includes(o.state) && c.state === "open") { const [low, out, gone] = i < id ? [i, id, c] : [id, i, o]; contacts.get(low).state = "open"; Object.assign(gone, { state: "void", into: low, mergedAt: at }); show("merged", low, { other: out }); }
    }
  }
  /** Limits are of code, and come before anything reads the text. The person hears of them once a day. */
  function room(id, at) {
    taken = taken.filter(t => at - t.at < DAY); if (taken.length < person_day && taken.filter(t => t.id === id).length < contact_day) return taken.push({ id, at }) > 0;
    if (at - toldLimit >= DAY) { toldLimit = at; show("limit", id); } return false;
  }
  /** Nobody who is blocked hears of a new address. With an own domain there is none. */
  const quietMove = (c, own) => isBlocked(c.peer) && own.new_address !== own.old_address;
  /** So many `moved` a day for one person; the rest waits. */
  function say(c, id, to, at) { said = said.filter(t => at - t < DAY); if (said.length >= moved_day) later.push({ c, id, to }); else { said.push(at); send("moved", { peer: to }, id, c.own); } }
  const flush = at => { const l = later; later = []; for (const m of l) if (m.c.state !== "ended" && !quietMove(m.c, m.c.own)) say(m.c, m.id, m.to, at); };
  /** Whoever moved in the last 30 days says so again where the peer goes. */
  const hand = (c, id, to, at) => { if (c.own && at - c.ownAt <= 30 * DAY && !quietMove(c, c.own)) say(c, id, to, at); };
  const from = (e, b) => b.peer === e.from && b.iss === e.iss;
  /** Is a knock of theirs, signed at `iat`, void by what they said to this one of ours? They said yes to it: their accept has the time, and without it their end. 30 s for clocks. */
  const made = (c, peer, iss, iat) => { const t = c.yes?.accept ?? c.yes?.end; return t !== undefined && c.yes.iss === iss && one(c.yes.peer) === one(peer) && iat <= t + 30; };
  /** Keeps the time of an answer to a knock of ours, also of one that changes nothing else, and lets go of the knocks that it makes void. */
  function answer(e, id, at, c) {
    if (!c?.ours || !from(e, c)) return; c.yes ??= { peer: e.from, iss: e.iss }; c.yes[e.kind] ??= e.iat ?? at;
    for (const o of contacts.values()) if (o.state === "asked" && made(c, o.peer, o.iss, o.iat)) Object.assign(o, { state: "void", replaced: "asked", by: id });
  }
  const come = {
    knock(e, id, at) {
      const early = ended.get(id); if (early && from(e, early) && at - early.at <= 37 * DAY) return;
      if ([...contacts.values()].some(c => made(c, e.from, e.iss, e.iat ?? at))) return;
      if (!knocks || contacts.has(id) || isBlocked(e.from) || recent(`in ${one(e.from)}`, at, 26) || [...contacts.values()].some(c => c.endedHere !== undefined && one(c.peer) === one(e.from) && at - c.endedHere < 30 * DAY)) return;
      const old = openWith(e.from, ["open", "suspended"])?.[1]; lastKnock.set(`in ${one(e.from)}`, at); contacts.set(id, { state: "asked", peer: e.from, iss: e.iss, at, iat: e.iat ?? at });
      show("knock", id, { from: e.from, provider: new URL(e.iss).host, reason: e.reason, known_contact: !!old, other_provider: !!old && old.iss !== e.iss, ...(old?.iss === e.iss && e.pinned === false ? { new_keys: true } : {}) });
    },
    accept(e, id, at, c) {
      answer(e, id, at, c);
      if (!from(e, c) && !c.before?.some(b => from(e, b))) { if (["waiting", "open"].includes(c.state)) (c.early ??= {})[`${e.from} ${e.iss}`] ??= "accept"; return; }
      const quiet = isBlocked(c.peer); if (quiet && c.state !== "waiting") return;
      const opened = () => { if (c.over) { c.state = "ended"; show("ended", id); } else if (!quiet) show("contact", id); };
      if (c.state === "waiting") { c.state = "open"; opened(); merge(id, c, at); return; }
      if (c.state === "knocked" && at - c.at <= 37 * DAY) { open(id, c); opened(); return; }
      // Two knocks that crossed, both accepted: the lower identifier stays, here and there, and speaks for the other. Only while the one that made this void is open.
      const other = c.state === "void" && c.replaced === "knocked" && !c.over ? contacts.get(c.by) : undefined; if (other?.state !== "open") return;
      const [low, away] = id < c.by ? [id, other] : [c.by, c]; if (low === id) { open(id, c); opened(); } Object.assign(away, { into: low, mergedAt: at });
    },
    message(e, id, at, c) {
      if (c.into && at - c.mergedAt <= 30 * DAY) { id = c.into; c = contacts.get(id); }
      if ((c.state === "open" || (c.state === "gone" && at - c.goneAt <= 30 * DAY)) && from(e, c) && !isBlocked(e.from) && room(id, at)) show("message", id, { from: e.from, text: e.text, ai_generated: e.ai_generated });
    },
    end(e, id, at, c) {
      answer(e, id, at, c);
      if (!c) { ended.set(id, { peer: e.from, iss: e.iss, at }); return; }
      if (c.into && at - c.mergedAt <= 30 * DAY) { id = c.into; c = contacts.get(id); }
      if (!from(e, c)) { if (["waiting", "open"].includes(c.state)) (c.early ??= {})[`${e.from} ${e.iss}`] = "end"; return; }
      if (["open", "waiting", "suspended"].includes(c.state) || (c.state === "gone" && at - c.goneAt <= 30 * DAY)) { c.state = "ended"; if (!isBlocked(c.peer)) show("ended", id); }
      else if (c.state === "asked") c.state = "withdrawn"; else if (c.replaced === "knocked" && !c.into) { // only who accepted this knock can end it: the contact that made it void is the same one
        c.over = true; const other = contacts.get(c.by); if (["open", "suspended"].includes(other?.state)) { other.state = "ended"; if (!isBlocked(c.peer)) show("ended", c.by); }
      } else if (c.state === "knocked") { c.state = "ended"; if (!isBlocked(c.peer)) show("ended", id); } else if (c.replaced === "knocked") c.over = true;
    },
    moved(e, id, at, c) {
      const gone = c.state === "gone", key = `${e.old_address} ${e.new_address} ${e.new_issuer}`, isNew = e.from === e.new_address && e.iss === e.new_issuer; if (gone && at - c.goneAt > 30 * DAY) return;
      // Said again after the contact moved: the accept may be lost.
      if (c.joined === key && isNew && from(e, c)) { if (["open", "waiting", "gone"].includes(c.state) || c.into) send("accept", c, id); return; }
      if (!(["open", "waiting", "suspended"].includes(c.state) || gone || c.endedHere !== undefined) || one(e.old_address) !== one(c.peer) || (e.new_address === e.old_address && e.new_issuer === c.iss)) return;
      // One pending move: the bound provider names it, and a new one counts. Before that, the last new address that spoke.
      const named = c.move?.old !== undefined && at - c.move.old <= 30 * DAY;
      if (from(e, c)) { if (!named || c.move.key !== key) { c.goes = (c.goes ?? []).filter(t => at - t < 30 * DAY); if (c.goes.length >= 2) return; c.goes.push(at); } } else if (!isNew || (named && c.move.key !== key)) return;
      if (c.move?.key !== key) c.move = { key, to: e.new_address };
      const half = c.move, first = (from(e, c) && half.old === undefined) || (isNew && (half.new === undefined || at - half.new >= DAY));
      if (from(e, c)) half.old = at; if (isNew) half.new = at;
      if (first && half.old !== undefined) hand(c, id, e.new_address, at);
      if (gone || half.old === undefined || half.new === undefined || Math.abs(half.old - half.new) > 30 * DAY) return;
      const quiet = isBlocked(c.peer); (c.before ??= []).push({ peer: c.peer, iss: c.iss }); c.peer = e.new_address; c.iss = e.new_issuer; c.joined = key; delete c.move;
      if (c.state === "ended") { send("end", c, id); return; }
      if (quiet) blocked.add(one(c.peer)); else show("moved", id, { address: c.peer, provider: new URL(c.iss).host });
      send("accept", c, id); if (c.state === "suspended") c.state = "open";
      const early = c.early?.[`${c.peer} ${c.iss}`]; if (early === "end") { c.state = "ended"; if (!quiet) show("ended", id); return; }
      if (early === "accept" && c.state === "waiting") { c.state = "open"; if (!quiet) show("contact", id); }
      merge(id, c, at);
    },
  };
  const tap = {
    knock({ to, to_issuer, contact, reason }, at) { if (openWith(to) || recent(`out ${one(to)}`, at, 30)) return; lastKnock.set(`out ${one(to)}`, at); const c = { state: "knocked", ours: true, peer: to, iss: to_issuer, at }; contacts.set(contact, c); send("knock", c, contact, { reason }); },
    accept({ contact }, at) { const c = contacts.get(contact); if (c?.state !== "asked" || at - c.at > 30 * DAY || isBlocked(c.peer)) return; open(contact, c); send("accept", c, contact); show("contact", contact); },
    write({ contact, text, ai_generated }) { const c = contacts.get(contact); if (c?.state === "open" && !isBlocked(c.peer)) send("message", c, contact, { text, ai_generated }); },
    end({ contact }, at) { const c = contacts.get(contact); if (!["open", "suspended", "knocked"].includes(c?.state)) return; const wire = c.state !== "suspended"; if (c.state !== "knocked") c.endedHere = at; c.state = "ended"; if (wire) send("end", c, contact); },
    block({ address: a, host }) { if (host) hosts.add(host); else blocked.add(one(a)); }, unblock({ address: a, host }) { if (host) hosts.delete(host); else blocked.delete(one(a)); },
    leave({ new_address, new_issuer }, at) {
      // A blocked contact stays behind as it is, and goes on being silent there.
      const own = { old_address: address, new_address, new_issuer };
      for (const [id, c] of contacts) if (c.state === "open" && !quietMove(c, own)) {
        Object.assign(c, { state: "gone", goneAt: at, ownAt: at, own, pending: new_address === address }); say(c, id, c.peer, at);
        if (c.move?.old !== undefined) hand(c, id, c.move.to, at);
      }
      if (new_address === address) ready();
    },
    arrive({ file }, at) {
      for (const a of file.blocked ?? []) blocked.add(one(a)); for (const h of file.blocked_hosts ?? []) hosts.add(h);
      for (const { contact, address: peer, issuer: iss } of file.contacts) { const c = { state: "waiting", peer, iss, ownAt: at, own: { old_address: file.old_address, new_address: file.new_address, new_issuer: file.new_issuer } }; if (quietMove(c, c.own)) continue; contacts.set(contact, c); say(c, contact, peer, at); }
    },
  };
  /** An own domain may name the new provider when no `moved` of the old one is still on its way. */
  const ready = () => { if (![...contacts.values()].some(c => c.pending)) shown.push({ what: "change_domain" }); };
  function found({ issuer: iss, pinned }, id, c) {
    if (c.state === "open" && (iss !== c.iss || !pinned)) { c.state = "suspended"; show("suspended", id); } else if (c.state === "suspended" && iss === c.iss && pinned) { c.state = "open"; show("contact", id); }
  }
  return {
    sent, shown, address, issuer,
    event(e) {
      flush(e.at); const c = contacts.get(e.contact); if (e.person) return tap[e.person](e, e.at);
      if (e.found) { if (c) found(e.found, e.contact, c); return; }
      // It fell out of a full queue: as if it had not come, but the person hears of it, once a day.
      if (e.dropped) { if (c?.state === "asked") { c.state = "dropped"; lastKnock.delete(`in ${one(c.peer)}`); if (e.at - toldDropped >= DAY) { toldDropped = e.at; shown.push({ what: "knocks_dropped" }); } } return; }
      if (e.delivery) { if (c?.pending) { c.pending = false; ready(); } return; }
      if (one(e.in.to) === one(address) && (["knock", "end"].includes(e.in.kind) || c)) come[e.in.kind]?.(e.in, e.contact, e.at, c);
    },
    open: () => [...contacts].filter(([, c]) => c.state === "open").map(([contact, c]) => ({ contact, address: c.peer, issuer: c.iss })).sort((a, b) => a.contact < b.contact ? -1 : 1),
  };
}
function contact({ provider }, { person, events }) { const p = createPerson({ issuer: provider.issuer, ...person }); for (const e of events) p.event(e); return { sent: p.sent, shown: p.shown, open: p.open() }; }

/** Section 7.3, before each attempt: may this go out? approved: what the person's one tap was for, or null. resolved: what section 4 finds now. */
function send(_, { contact: c, approved, resolved, now, message }) {
  const x = message.metadata[PEOPLE], no = { may_send: false };
  if (c.state === "open" && (resolved.issuer !== c.issuer || !resolved.pinned)) return { ...no, suspend: true };
  if (!approved || now - approved.at > 72 * 3600 || approved.message_id !== message.messageId || approved.to !== x.to || c.address !== x.to || approved.issuer !== resolved.issuer) return no;
  return { may_send: x.kind === "knock" ? ["none", "suspended"].includes(c.state) && approved.reason === x.reason : x.kind === "message" && c.state === "open" && c.id === message.contextId && message.parts.length === 1 && approved.text === message.parts[0].text };
}

/** Section 11: the undecided knocks that are kept, of those that came in this order. known: the domains this provider has seen; the
 *  others have a share of their own. shown: it is on the person's screen, and stays there. */
function queue(_, { most_known, most_new, suffixes, known, knocks }) {
  let kept = [];
  for (const k of knocks) {
    const domain = domainOf(k.iss, suffixes), isNew = !known.includes(domain); kept.push({ ...k, domain, isNew });
    const share = kept.filter(x => x.isNew === isNew); if (share.length <= (isNew ? most_new : most_known)) continue;
    // Out goes the oldest that is not shown, of the domain with most.
    const count = x => share.filter(y => y.domain === x.domain).length, free = share.filter(x => !x.shown), top = Math.max(...free.map(count)), out = free.find(x => count(x) === top); kept = kept.filter(x => x !== out);
  }
  return { kept: kept.map(k => k.contact), dropped: knocks.length - kept.length };
}

/** Section 11: what happens with each fetch that a stranger causes. for: the documents of an issuer, or people.json of the host of
 *  `from`. bound: the issuer that calls (by) has a contact here. again: the copy did not do. takes: how long it lasts; ok: whether it works. */
function fetches(_, { suffixes, for_each_domain, in_total, wanted }) {
  const made = [], did = [];
  for (const w of wanted) {
    const last = made.findLast(m => m.url === w.url), hour = made.filter(m => w.at - m.at < 3600), domain = domainOf(w.url, suffixes), use = w.for ?? "issuer";
    // The domain itself has its own counter, so that invented names and paths under it cannot use it up.
    const own = use === "host" ? new URL(w.url).hostname === domain : w.url === `https://${domain}`, counter = w.bound ? `bound ${w.by ?? w.url}` : `${use} ${own ? "itself" : "under"} ${domain}`;
    if (last && w.at < last.at + last.takes) did.push("join");
    else if (last && w.at - last.at < (!last.ok ? 600 : w.again ? 300 : 3600)) did.push(last.ok ? "copy" : "503");
    else if (hour.filter(m => m.counter === counter).length >= for_each_domain || (!w.bound && hour.filter(m => !m.bound && m.use === use).length >= in_total)) did.push("503");
    else { made.push({ ...w, use, counter }); did.push("fetch"); }
  }
  return { did };
}

/** Section 9: does the new provider take this file, and in which contacts does it say `moved`? keys: those that each issuer has now. */
function file({ provider }, { person, file: jws, keys, hosts, now }) {
  const no = { taken: false }, t = Buffer.byteLength(jws) <= 8 * 1024 * 1024 ? attempt(() => decodeJwt(jws)) : undefined, f = t?.claims; if (!t || t.header.typ !== "agent-people-contacts+jwt" || t.header.crit !== undefined || !fits("contacts-export", f)) return no;
  if (!signingKeys(keys[f.old_issuer]).some(k => k.kid === t.header.kid && verifyEs256(jws, k)) || f.new_address !== person || f.new_issuer !== provider.issuer) return no;
  const made = Date.parse(f.made_at) / 1000, named = attempt(() => hosts[normalizeHandle(f.old_address).host]); if (!(made <= now + 30 && now - made <= 30 * DAY)) return no;
  if (named !== f.old_issuer && !(f.old_address === f.new_address && named === f.new_issuer)) return no;
  const p = createPerson({ address: person, issuer: provider.issuer }); p.event({ person: "arrive", at: now, file: f }); return { taken: true, moved: p.sent.map(s => s.contact) };
}

/** Section 8: what a model may get of a request. ids: the provider's own identifiers for what the peers of each contact named. */
function local(_, { message, ids }) {
  const x = message.metadata[PEOPLE], contact = ids.contacts[message.contextId] ?? null, of = id => ids.messages[message.contextId]?.[id] ?? null;
  return { contact, message: of(message.messageId), kind: x.kind, ...(x.in_reply_to === undefined ? {} : { in_reply_to: of(x.in_reply_to) }), ...(x.about === undefined ? {} : { about: x.about.map(of).filter(i => i !== null) }) };
}

/** Section 12: what the sender does with an answer. attempts: how many got 401 before. */
function answer(_, { message_id, attempts_401 = 0, status, content_type, body }) {
  if (status === 401) return { does: attempts_401 ? "stop" : "repeat_once" }; if (status === 429 || status >= 500) return { does: "repeat" }; if (status !== 200) return { does: "stop" };
  const a = json(content_type) ? attempt(() => parseStrict(body)) : undefined; if (!a || !fits("people-answer", a)) return { does: "repeat" };
  if (a.error) return { does: [-32700, -32600, -32601, -32602, -32001, -32003, -32004, -32008, -32009].includes(a.error.code) ? "stop" : "repeat" };
  return a.result.message.parts[0].data.received === message_id ? { does: "stop", received: true } : { does: "repeat" };
}

export const readers = { find, request, contact, send, queue, fetches, file, local, answer };

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let text = ""; for await (const c of process.stdin) text += c;
  const { kind, given, input } = JSON.parse(text); console.log(JSON.stringify(readers[kind](given, input)));
}
