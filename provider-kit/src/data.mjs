// The data for one task (proposal 0008), only with experimental.data. A site asks for a few items, the person sees each one
// with its exact value and approves them once, with the connection. DATA-THREATS.md, in the repository, says what each check
// is for. Nothing here can be called by an agent or a model: values leave only through the person's own screen.
//
// Values wait for minutes between the screen and the token response. They wait sealed: the key of the request is in the
// person's page and the key of the code is the code, and the store has neither. So what a store forgets late says nothing.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { random, sha256 } from "./jose.mjs";
import { parseIJson } from "./i-json.mjs";
import { refuse } from "./sites.mjs";
import { DATA, DATA_VERSION, formOf, isValue, MAX_REQUEST, requestProblem } from "./data-rules.mjs";

const DAY = 24 * 3600_000;
/** The provider's own word for each HTML autofill token, so that no label of a site can call a birth date something else. */
const WORDS = Object.freeze({ __proto__: null, name: "Full name", "honorific-prefix": "Title before the name", "given-name": "First name", "additional-name": "Middle name", "family-name": "Family name", "honorific-suffix": "Title after the name", nickname: "Nickname", username: "User name",
  "organization-title": "Job title", organization: "Organization", "street-address": "Street address", "address-line1": "Address, line 1", "address-line2": "Address, line 2", "address-line3": "Address, line 3", "address-level1": "Region", "address-level2": "City", "address-level3": "District", "address-level4": "Neighbourhood", country: "Country code", "country-name": "Country", "postal-code": "Postcode",
  language: "Language", bday: "Date of birth", "bday-day": "Day of birth", "bday-month": "Month of birth", "bday-year": "Year of birth", sex: "Sex or gender", url: "Web address", photo: "Photo", tel: "Telephone", "tel-country-code": "Telephone, country code", "tel-national": "Telephone, without the country code", "tel-area-code": "Telephone, area code", "tel-local": "Telephone, local number", "tel-local-prefix": "Telephone, first part", "tel-local-suffix": "Telephone, last part", "tel-extension": "Telephone extension", email: "Email", impp: "Messaging address" });
export const wordFor = name => WORDS[name];

