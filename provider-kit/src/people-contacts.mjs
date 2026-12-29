// People (proposal 0015, sections 7, 9 and 11): what one person's contacts, knocks, blocks and moves do. It is a book of
// plain JSON and a function from an event to what changes. No network, no clock and no store: people.mjs has those.
import { isHandle } from "./handle.mjs";

const DAY = 24 * 3600;
export const TIMES = { knock: 30 * DAY, knockAgain: 26 * DAY, accept: 37 * DAY, mark: 37 * DAY, quiet: 30 * DAY, move: 30 * DAY, left: 30 * DAY, merged: 30 * DAY, day: DAY };
export const LIMITS = { knocksOut: 20, contactDay: 200, personDay: 1000, movedDay: 1000, mostKnown: 40, mostNew: 10, newAddresses: 2 };
const MARKS = 500, EARLY = 4, CLOCKS = 30;
/** What strangers can leave in a book without a tap of its person: knocks that they took back, addresses that knocked, and for each contact, how many of its moves a day get an answer. */
const TAKEN_BACK = 200, LAST = 1000, MOVES = 8;

/** One text for both forms of an address, bo@beta.example and bo.beta.example: for blocks and pairs, never to send to. */
export function person(address) {
  const [name, domain] = address.split("@"); if (domain !== undefined) return address;
  const dot = name.indexOf("."), rest = name.slice(dot + 1); return rest.includes(".") ? `${name.slice(0, dot)}@${rest}` : address;
}
export const samePerson = (a, b) => person(a) === person(b);
/** The host of an address, and for the host form also the domain above it: a block of a host covers both. */
const hostsOf = address => [...new Set([address.split("@").at(-1), person(address).split("@").at(-1)])];
export const hostOf = issuer => new URL(issuer).host;

export const newBook = (address, issuer, more = {}) => ({ address, issuer, knocksOn: true, contacts: {}, asked: {}, knocks: {}, blocked: [], blockedHosts: [], marks: [], quiet: {}, last: {}, days: {}, ...more });

/**
 * Which undecided knocks stay (section 11). knocks: oldest first, { id, domain, known, screen }. Known and new domains have
 * shares of their own; what is on the screen stays; the domain with most in a full share gives its oldest up.
 */
export function keepKnocks(knocks, { mostKnown = LIMITS.mostKnown, mostNew = LIMITS.mostNew } = {}) {
  const kept = [];
  for (const k of knocks) {
    kept.push(k); const share = kept.filter(x => x.known === k.known); if (share.length <= (k.known ? mostKnown : mostNew)) continue;
    const held = x => share.filter(y => y.domain === x.domain).length, free = share.filter(x => !x.screen), most = Math.max(...free.map(held));
    kept.splice(kept.indexOf(free.find(x => held(x) === most)), 1);
  }
  return kept;
}

/** May this go out now (7.3)? contact: { id, state, address, issuer }, approved: what the one tap was for, resolved: what the address leads to at this attempt. */
export function maySend({ contact, approved, now, message, meta, resolved }) {
  const no = { may_send: false }, knock = meta.kind === "knock";
  if (!knock && contact.state === "open" && (resolved.issuer !== contact.issuer || !resolved.pinned)) return { may_send: false, suspend: true };
  if (!approved || now - approved.at > 72 * 3600 || approved.message_id !== message.messageId || approved.to !== meta.to || approved.issuer !== resolved.issuer || contact.id !== message.contextId || contact.address !== meta.to) return no;
  if (knock) return contact.state === "none" && approved.reason === meta.reason && approved.text === undefined ? { may_send: true } : no;
  return contact.state === "open" && contact.issuer === approved.issuer && typeof approved.text === "string" && approved.text === message.parts[0].text ? { may_send: true } : no;
}

/**
 * Applies one event to the book. Answers { sent, shown }: what goes out, and what the person is told. The book is changed
 * in place: whoever calls keeps it only if it could be written.
 *   { at, contact, in: { kind, from, to, iss, ... } }  a request that passed section 6.3, for anybody
 *   { at, contact, person: "knock" | "accept" | "write" | "end" | "block" | "unblock" | "leave" | "arrive" | "ignore", ... }
 *   { at, contact, found: { issuer, pinned, keys } }   what the check before an attempt found
 *   { at, contact, delivery: "received" | "expired" }  how the sending of a `moved` or an `accept` ended (`of`)
 *   { at, contact, dropped: true }, { at }             a knock that fell out of the queue; only the time passes
 */
