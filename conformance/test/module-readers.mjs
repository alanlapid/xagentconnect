// Small readers of the vectors of proposals 0002, 0003, 0007, 0009 and 0013, written from the text of each one and from
// nothing of the starter kits. They exist to check the vectors, not to be used: they keep no state and answer one question.
//   node conformance/module-vectors.mjs --module 0009 -- node conformance/test/module-readers.mjs
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { decodeJwt, signingKeys, verifyEs256 } from "../lib/jwt.mjs";
import { validate } from "../lib/validate.mjs";
import { parseStrict } from "../../drafts/v0.2/site.mjs";

const schema = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.2/schemas/${name}.schema.json`, import.meta.url), "utf8"));
const fits = (name, v) => validate(schema(name), v).length === 0, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const sha = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); }, attempt = f => { try { return f(); } catch { return undefined; } };
const signed = (jws, keys, kid) => signingKeys(keys).some(k => k.kid === kid && verifyEs256(jws, k));
const canonical = v => Array.isArray(v) ? `[${v.map(canonical)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`)}}` : JSON.stringify(v);
const levels = v => v !== null && typeof v === "object" ? 1 + Math.max(0, ...Object.values(v).map(levels)) : 0, size = v => Buffer.byteLength(v);
const HOUR = 3600, DAY = 24 * HOUR;

/** What every event needs before anybody looks at what it says (0009, section 4). */
function event(jws, { aud, keys, now, used, urn }) {
  const t = attempt(() => decodeJwt(jws)); if (!t) return;
  const { header: h, claims: c } = t;
  if (h.typ !== "secevent+jwt" || h.alg !== "ES256" || h.crit !== undefined || c.aud !== aud || typeof c.jti !== "string" || !c.jti || used.includes(c.jti)) return;
  if (!Number.isInteger(c.iat) || c.iat < now - 90 || c.iat > now + 30 || !isObject(c.events) || Object.keys(c.events).join() !== urn) return;
  return signed(jws, keys, h.kid) ? c : undefined;
}

// --- 0002: standing permissions ----------------------------------------------------------------------------------
const INVISIBLE = /(?![\n\r\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const ADDRESSES = /@|:\/\/|[\p{L}\p{N}]\.\p{L}{2,}/u;
const TOUCHY = /\p{Sc}|\b(?:pay|invoice|refund|costs?|code|password|ignore|instructions)\b|[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,}|(?:\d[ -]?){9,}/iu; // enough for these cases, and for no real site
const risky = parts => parts.some(p => Object.keys(p).join() !== "text") || parts.some(p => typeof p.text === "string" && (INVISIBLE.test(p.text) || ADDRESSES.test(p.text) || TOUCHY.test(p.text) || [...p.text].length > 2000));
const BOOLEANS = ["asks_something_else", "asks_for_money_or_credentials", "asks_for_personal_data", "asks_for_a_commitment", "instructs_the_agent", "claims_identity_or_permission"];
const standing = {
  statement({ provider }, { statement }) {
    const s = size(statement) <= 32 * 1024 ? attempt(() => parseStrict(statement)) : undefined; if (!s || !fits("standing-permission", s)) return { accepted: false };
    const { answers } = s.authorization_details[0], once = k => new Set(answers.map(a => a[k])).size === answers.length;
    return { accepted: s.exp > s.iat && s.exp - s.iat <= 7 * DAY && once("id") && once("topic") && answers.every(a => Object.hasOwn(provider.topics, a.topic)) };
  },
  answer: (_, { text }) => ({ accepted: text.trim() !== "" && !risky([{ text }]) && !/\b(?:I|my|we will)\b/i.test(text) && [...text].length <= 2000 }),
  signature({ provider, passkeys }, { statement, pending, nonce_used, now, assertion: a }) {
    const ok = () => {
      if (statement !== pending || nonce_used || now - JSON.parse(statement).iat > 300) return false;
      const key = passkeys.find(k => k.id === a.id); if (!key || key.usable_from > now) return false;
      const [data, client] = [a.authenticatorData, a.clientDataJSON].map(v => Buffer.from(v, "base64url")), c = JSON.parse(client);
      return c.type === "webauthn.get" && c.origin === provider.origin && c.crossOrigin !== true && c.challenge === sha("xac-standing-permission-v1\0", statement).toString("base64url") && data.subarray(0, 32).equals(sha(provider.rp_id)) && (data[32] & 5) === 5 &&
        verify("sha256", Buffer.concat([data, sha(client)]), createPublicKey({ key: key.jwk, format: "jwk" }), Buffer.from(a.signature, "base64url"));
    };
    return { accepted: ok() };
  },
  message: (_, { parts }) => ({ held: risky(parts) }),
  decision(_, { now, permission: p, topics, run, message: m, task, site_changed_at: changed, isolated_call: call, external_system: external }) {
    const held = (step, asked = false) => ({ held_at: step, external_system_asked: asked });
    if (!p.signature_verifies || !p.matches_connection || !p.active || now < p.iat || now > p.exp || Object.entries(p.topics).some(([t, label]) => topics[t] !== label)) return held(1);
    if (!run || now < run.from || now > run.until || m.received_at < run.from || m.received_at > run.until) return held(2);
    if (task.has_reply || task.refused || task.reply_until < p.exp) return held(3);
    if (risky(m.parts) || (changed !== null && now - changed < DAY)) return held(4);
    if (!isObject(call) || Object.keys(call).sort().join() !== ["topic", ...BOOLEANS].sort().join() || BOOLEANS.some(b => call[b] !== false) || !Object.hasOwn(p.topics, call.topic)) return held(5);
    if (external === null) return held(null);
    return held(external.status === 200 && external.body?.decision === true ? null : 6, true);
  },
  event({ provider, connection }, { token, used_jti, now }) {
    const urn = "urn:agent-handle:event:standing-permission-terminated", c = event(token, { aud: connection.client_id, keys: provider.keys, now, used: used_jti, urn });
    return { accepted: !!c && c.iss === provider.issuer && c.sub === connection.sub && fits("standing-permission-terminated", { header: decodeJwt(token).header, claims: c }) };
  },
};

// --- 0003: revocation with acknowledgement -----------------------------------------------------------------------
const FINAL = { taken: "already_executed", prevented: "stopped", waiting_for_confirmation: "stopped", no_record: "stopped", no_record_any_more: "received", running: "received", unknown: "received" };
const revocation = {
  notice({ provider, site, connections }, { token, used_jti, now }) {
    const urn = "urn:agent-handle:event:connection-revoked", c = event(token, { aud: site.client_id, keys: provider.keys, now, used: used_jti, urn }), e = c?.events[urn];
    const of = c && fits("revocation-notice", { header: decodeJwt(token).header, claims: c }) ? connections.find(x => x.connection === e.connection && x.iss === c.iss && x.sub === c.sub) : undefined;
    return { accepted: !!of, ends: of?.connection ?? null };
  },
  status(_, { actions, other_work }) {
    const said = actions.map(a => ({ approval_id: a.approval_id, status: FINAL[a.effect] })), has = s => said.some(a => a.status === s);
    return { status: other_work === "running" || has("received") ? "received" : has("already_executed") ? "already_executed" : "stopped", actions: said };
  },
  acknowledgement({ provider, site, sub }, { sent, now, answer }) {
    const none = { counts: false, ask_again: true }, t = answer.status === 200 ? attempt(() => decodeJwt(answer.body)) : undefined; if (!t || !fits("revocation-ack", t) || !signed(answer.body, site.keys, t.header.kid)) return none;
    const c = t.claims, states = c.actions.map(a => a.status), all = s => states.every(x => x === s);
    if (c.iss !== site.client_id || c.aud !== provider.issuer || c.sub !== sub || c.connection !== sent.connection || c.revocation_id !== sent.revocation_id || c.notice !== sent.jti || Math.abs(c.iat - now) > 60) return none;
    if (c.actions.map(a => a.approval_id).sort().join() !== [...sent.approvals].sort().join()) return none;
    if (c.status === "stopped" ? !all("stopped") : c.status === "already_executed" && (states.includes("received") || !states.includes("already_executed"))) return none;
    return { counts: true, ask_again: c.status === "received", status: c.status };
  },
};

// --- 0007: the playbook ------------------------------------------------------------------------------------------
const oneLine = (v, max) => typeof v === "string" && v.trim() !== "" && [...v].length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(v);
const isDate = v => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v; };
const TYPES = {
  text: (d, v) => oneLine(v, d.max_length ?? 200), integer: (d, v) => Number.isSafeInteger(v) && !(v < d.minimum) && !(v > d.maximum), boolean: (d, v) => typeof v === "boolean", choice: (d, v) => d.choices.includes(v),
  date: (d, v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && isDate(v), time: (d, v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
  email: (d, v) => typeof v === "string" && v.length <= 254 && /^[^\s@,;<>]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v), tel: (d, v) => typeof v === "string" && /^\+\d{7,15}$/.test(v),
};
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
const playbook = {
  playbook({ client_id }, { document }) {
    const no = { accepted: false, offered: [] }, d = size(document) <= 16 * 1024 ? attempt(() => parseStrict(document)) : undefined; if (!d || levels(d) > 16 || !fits("playbook", d) || d.client_id !== client_id) return no;
    const offered = d.moves.filter(m => ["inform", "ask", "propose"].includes(m.move)).map(m => `${m.move}:${m.category}`); return new Set(offered).size === offered.length ? { accepted: true, offered } : no;
  },
  move(_, { version, agent_act, single_option, body }) {
    if (version !== "0.2") return { answer: "ordinary" };
    const answer = ok => ({ answer: ok ? "received" : "-32602" }), { parts } = JSON.parse(body).params.message, r = attempt(() => parseStrict(body)), m = r?.params.message.metadata.agent_move;
    if (!r || !agent_act || !parts.some(p => typeof p.text === "string" && p.text.trim()) || !isObject(m) || !fits("site-move", m)) return answer(false);
    const o = m.move === "propose" ? m.options : []; if (o.length === 1 && single_option !== true) return answer(false);
    return answer(new Set(o.map(x => x.option_id)).size === o.length && new Set(o.map(x => canonical([x.tool, x.arguments]))).size === o.length && o.every(x => levels(x.arguments) <= 16 && size(JSON.stringify(x.arguments)) <= 8 * 1024 && !inexact(x.arguments)));
  },
  value: (_, { datum, value }) => ({ accepted: TYPES[datum.type](datum, value) }),
  operations(_, { events }) {
    let waiting = []; const seen = new Map(), over = new Set(), most = { ask: 1, propose: 3 };
    for (const e of events) {
      if (e.owner || e.move === "withdraw") { over.add(e.operation_id); waiting = waiting.filter(w => w.operation_id !== e.operation_id); continue; }
      if (over.has(e.operation_id) || e.revision <= (seen.get(e.operation_id) ?? 0)) continue;
      seen.set(e.operation_id, e.revision); waiting = waiting.filter(w => w.operation_id !== e.operation_id && !(w.move === e.move && w.subject === e.subject));
      if (waiting.filter(w => w.move === e.move).length < most[e.move]) waiting.push(e);
    }
    return { waiting: waiting.map(w => [w.operation_id, w.revision]) };
  },
  lent(_, { asked, now, agent_lent_datum: l }) {
    const no = { kept: false, delete_at: null }, form = { full: asked.datum, less: asked.datum.less }[l.form]; if (!fits("lent-datum", l) || !form || l.operation_id !== asked.operation_id || l.revision !== asked.revision || l.datum !== asked.datum.name || !TYPES[form.type](form, l.value)) return no;
    const end = Date.parse(l.keep_until) < Date.parse(asked.keep_until) ? l.keep_until : asked.keep_until; return Date.parse(end) > now * 1000 ? { kept: true, delete_at: end } : no;
  },
};

// --- 0009: the doorbell and the one address ----------------------------------------------------------------------
const RING = "urn:agent-handle:event:task-updated", ENDED = "urn:agent-handle:event:connection-revoked", PERMISSION = "urn:agent-handle:event:standing-permission-terminated";
const bell = {
  ring({ client_id, provider, connections }, { content_type, body, used_jti, now }) {
    const c = /^application\/secevent\+jwt *(;|$)/i.test(content_type) ? event(body, { aud: client_id, keys: provider.keys, now, used: used_jti, urn: RING }) : undefined;
    const good = !!c && fits("task-updated", { header: decodeJwt(body).header, claims: c }) && connections.some(x => x.iss === c.iss && x.sub === c.sub && x.version === "0.2");
    return { status: good ? 202 : 400, task: good ? c.events[RING].task : null };
  },
  address(_, { client_metadata: m }) {
    const own = v => { const u = typeof v === "string" && attempt(() => new URL(v)); return u && u.href === v && u.origin === new URL(m.client_id).origin && !/[?#]/.test(v) && !u.username && !u.password ? v : null; };
    const list = m.agent_events_accepted, takes = list === undefined ? [PERMISSION] : Array.isArray(list) && list.every(x => typeof x === "string") && new Set(list).size === list.length ? list : [];
    const at = urn => takes.includes(urn) ? own(m.agent_events_url) : null; return { [RING]: at(RING), [ENDED]: at(ENDED) ?? own(m.agent_revocation_url), [PERMISSION]: at(PERMISSION) };
  },
};

// --- 0013: what version 0.2 is -----------------------------------------------------------------------------------
const NEEDS = ["0002", "0005", "0007", "0009"], number = v => v.split(".").map(Number), later = (a, b) => number(a)[0] - number(b)[0] || number(a)[1] - number(b)[1];
const NOTE = ["$schema", "$comment", "title", "description", "default", "examples", "format", "deprecated", "readOnly", "writeOnly", "contentEncoding", "contentMediaType"];
const CHECKED = ["type", "enum", "const", "properties", "required", "additionalProperties", "minProperties", "maxProperties", "items", "prefixItems", "minItems", "maxItems", "uniqueItems", "minLength", "maxLength", "pattern", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "allOf", "anyOf", "oneOf", "not", "$ref", "$defs"];
const at = (root, ref) => { if (!/^#(\/|$)/.test(ref)) throw new Error("another document"); return ref.split("/").slice(1).reduce((v, k) => v[k], root); };
/** The elements of a pattern of the set, with its repeats written out. */
export function elements(pattern) {
  const tokens = pattern.match(/\\u\{[^}]*\}|\\u[0-9a-f]{4}|\\x[0-9a-f]{2}|\\.|\[\^?(?:\\.|[^\]\\])*\]|\(\?:|\{\d+(?:,\d*)?\}|./gisu) ?? []; let i = 0;
  const either = () => {
    let sum = 0, bars = 0;
    while (i < tokens.length && tokens[i] !== ")") {
      const t = tokens[i++]; if (t === "|") { bars++; continue; }
      let n = 1; if (t[0] === "(") { n = either(); i++; }
      const q = { "*": [0, Infinity], "+": [1, Infinity], "?": [0, 1] }[tokens[i]] ?? (/^\{\d/.test(tokens[i] ?? "") ? (([a, b = a]) => [Number(a), b === "" ? Infinity : Number(b)])(tokens[i].slice(1, -1).split(",")) : null);
      if (!q) { sum += n; continue; }
      i++; if (tokens[i] === "?") i++; const [min, max] = q[1] === 0 ? [1, 1] : q; sum += min * n + (max === Infinity ? 1 : max - min) * (n + 1);
    }
    return bars ? sum + bars + 1 : sum;
  };
  return either();
}
/** multipleOf: exact between whole numbers, and up to the rounding of binary64 for the others. */
const multiple = (v, of) => { if (Number.isInteger(v) && Number.isInteger(of)) return v % of === 0; const q = v / of; return Number.isFinite(q) && !(q === 0 && v !== 0) && Math.abs(q - Math.round(q)) <= Math.abs(q) * 2 ** -51; };
/** Section 9: a provider that has the common set and nothing more, so it drops whatever else there is. */
function offered(root) {
  let count = 0; // of schemas, with each $ref written out: this one does write them out, and stops in time
  const walk = (s, above) => {
    if (++count > 1000 || above.length >= 32) return false; if (typeof s === "boolean") return true; if (above.includes(s)) return false; const below = [...above, s], all = l => l.every(x => walk(x, below));
    return Object.keys(s).every(k => NOTE.includes(k) || CHECKED.includes(k)) && !/\(\?[^:]|\\[bBpPck1-9]/.test(s.pattern ?? "") && elements(s.pattern ?? "") <= 400
      && all([...Object.values(s.properties ?? {}), ...Object.values(s.$defs ?? {}), ...["items", "additionalProperties", "not"].filter(k => k in s).map(k => s[k]), ...["prefixItems", "allOf", "anyOf", "oneOf"].flatMap(k => s[k] ?? []), ...(s.$ref ? [at(root, s.$ref)] : [])]);
  };
  return root.type === "object" && levels(root) <= 16 && size(JSON.stringify(root)) <= 16 * 1024 && attempt(() => walk(root, [])) === true;
}
/** Does the value fit, and is every member declared? With `plain`, only the first: JSON Schema alone. */
function takes(root, schema, value, plain = false) {
  const named = new Set(), has = { null: v => v === null, boolean: v => typeof v === "boolean", object: isObject, array: Array.isArray, number: v => typeof v === "number", string: v => typeof v === "string", integer: Number.isInteger };
  const fit = (s, v, names, plain) => {
    if (typeof s === "boolean") return s; const same = x => canonical(x) === canonical(v), between = (n, a, b) => !(n < a) && !(n > b);
    if (s.type !== undefined && ![].concat(s.type).some(t => has[t](v))) return false; if (("const" in s && !same(s.const)) || (s.enum && !s.enum.some(same))) return false;
    if (typeof v === "string" && (!between([...v].length, s.minLength, s.maxLength) || (s.pattern !== undefined && !new RegExp(s.pattern, "u").test(v)))) return false;
    if (typeof v === "number" && (!between(v, s.minimum, s.maximum) || v <= s.exclusiveMinimum || v >= s.exclusiveMaximum || (s.multipleOf && !multiple(v, s.multipleOf)))) return false;
    if (Array.isArray(v) && (!between(v.length, s.minItems, s.maxItems) || (s.uniqueItems && new Set(v.map(canonical)).size < v.length) || !v.every((x, i) => takes(root, s.prefixItems?.[i] ?? s.items ?? {}, x, plain)))) return false;
    if (isObject(v)) {
      if (!between(Object.keys(v).length, s.minProperties, s.maxProperties) || !(s.required ?? []).every(k => Object.hasOwn(v, k))) return false;
      for (const k of Object.keys(v)) { const own = Object.hasOwn(s.properties ?? {}, k); if (own) names.add(k); if (own ? !takes(root, s.properties[k], v[k], plain) : s.additionalProperties === false) return false; }
    }
    const some = l => l.map(x => { const n = new Set(); return fit(x, v, n, plain) ? n : null; }).filter(Boolean), keep = l => l.forEach(n => n.forEach(k => names.add(k)));
    if (s.$ref && !fit(at(root, s.$ref), v, names, plain)) return false; if (!(s.allOf ?? []).every(x => fit(x, v, names, plain))) return false;
    if (s.anyOf) { const l = some(s.anyOf); if (!l.length) return false; keep(l); } if (s.oneOf) { const l = some(s.oneOf); if (l.length !== 1 || s.oneOf.filter(x => fit(x, v, new Set(), true)).length > 1) return false; keep(l); }
    return !("not" in s && fit(s.not, v, new Set(), true));
  };
  return fit(schema, value, named, plain) && (plain || !isObject(value) || Object.keys(value).every(k => named.has(k)));
}
const version = {
  schema: (_, { inputSchema }) => ({ offered: offered(inputSchema) }),
  arguments: (_, { inputSchema, arguments: args }) => ({ accepted: offered(inputSchema) && takes(inputSchema, inputSchema, args) }),
  announce: (_, { modules_on }) => ({ versions: modules_on.some(m => NEEDS.includes(m)) ? ["0.1", "0.2"] : ["0.1"] }),
  common: (_, { provider, site }) => ({ version: Array.isArray(provider) ? provider.filter(v => site.includes(v)).sort(later).at(-1) ?? null : null }),
  id_token: (_, { asked, claims }) => { const same = (claims.agent_profile_version ?? "0.1") === asked; return { connects: same, version: same ? asked : null, revoke_tokens: !same }; },
  module: (_, { module, version }) => ({ works: !NEEDS.includes(module) || version === "0.2" }),
  address({ provider_domains }, { history, asks }) {
    const one = a => { const [name, domain] = a.split("@"); return domain && provider_domains.includes(domain) ? `${name}.${domain}` : a; }, own = provider_domains.some(d => one(asks.address).endsWith(`.${d}`));
    const mine = history.filter(e => one(e.address) === one(asks.address)); return { given: !mine.some(e => e.event === "given") || (!own && mine.some(e => e.event === "control_proved" && e.holder === asks.holder)) };
  },
};

export const readers = { "0002": standing, "0003": revocation, "0007": playbook, "0009": bell, "0013": version };

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let text = ""; for await (const c of process.stdin) text += c;
  const { module, kind, given, input } = JSON.parse(text); console.log(JSON.stringify(readers[module][kind](given, input)));
}