/** What a request may not ask for under any name (section 5). Words catch the plain cases only: the person reads every item. */
const SECRET = /pass(word|code|phrase)|contrase(ñ|n)a|mot de passe|passwort|\b(cvv2?|cvc2?|cv2|iban|otp|dni)\b|\b(credit|debit|bank|payment)[ -]?card|(?<!\b(loyalty|member|membership|gift|club|library) )card number|(one[ -]time|verification|security|2fa) code|tarjeta de (cr[ée]dito|d[ée]bito)|n[úu]mero de (la )?tarjeta|c[óo]digo de (verificaci[óo]n|seguridad)|\bpassports?\b|\bpasaporte|\bpasseport|\breisepass|\bbank account|cuenta bancaria|social security number|\bnational id\b|\bidentity (card|document)|documento de identidad|\bdriv(er|ing)(['’]?s)? licen[cs]e|(permiso|carn[ée]t?) de conducir|\b(seed|recovery|secret) phrase/i;
const asksForSecret = r => [r.task, ...r.items.flatMap(d => [d.name.replace(/[-_]/g, " "), d.label, d.purpose, ...(d.choices ?? []), d.less?.label ?? "", ...(d.less?.choices ?? [])])].some(t => SECRET.test(t.normalize("NFKC")));
/** A digit of any alphabet as 0 to 9. Each alphabet has its ten in a row, from a code that ends in 0 or in 6. */
const plainDigit = c => { const code = c.codePointAt(0), n = code & 15; return String(n < 6 || (n < 10 && /\p{Nd}/u.test(String.fromCodePoint(code - n))) ? n : n - 6); };
const checks = digits => [...digits].reverse().reduce((sum, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return sum + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
/** Is there the number of a payment card in it, however it is written and whatever stands beside it? 13 to 19 digits, in one or more groups, with the right check digit. */
function isCard(value) {
  const text = String(value).normalize("NFKC").replace(/\p{Nd}/gu, plainDigit);
  for (const [run] of text.matchAll(/\d+(?:[^\p{L}\p{N}]{1,3}\d+)*/gu)) {
    const groups = run.match(/\d+/g);
    for (let i = 0; i < groups.length; i++) for (let j = i, digits = ""; j < groups.length && digits.length < 19; j++) { digits += groups[j]; if (digits.length >= 13 && digits.length <= 19 && checks(digits)) return true; }
  }
  return false;
}

const keyOf = secret => createHash("sha256").update("xac-data-1\0").update(secret).digest();
/** AES-256-GCM. of: what the text belongs to, so that it opens nowhere else. */
export function seal(secret, of, value) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyOf(secret), iv); c.setAAD(Buffer.from(of));
  return Buffer.concat([iv, c.update(JSON.stringify(value), "utf8"), c.final(), c.getAuthTag()]).toString("base64url");
}
/** The value, or null for another key, another owner or changed bytes. */
export function unseal(secret, of, text) {
  try {
    const b = Buffer.from(text, "base64url"), d = createDecipheriv("aes-256-gcm", keyOf(secret), b.subarray(0, 12), { authTagLength: 16 }); d.setAAD(Buffer.from(of)); d.setAuthTag(b.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8"));
  } catch { return null; }
}

/** key: 32 bytes for what a person keeps. */
export function createData({ store, now, path, key, pages, respond, recordDays = 30 }) {
  const secret = key.toString("base64url"), ofRequest = id => `request ${id}`;

  /** The one request inside authorization_details, or null if it breaks any rule (section 4). */
  function read(text) {
    if (typeof text !== "string" || Buffer.byteLength(text) > MAX_REQUEST) return null;
    let v; try { v = parseIJson(text, 8); } catch { return null; }
    return requestProblem(v) || asksForSecret(v[0]) ? null : v[0];
  }

  // --- what a person keeps for next time: only what they typed and only if they said so ---------------
  /** A name that everybody knows is kept once. Any other means what its site says, so it is offered to that site's domain alone. */
  const scopeOf = (name, domain) => WORDS[name] ? "" : domain;
  const savedId = (ownerId, name, scope) => sha256(JSON.stringify([ownerId, name, scope])), ofSaved = (ownerId, name, scope) => `saved ${JSON.stringify([ownerId, name, scope])}`;
  async function savedFor(ownerId, items, domain) {
    const found = new Map();
    for (const d of items) { const scope = scopeOf(d.name, domain), r = (await store.get("datum", savedId(ownerId, d.name, scope)))?.value, v = r?.ownerId === ownerId ? unseal(secret, ofSaved(ownerId, d.name, scope), r.sealed) : null; if (v !== null && isValue(d, v)) found.set(d.name, v); }
    return found;
  }
  async function save(ownerId, item, domain, value) {
    const scope = scopeOf(item.name, domain), id = savedId(ownerId, item.name, scope), record = { ownerId, name: item.name, scope, label: item.label, sealed: seal(secret, ofSaved(ownerId, item.name, scope), value), at: now() }, options = { group: ownerId };
    for (let n = 0; n < 5; n++) { const held = await store.get("datum", id); if (held ? await store.replace("datum", id, held.version, record, options) : await store.create("datum", id, record, options)) return; }
    throw new Error("a detail is changing too often");
  }
  const saved = async ownerId => (await store.list("datum", ownerId, 1000)).map(({ id, value: r }) => ({ id, name: r.name, word: WORDS[r.name] ?? null, label: r.label, domain: r.scope || null, value: unseal(secret, ofSaved(ownerId, r.name, r.scope), r.sealed), at: r.at }));
  async function forget(ownerId, id) { if ((await store.get("datum", id))?.value.ownerId === ownerId) await store.take("datum", id); }

  // --- what was given, without the values (section 6) ---
  const note = (ownerId, host, given, items) => store.create("data-given", random(16), { host, at: now(), items: Object.entries(given).map(([name, { form }]) => ({ name, label: formOf(items.find(d => d.name === name), form).label, form })) }, { group: ownerId, expiresAt: now() + recordDays * DAY });
  const log = async ownerId => (await store.list("data-given", ownerId, 1000)).map(r => ({ host: r.value.host, at: r.value.at, items: r.value.items.map(i => ({ ...i, word: WORDS[i.name] ?? null })) }));

  // --- the screen ------------------------------------------------------------------------------------------
  /** One field of the form to a value of the type, or undefined if it cannot be one. */
  function typed(datum, text) {
    const t = String(text ?? "").trim();
    const v = datum.type === "integer" ? (/^-?\d{1,16}$/.test(t) ? Number(t) : undefined) : datum.type === "boolean" ? { true: true, false: false }[t] : t;
    return v !== undefined && isValue(datum, v) ? v : undefined;
  }
  /** What the person chose: { given, keep }, or { problems } by the number of the item. Whatever is not chosen does not leave. */
  function choose(request, form) {
    const given = Object.create(null), keep = [], problems = {};
    request.items.forEach((d, i) => {
      const chosen = form.get(`f${i}`), datum = formOf(d, chosen); if (!datum) return;
      const value = typed(datum, form.get(chosen === "less" ? `l${i}` : `v${i}`));
      if (value === undefined) problems[i] = "Write a value that fits, or choose not to give it."; else if (isCard(value)) problems[i] = "This looks like the number of a payment card. It is never given to a site here.";
      else { given[d.name] = { form: chosen, value }; if (chosen === "full" && form.get(`k${i}`) === "1") keep.push(d.name); }
    });
    return Object.keys(problems).length ? { problems } : { given, keep };
  }
  const fieldsOf = form => Object.fromEntries([...form].filter(([k]) => /^[fvlk]\d$/.test(k)));
  const same = (request, { given, keep = [] }) => Object.fromEntries(request.items.flatMap((d, i) => { const g = Object.hasOwn(given, d.name) ? given[d.name] : undefined; return [[`f${i}`, g?.form ?? ""], ...(g ? [[g.form === "less" ? `l${i}` : `v${i}`, String(g.value)]] : []), ...(keep.includes(d.name) ? [[`k${i}`, "1"]] : [])]; }));
  /** What stands in the fields at first: what the person kept, the required items on and the optional ones off. */
  const first = (request, kept) => Object.fromEntries(request.items.flatMap((d, i) => [[`f${i}`, d.required === false ? "" : "full"], ...(kept.has(d.name) ? [[`v${i}`, String(kept.get(d.name))]] : [])]));

  /**
   * One step of the screen, for a request that `kind` and `id` name. at: { action, refuse } of its forms. review(p, open, html): the page
   * with the passkey. change(p): writes the record, or answers false if somebody else did. form: what came, or none at the beginning.
   */
  async function step({ id, p, at, form, kept = new Map(), change, review, formTo }) {
    const { request, host } = p.data, edit = (values, problems = {}, status = 200) => respond.page(pages.edit({ siteHost: host, claimedName: p.data.claimedName, handle: p.handle, policy: p.data.policy, request, values, problems, fields: { request: id }, at }), status, formTo);
    const show = async picked => { const open = random(), next = { ...p, sealed: seal(open, ofRequest(id), picked) }; if (!await change(next)) throw refuse(403, "This request changed meanwhile. Start again at the site."); return review(next, open, pages.given({ request, given: picked.given, open, id, at, policy: p.data.policy })); };
    if (!form) {
      const values = first(request, kept);
      // Everything required is there already: one screen, one approval. Otherwise the person is asked for what is missing.
      return request.items.some(d => d.required !== false) && request.items.every(d => d.required === false || (kept.has(d.name) && !isCard(kept.get(d.name)))) ? show({ given: Object.fromEntries(request.items.filter(d => d.required !== false).map(d => [d.name, { form: "full", value: kept.get(d.name) }])), keep: [] }) : edit(values);
    }
    if (form.get("change") === "1") { const before = unseal(form.get("open") ?? "", ofRequest(id), p.sealed ?? ""); return edit({ ...first(request, kept), ...(before ? same(request, before) : {}) }); }
    const picked = choose(request, form);
    return picked.problems ? edit(fieldsOf(form), picked.problems, 400) : show(picked);
  }
  /** What the passkey stands for besides the connection: the sealed bytes, and so the exact values. */
  const binding = p => p.data ? [sha256(String(p.sealed))] : [];
  /** The values that were on screen, with the key that this page has. Throws if there are none. */
  function approved(id, p, open) {
    const picked = p.sealed ? unseal(open ?? "", ofRequest(id), p.sealed) : null;
    if (!picked) throw refuse(403, "This page was too old. Nothing was given. Start again at the site.");
    return picked;
  }
  /** The same values under another request: the second step of a new account. */
  const again = (id, p, picked) => { const open = random(); return { open, p: { ...p, sealed: seal(open, ofRequest(id), picked) } }; };
  /** For the record of the code. The values can be read only with the code itself. */
  const forCode = (code, p, picked) => ({ data: { request: p.data.request, host: p.data.host }, sealed: seal(code, "code", picked.given) });
  const keepAll = async (ownerId, p, { given, keep }) => { for (const name of keep) await save(ownerId, p.data.request.items.find(d => d.name === name), p.data.domain, given[name].value); };
  /** The member of the token response, noted before it leaves. */
  async function answer(code, c) {
    const given = unseal(code, "code", c.sealed); if (!given) throw new Error("the data of a code cannot be read");
    if (Object.keys(given).length) await note(c.ownerId, c.data.host, given, c.data.request.items);
    return [{ type: DATA, version: DATA_VERSION, data: given }];
  }

  // --- the person's own page: what is kept, and what went where ---
  const page = async (owner, csrf) => respond.page(pages.mine({ saved: await saved(owner.id), log: await log(owner.id), csrf }));
  const exported = async ownerId => ({ kept: (await saved(ownerId)).map(({ name, label, domain, value, at }) => ({ name, label, only_for: domain, value, at: new Date(at).toISOString() })), given: (await log(ownerId)).map(r => ({ site_host: r.host, at: new Date(r.at).toISOString(), items: r.items.map(({ name, label, form }) => ({ name, label, form })) })) });

  return { read, savedFor, step, binding, approved, again, forCode, keepAll, answer, page, forget, exported };
}