export function step(book, e, { limits = LIMITS, known = () => true, domainOf = hostOf } = {}) {
  const { at } = e, sent = [], shown = [], b = book;
  const within = (t, span) => t !== undefined && at - t <= span, contact = id => Object.hasOwn(b.contacts, id) ? b.contacts[id] : undefined;
  const asked = id => Object.hasOwn(b.asked, id) ? b.asked[id] : undefined, knock = id => Object.hasOwn(b.knocks, id) ? b.knocks[id] : undefined;
  const isBlocked = a => b.blocked.some(x => samePerson(x, a)) || hostsOf(a).some(h => b.blockedHosts.includes(h));
  const send = (c, kind, to, issuer, more = {}) => sent.push({ kind, to, contact: c.id, ...more, wire: { from: c.mine ?? b.address, issuer } });
  const tell = (what, id, more = {}) => shown.push({ what, ...(id === undefined ? {} : { contact: id }), ...more });
  /** Counts one more in a window of a day that starts with its first. */
  const count = (name, max) => { const d = Object.hasOwn(b.days, name) && at - b.days[name].from < TIMES.day ? b.days[name] : (b.days[name] = { from: at, n: 0 }); return d.n < max ? (d.n++, true) : false; };
  const oncePerDay = (name, f) => { if (count(name, 1)) f(); };
  const live = c => ["open", "waiting", "suspended", "left"].includes(c.state), openWith = (a, not) => Object.values(b.contacts).find(c => c.id !== not && c.state === "open" && samePerson(c.address, a));
  const gone = (c, state, more) => { delete c.pending; delete c.early; Object.assign(c, { state, at }, more); };

  // --- a contact begins ------------------------------------------------------------------------------------------
  function merge(one, other) { // two contacts for one pair: the lower identifier stays, compared by bytes
    const [stays, goes] = one.id < other.id ? [one, other] : [other, one]; gone(goes, "merged", { into: stays.id }); return { stays, goes };
  }
  /** By a knock that one of the two accepted. */
  function begin(id, { address, issuer, mine, keys }, others) {
    for (const c of Object.values(b.contacts)) if (c.id !== id && live(c) && samePerson(c.address, address) && !others?.includes(c.id)) gone(c, "replaced");
    for (const [k, x] of Object.entries(b.knocks)) if (k !== id && samePerson(x.from, address)) { x.state = "void"; }
    b.contacts[id] = { id, address, issuer, mine, keys, state: "open", since: at };
    delete b.quiet[person(address)]; if (!isBlocked(address)) tell("contact", id); return b.contacts[id];
  }

  // --- moves (section 9) -----------------------------------------------------------------------------------------
  /** Where the person of this book went, or came from: what our own `moved` says about it. */
  const ownMove = c => c.state === "left" ? within(b.left.at, TIMES.left) && { old_address: c.mine ?? b.address, new_address: b.left.new_address, new_issuer: b.left.new_issuer } : c.state === "waiting" && c.move;
  const queueMove = (c, to, issuer, again = false) => { const held = (b.moves ??= []).find(m => m.contact === c.id && m.to === to && m.issuer === issuer); if (held) held.again &&= again; else b.moves.push({ contact: c.id, to, issuer, again }); };
  /** A peer that repeats its move without end uses up neither the day of the others nor the book. */
  const answersMove = c => count(`moves ${c.id}`, MOVES);
  function flush() {
    if (!b.moves?.length) return; const later = [];
    for (const m of [...b.moves.filter(x => !x.again), ...b.moves.filter(x => x.again)]) {
      const c = contact(m.contact), move = c && ownMove(c); if (!move || (isBlocked(c.address) && move.old_address !== move.new_address)) continue;
      if (!count("moved", limits.movedDay)) { later.push(m); continue; }
      send(c, "moved", m.to, m.issuer, move); c.said = at;
    }
    b.moves = later;
  }
  function moved(c, x) {
    const { from, iss, new_address: address, new_issuer: issuer } = x, J = c.joined;
    // The same again after it was joined: the answer may be lost.
    if (J && from === c.address && iss === c.issuer && J.old === person(x.old_address) && address === c.address && issuer === c.issuer) {
      if (!answersMove(c)) return;
      if (c.state === "ended") return send(c, "end", c.address, c.issuer);
      if (c.state === "left" && J.at >= b.left.at) { if (!isBlocked(c.address)) queueMove(c, c.address, c.issuer); return; }
      return send(c, "accept", c.address, c.issuer);
    }
    if (!samePerson(x.old_address, c.address) || (address === c.address && issuer === c.issuer)) return;
    const bound = from === c.address && iss === c.issuer, coming = from === address && iss === issuer; if (!bound && !coming) return;
    let p = c.pending; if (p) { if (!within(p.old, TIMES.move)) delete p.old; if (!within(p.new, TIMES.move)) delete p.new; if (p.old === undefined && p.new === undefined) p = undefined; }
    const same = p?.address === address && p.issuer === issuer;
    if (bound) {
      if (!(same && p.old !== undefined)) {
        c.named = (c.named ?? []).filter(t => at - t < TIMES.move); if (c.named.length >= limits.newAddresses) return;
        c.named.push(at); p = same ? p : { address, issuer };
      }
      p.old = at;
    } else { if (p?.old !== undefined && !same) return; p = same ? p : { address, issuer }; p.new = at; p.keys = x.keys; }
    c.pending = p; const blocked = isBlocked(c.address), joined = p.old !== undefined && p.new !== undefined;
    // Both on the move: whoever comes from there learns where this person went, once for each statement.
    if (p.old !== undefined && ownMove(c) && !blocked && answersMove(c)) queueMove(c, address, issuer);
    if (!joined) return;
    c.before = { address: c.address, issuer: c.issuer }; c.joined = { old: person(c.address), at }; Object.assign(c, { address, issuer, keys: p.keys }); delete c.pending;
    if (blocked && !isBlocked(address)) b.blocked.push(address);
    if (c.state === "ended") return send(c, "end", address, issuer);
    if (c.state === "suspended") c.state = "open";
    if (c.state !== "left") { if (!blocked) tell("moved", c.id, { address, provider: hostOf(issuer) }); flush(); send(c, "accept", address, issuer); }
    const early = c.early ?? []; delete c.early; for (const y of early) if (y.from === address && y.iss === issuer) (y.kind === "end" ? ended : opened)(c, y);
    settle(c);
  }
  function settle(c) { const other = c.state === "open" && openWith(c.address, c.id); if (other) { const { stays, goes } = merge(c, other); if (!isBlocked(c.address)) tell("merged", stays.id, { other: goes.id }); } }
  function opened(c, x) { c.state = "open"; c.keys = x.keys ?? c.keys; if (!isBlocked(c.address)) tell("contact", c.id); }
  function ended(c) { const quiet = isBlocked(c.address) || c.state === "left"; gone(c, "ended", { by: "peer" }); if (!quiet) tell("ended", c.id); }

  // --- what comes from outside -----------------------------------------------------------------------------------
  const mark = x => { b.marks = b.marks.filter(m => within(m.at, TIMES.mark)); b.marks.push({ id: e.contact, from: x.from, iss: x.iss, at }); if (b.marks.length > MARKS) b.marks.shift(); };
  const marked = x => b.marks.some(m => m.id === e.contact && m.from === x.from && m.iss === x.iss && within(m.at, TIMES.mark));
  /** They accepted this knock of ours, says their `accept` or, before that is here, their `end`: what they knocked until then is void, whatever became of ours (7.2). */
  const isVoid = (k, from, iss, iat) => k.over !== undefined && k.issuer === iss && samePerson(k.to, from) && iat <= (k.taken ?? k.over) + CLOCKS;
  function heard(x) {
    const k = asked(e.contact); if (!k || x.from !== k.to || x.iss !== k.issuer) return; const iat = x.iat ?? at;
    if (x.kind === "accept") k.taken ??= iat; k.over ??= iat; k.heard ??= at;
    for (const y of Object.values(b.knocks)) if (y.state === "waits" && isVoid(k, y.from, y.iss, y.iat ?? y.at)) y.state = "void";
  }
  const isPeer = (c, x) => x.from === c.address && x.iss === c.issuer;
  const early = (c, x) => { if (live(c) && !isPeer(c, x)) c.early = [...(c.early ?? []).slice(1 - EARLY), { kind: x.kind, from: x.from, iss: x.iss, ...(x.keys ? { keys: x.keys } : {}) }]; };
  const incoming = {
    knock(x) {
      const who = person(x.from), last = b.last[who];
      if (!b.knocksOn || b.left || isBlocked(x.from) || contact(e.contact) || asked(e.contact) || knock(e.contact) || marked(x)) return;
      if (Object.values(b.asked).some(k => isVoid(k, x.from, x.iss, x.iat ?? at))) return; // it only comes late
      if ((b.quiet[who] !== undefined && at - b.quiet[who] < TIMES.quiet) || (last !== undefined && at - last < TIMES.knockAgain)) return;
      const have = Object.values(b.contacts).find(c => live(c) && samePerson(c.address, x.from)), newKeys = x.pinned === false && have?.issuer === x.iss;
      b.last[who] = at; b.knocks[e.contact] = { id: e.contact, from: x.from, iss: x.iss, mine: x.to, reason: x.reason, at, iat: x.iat ?? at, state: "waits", known: known(x.iss), keys: x.keys, ...(newKeys ? { new_keys: true } : {}) };
      const waiting = Object.values(b.knocks).filter(k => k.state === "waits" && within(k.at, TIMES.knock)).sort((m, n) => m.at - n.at);
      const kept = keepKnocks(waiting.map(k => ({ id: k.id, domain: domainOf(k.iss), known: k.known, screen: k.screen })), limits); for (const k of waiting) if (!kept.some(y => y.id === k.id)) drop(k.id);
      if (knock(e.contact)) tell("knock", e.contact, { from: x.from, provider: hostOf(x.iss), reason: x.reason, known_contact: !!have, other_provider: !!have && have.issuer !== x.iss, ...(newKeys ? { new_keys: true } : {}) });
    },
    accept(x) {
      if (marked(x)) return; heard(x); const c = contact(e.contact), k = asked(e.contact);
      if (c) { if (c.state === "waiting" && (isPeer(c, x) || (c.before?.address === x.from && c.before.issuer === x.iss))) { opened(c, isPeer(c, x) ? x : {}); settle(c); } else early(c, x); return; } // the keys of the address before are not those of this one
      if (!k || k.state !== "waits" || x.from !== k.to || x.iss !== k.issuer || !within(k.at, TIMES.accept)) return;
      const crossed = k.crossed && contact(k.crossed); k.state = "accepted"; const mine = { address: k.to, issuer: k.issuer, mine: k.mine, keys: x.keys };
      if (!k.crossed) return void begin(e.contact, mine);
      if (crossed?.state !== "open") return; // the other one began first, and is over
      if (e.contact < crossed.id) { begin(e.contact, mine, [crossed.id]); merge(contact(e.contact), crossed); } else b.contacts[e.contact] = { id: e.contact, ...mine, state: "merged", into: crossed.id, since: at, at };
    },
    message(x) {
      let c = contact(e.contact); if (c?.state === "merged" && within(c.at, TIMES.merged)) c = contact(c.into);
      if (!c || !isPeer(c, x) || isBlocked(c.address) || !(c.state === "open" ? !b.left : c.state === "left" && within(b.left.at, TIMES.left))) return;
      delete c.accept; // whoever writes has it
      if (!count(`contact ${c.id}`, limits.contactDay)) return oncePerDay(`told ${c.id}`, () => tell("limit", c.id));
      if (!count("person", limits.personDay)) return oncePerDay("told", () => tell("limit", c.id));
      tell("message", c.id, { from: x.from, text: x.text, ai_generated: x.ai_generated, ...(x.ref === undefined ? {} : { ref: x.ref }) });
    },
    end(x) {
      heard(x); let c = contact(e.contact); const k = knock(e.contact), mine = asked(e.contact); if (c?.state === "merged" && within(c.at, TIMES.merged)) c = contact(c.into);
      if (c) { if (!isPeer(c, x)) early(c, x); else if (["open", "waiting", "left"].includes(c.state)) ended(c); return; }
      if (k && k.from === x.from && k.iss === x.iss) { if (k.state === "waits") { k.state = "taken back"; delete k.keys; } return; }
      if (mine?.state === "waits" && mine.to === x.from && mine.issuer === x.iss) {
        // A knock of this person is ended only by whoever accepted it. With the other one accepted here, that is the same contact (7.2).
        const crossed = mine.crossed && contact(mine.crossed); mine.state = "ended"; if (crossed) { if (live(crossed) && isPeer(crossed, x)) ended(crossed); return; }
        if (!isBlocked(x.from)) tell("ended", e.contact); return;
      }
      mark(x);
    },
    moved(x) { const c = contact(e.contact); if (c && (live(c) || c.state === "ended")) moved(c, x); },
    report() {}, // for the provider, not for the person: people.mjs keeps it
  };
  function drop(id) { const k = knock(id); if (!k || k.state !== "waits") return; delete b.knocks[id]; if (b.last[person(k.from)] === k.at) delete b.last[person(k.from)]; oncePerDay("dropped", () => tell("knocks_dropped")); }

  // --- what the person does -------------------------------------------------------------------------------------
  const taps = {
    knock() {
      const who = person(e.to), last = b.askedAt?.[who]; if (b.left || isBlocked(e.to) || !isHandle(e.to) || samePerson(e.to, b.address) || (last !== undefined && at - last < TIMES.knock) || contact(e.contact) || asked(e.contact) || knock(e.contact)) return;
      if (!count("knocks", limits.knocksOut)) return;
      (b.askedAt ??= {})[who] = at; b.asked[e.contact] = { id: e.contact, to: e.to, issuer: e.to_issuer, mine: b.address, at, state: "waits", reason: e.reason }; send(b.asked[e.contact], "knock", e.to, e.to_issuer, { reason: e.reason });
    },
    accept() {
      const k = knock(e.contact); if (b.left || !k || k.state !== "waits" || !within(k.at, TIMES.knock) || isBlocked(k.from)) return; k.state = "accepted";
      for (const a of Object.values(b.asked)) if (a.state === "waits" && samePerson(a.to, k.from)) a.crossed = k.id;
      const c = begin(k.id, { address: k.from, issuer: k.iss, mine: k.mine, keys: e.keys ?? k.keys }); c.accept = "goes"; send(c, "accept", c.address, c.issuer);
    },
    ignore() { const k = knock(e.contact); if (k?.state === "waits") k.state = "ignored"; },
    write() { const c = contact(e.contact); if (c?.state === "open" && !b.left && !isBlocked(c.address)) send(c, "message", c.address, c.issuer, { text: e.text, ai_generated: e.ai_generated, ...(e.in_reply_to ? { in_reply_to: e.in_reply_to } : {}) }); },
    end() {
      const c = contact(e.contact), k = asked(e.contact);
      if (c && live(c)) { const quiet = c.state === "suspended", said = c.state !== "left"; gone(c, "ended", { by: "person" }); b.quiet[person(c.address)] = at; if (!quiet && said) send(c, "end", c.address, c.issuer); }
      else if (!c && k?.state === "waits") { k.state = "ended"; send(k, "end", k.to, k.issuer); }
    },
    block() { if (e.host) { if (!b.blockedHosts.includes(e.host)) b.blockedHosts.push(e.host); } else if (!b.blocked.some(a => samePerson(a, e.address))) b.blocked.push(e.address); },
    unblock() { if (e.host) b.blockedHosts = b.blockedHosts.filter(h => h !== e.host); else b.blocked = b.blocked.filter(a => !samePerson(a, e.address)); },
    leave() {
      if (b.left) return; const own = e.new_address === b.address; b.left = { at, new_address: e.new_address, new_issuer: e.new_issuer, ...(own ? { own } : {}) };
      for (const c of Object.values(b.contacts)) {
        if (c.state !== "open" || (!own && isBlocked(c.address))) continue; // a blocked one stays as it was, and hears nothing
        Object.assign(c, { state: "left", delivery: "goes" }); queueMove(c, c.address, c.issuer);
        if (within(c.pending?.old, TIMES.move)) queueMove(c, c.pending.address, c.pending.issuer);
      }
      changeDomain();
    },
    arrive() {
      const f = e.file, own = f.old_address === f.new_address;
      for (const a of f.blocked ?? []) if (!b.blocked.some(x => samePerson(x, a))) b.blocked.push(a);
      for (const h of f.blocked_hosts ?? []) if (!b.blockedHosts.includes(h)) b.blockedHosts.push(h);
      for (const x of f.contacts) {
        if (contact(x.contact) || asked(x.contact) || knock(x.contact) || (!own && isBlocked(x.address))) continue;
        const c = b.contacts[x.contact] = { id: x.contact, address: x.address, issuer: x.issuer, state: "waiting", since: at, move: { old_address: f.old_address, new_address: f.new_address, new_issuer: f.new_issuer } }; queueMove(c, c.address, c.issuer);
      }
    },
  };
  /** With an own domain: the person changes it only when nobody waits to hear it from here (9, step 2). */
  function changeDomain() { if (b.left?.own && !b.left.told && !Object.values(b.contacts).some(c => c.state === "left" && c.delivery === "goes")) { b.left.told = true; tell("change_domain"); } }

  function found(c) {
    const good = e.found.issuer === c.issuer && e.found.pinned; if (good && e.found.keys) c.keys = e.found.keys;
    if (c.state === "open" && !good) { c.state = "suspended"; c.suspendedAt = at; tell("suspended", c.id); }
    else if (c.state === "suspended" && good) { c.state = "open"; if (!isBlocked(c.address)) tell("contact", c.id); settle(c); }
  }

  if (e.in) { if (samePerson(e.in.to, b.address)) incoming[e.in.kind]?.(e.in); }
  else if (e.person) taps[e.person]();
  else if (e.found) { const c = contact(e.contact); if (c) found(c); }
  else if (e.dropped) drop(e.contact);
  else if (e.delivery) { const c = contact(e.contact); if (c) { if (e.of === "accept") { if (e.delivery === "received") delete c.accept; else c.accept = "failed"; } else if (c.state === "left") { c.delivery = e.delivery; changeDomain(); } } }
  // A contact that waits says it again once a day, for 30 days.
  for (const c of Object.values(b.contacts)) if (c.state === "waiting" && !b.moves?.some(m => m.contact === c.id)) {
    if (!within(c.since, TIMES.move)) { if (!c.gaveUp) { c.gaveUp = true; if (!isBlocked(c.address)) tell("no_answer", c.id); } }
    else if (c.said !== undefined && at - c.said > TIMES.day) queueMove(c, c.address, c.issuer, true);
  }
  flush(); tidy(b, at);
  return { sent, shown };
}

