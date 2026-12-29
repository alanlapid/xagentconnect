#!/usr/bin/env node
// Runs the vectors of proposal 0015 over the kit's own `people` module: the functions that the server uses, and nothing else.
//   node conformance/module-vectors.mjs --module 0015 -- node provider-kit/test/people-adapter.mjs
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createMemoryStore } from "../src/store.mjs";
import { createFetches, findInbox, PEOPLE, readCard, readHost, readIssuer } from "../src/people-find.mjs";
import { checkRequest, localIds, readAnswer, readFile } from "../src/people-token.mjs";
import { keepKnocks, LIMITS, maySend, newBook, openContacts, step } from "../src/people-contacts.mjs";

/** The registrable domain, with these public suffixes. */
const domainWith = suffixes => host => { const l = host.split("."), i = l.findIndex((_, n) => suffixes.includes(l.slice(n).join("."))); return i > 0 ? l.slice(i - 1).join(".") : null; };
const over = l => l.map(({ wire, ...x }) => x), settle = async () => { for (let i = 0; i < 40; i++) await null; };

export const adapter = {
  async find(_, { address, documents, now, contact }) {
    const get = async url => { const d = documents[url]; if (!d) throw new Error("no answer"); return { status: d.status, headers: new Headers({ "content-type": d.content_type }), text: d.body }; };
    const { issuer, inbox, suspend } = await findInbox(address, { host: h => readHost(get, h), issuer: i => readIssuer(get, i), card: u => readCard(get, u) }, { now, contact });
    return { issuer, inbox, ...(contact ? { suspend } : {}) };
  },
  async request({ provider, senders, hosts }, { headers, body, body_base64: raw, now, used_jti, used_messages, refused_issuers = [], bound_issuers = [], limited_domains = [], limited_issuers = [], no_fetch_left: spent = false, fresh_hosts: fresh = {} }) {
    const bound = iss => bound_issuers.includes(iss), named = (from, host) => Object.hasOwn(from, host) ? from[host] : undefined;
    const r = await checkRequest({ header: n => headers[n], bytes: raw === undefined ? Buffer.from(body) : Buffer.from(raw, "base64"), now }, provider, {
      limited: iss => bound(iss) ? limited_issuers.includes(iss) : limited_domains.includes(domainWith(["example"])(new URL(iss).hostname)), counted: () => true, refused: iss => refused_issuers.includes(iss),
      keys: iss => named(senders, iss) ?? null, firstUse: (iss, jti) => !used_jti.some(u => u.iss === iss && u.jti === jti),
      issuerOf: (host, iss, again) => !again ? named(hosts, host) : spent && !bound(iss) ? null : Object.hasOwn(fresh, host) ? fresh[host] : named(hosts, host),
      seen: (iss, id) => used_messages.find(m => m.iss === iss && m.message_id === id) });
    return { status: r.status, ...(r.error ? { code: r.error.code, ...(r.error.reason ? { reason: r.error.reason } : {}) } : r.request ? { received: r.request.messageId, new: !r.repeat } : {}) };
  },
  contact(_, { person: p, events }) {
    const book = newBook(p.address, "https://beta.example", { knocksOn: p.knocks !== false }), limits = { ...LIMITS, ...(p.contact_day ? { contactDay: p.contact_day } : {}), ...(p.person_day ? { personDay: p.person_day } : {}), ...(p.moved_day ? { movedDay: p.moved_day } : {}) };
    const done = events.map(e => step(book, e, { limits })); return { sent: over(done.flatMap(d => d.sent)), shown: done.flatMap(d => d.shown), open: openContacts(book) };
  },
  send: (_, { contact, approved, now, message, resolved }) => maySend({ contact, approved, now, message, meta: message.metadata[PEOPLE], resolved }),
  queue(_, { most_known: mostKnown, most_new: mostNew, suffixes, known, knocks }) {
    const domain = iss => domainWith(suffixes)(new URL(iss).hostname), kept = keepKnocks(knocks.map(k => ({ id: k.contact, domain: domain(k.iss), known: known.includes(domain(k.iss)), screen: k.shown })), { mostKnown, mostNew });
    return { kept: kept.map(k => k.id), dropped: knocks.length - kept.length };
  },
  async fetches(_, { suffixes, for_each_domain: eachDomain, in_total: inTotal, wanted }) {
    let clock = 0; const now = () => clock * 1000, did = [], open = [], get = createFetches({ store: createMemoryStore({ now }), now, registrableDomain: domainWith(suffixes), limits: { eachDomain, inTotal }, told: what => did.push(what) });
    for (const w of [...wanted, { at: Infinity }]) {
      for (const o of open.filter(o => o.until <= w.at).sort((a, b) => a.until - b.until)) { clock = o.until; open.splice(open.indexOf(o), 1); o.end(); await settle(); }
      if (w.at === Infinity) break; clock = w.at;
      get({ url: w.url, kind: w.for ?? "issuer", by: w.by, bound: w.bound, again: w.again }, () => new Promise(end => open.push({ until: w.at + w.takes, end: () => end(w.ok ? { ok: true } : { away: true }) }))); await settle();
    }
    return { did };
  },
  async file(_, { file, person, now, hosts, keys }) {
    const mine = "https://beta.example", f = await readFile(file, { person, issuer: mine, now, issuerOf: h => hosts[h], keysOf: i => keys[i] });
    if (!f) return { taken: false };
    return { taken: true, moved: step(newBook(person, mine), { at: now, person: "arrive", file: f }).sent.map(s => s.contact) };
  },
  local: (_, { message, ids }) => localIds(message, ids),
  answer(_, { message_id: messageId, status, content_type: contentType, body, attempts_401: attempts401 }) { const { does, received } = readAnswer({ messageId, status, contentType, body, attempts401 }); return { does, ...(received ? { received } : {}) }; },
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { kind, given, input } = JSON.parse(readFileSync(0, "utf8")); process.stdout.write(JSON.stringify(await adapter[kind](given, input)));
}