/** Lets go of what no rule looks at any more. */
function tidy(b, at) {
  const old = (t, span) => t !== undefined && at - t > span;
  for (const [k, v] of Object.entries(b.knocks)) if (old(v.at, TIMES.knock + TIMES.day)) delete b.knocks[k];
  for (const [k, v] of Object.entries(b.asked)) if (old(v.heard ?? v.at, TIMES.accept + TIMES.day)) delete b.asked[k];
  for (const [k, c] of Object.entries(b.contacts)) if (["ended", "merged", "replaced"].includes(c.state) && old(c.at, 2 * TIMES.move)) delete b.contacts[k];
  for (const name of ["quiet", "last", "askedAt"]) for (const [k, t] of Object.entries(b[name] ?? {})) if (old(t, TIMES.accept)) delete b[name][k];
  const most = (map, n, when, which = () => true) => { const all = Object.entries(map).filter(([, v]) => which(v)); if (all.length > n) for (const [k] of all.sort((x, y) => when(y[1]) - when(x[1])).slice(n)) delete map[k]; };
  most(b.knocks, TAKEN_BACK, k => k.at, k => k.state === "taken back"); most(b.last, LAST, t => t);
  for (const [k, d] of Object.entries(b.days)) if (old(d.from, TIMES.day)) delete b.days[k];
}
/** When the book needs a look although nothing happens: what waits for the day after, and what is said again. In seconds, or undefined. */
export function nextLook(b) {
  const times = []; if (b.moves?.length) times.push((b.days.moved?.from ?? 0) + TIMES.day);
  for (const c of Object.values(b.contacts)) if (c.state === "waiting" && !c.gaveUp) times.push(Math.min((c.said ?? c.since) + TIMES.day + 1, c.since + TIMES.move + 1));
  return times.length ? Math.min(...times) : undefined;
}
export const openContacts = b => Object.values(b.contacts).filter(c => c.state === "open").map(({ id, address, issuer }) => ({ contact: id, address, issuer }));
export const blocks = (b, address) => b.blocked.some(x => samePerson(x, address)) || hostsOf(address).some(h => b.blockedHosts.includes(h));
