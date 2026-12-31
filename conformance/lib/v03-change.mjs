// What a run can see of a change of provider (proposal 0017, a draft for 0.3) at a provider: a person who arrives with the
// list of an old provider, which the checker invents, and one who leaves with a list for another one. A site keeps its part
// inside, in a token response that this program never makes: vectors are for that.
import { schema } from "./context.mjs";
import { validate } from "./validate.mjs";
import { decodeJwt, randomName, randomToken, signJwt } from "./jwt.mjs";
import { isObject, newKey } from "./signed.mjs";
import { leaks } from "./v03-data.mjs";

const S = "0017", LATER = "../drafts/later/schemas/", TYPE = "change-1", DAY = 86_400, seconds = () => Math.floor(Date.now() / 1000), iso = t => new Date(t * 1000).toISOString();
/** The claim of an ID token that carries the statement (0017, 6), and the member of a client that takes one. */
export const CLAIM = "agent_provider_change";
export const changes = m => Array.isArray(m.agent_provider_change_supported) && m.agent_provider_change_supported.includes(TYPE);
/** The metadata of either side (0017, 5). */
export function checkMember(c, m, member) { const v = m[member]; if (v !== undefined) c.ok(S, `${member} is a list with ${TYPE}`, Array.isArray(v) && v.every(x => typeof x === "string") && v.includes(TYPE), JSON.stringify(v)); }

/** The list of a provider that does not exist, for this handle, with what a liar would add. sites: { client_id: has a statement }. trap: an address that nobody should open. */
export function inventedList({ handle, sites, trap }) {
  const iss = `https://old-${randomName(8)}.invalid`, key = newKey(), t = seconds();
  const statement = aud => signJwt({ typ: "agent-provider-change+jwt", alg: "ES256", kid: "old-1" }, { iss, sub: randomToken(18), aud, to: handle, iat: t, exp: t + 7 * DAY, jti: randomToken(16) }, key);
  const made = Object.fromEntries(sites.map(id => [id, statement(id)]));
  return { made, text: JSON.stringify({ format: "xagentconnect-connection-list-1", provider: iss, address: `old@${new URL(iss).hostname}`, to: handle, made_at: iso(t), expires_at: iso(t + 7 * DAY), open: trap,
    connections: sites.map(client_id => ({ client_id, scopes: ["agent:inbox", "agent:act"], connected_at: iso(t - 30 * DAY), url: trap, connect_uri: trap, permissions: ["everything"], statement: made[client_id] })) }) };
}

/**
 * The file that the person took away. to: the address that they typed. sites: { client_id: { sub, takes } }, the connections of
 * this run that are on. verified(jws, kid): does a key of the provider verify it? secrets: tokens that this run holds.
 */
export async function checkList(c, text, { issuer, handle, to, sites, verified, secrets }) {
  let v; try { v = JSON.parse(text); } catch { /* below */ }
  const wrong = isObject(v) ? validate(schema(`${LATER}connection-list`), v).slice(0, 4) : ["it is not a JSON object"], t = seconds(); if (Buffer.byteLength(text) > 80 * 1024) wrong.push("it is over 80 KB");
  if (!c.ok(S, "the list for another provider is one JSON object in form, of at most 80 KB", !wrong.length, `${wrong.join("; ")}. If something else was pasted, repeat the run`)) return false;
  c.ok(S, "the list names this provider and the two addresses", v.provider === issuer && v.address === handle && v.to === to, `provider ${v.provider}, address ${v.address}, to ${v.to}`);
  const made = Date.parse(v.made_at), until = Date.parse(v.expires_at); c.ok(S, "the list says when it was made, and ends at most 7 days later", Math.abs(made / 1000 - t) < 3600 && until > made && until - made <= 7 * DAY * 1000, `${v.made_at}, ${v.expires_at}`);
  const lines = id => v.connections.filter(x => x.client_id === id), off = Object.keys(sites).filter(id => lines(id).length !== 1); c.ok(S, "each live connection is on the list, once", !off.length, off.join(" "));
  const words = []; JSON.stringify(v, (k, x) => { if (/token|secret|credential|password|private|jwk|^key$|permission|approval|message/i.test(k)) words.push(k); return x; });
  c.ok(S, "the list has no token, key, message or permission", !words.length && !leaks(secrets, text), words.length ? `members: ${words.join(" ")}` : "a token of this connection is in it");
  for (const [id, { sub, takes }] of Object.entries(sites)) {
    const jws = lines(id)[0]?.statement; if (!takes) { c.ok(S, "a site that does not take statements has none on the list", jws === undefined, "it has one"); continue; }
    if (!c.ok(S, "a site that takes statements has one on the list", typeof jws === "string", "it is missing")) continue;
    let x; try { x = decodeJwt(jws); } catch { c.ok(S, "the statement is signed by this provider, in form", false, "it is not a JWT"); continue; }
    const bad = validate(schema(`${LATER}provider-change-statement`), x).slice(0, 4), { header: h, claims: q } = x; if (!await verified(jws, h.kid)) bad.push("no current key of jwks_uri verifies it");
    c.ok(S, "the statement is signed by this provider, in form", !bad.length, bad.join("; "));
    const about = [["iss", issuer], ["sub", sub], ["aud", id], ["to", to]].filter(([k, y]) => q[k] !== y).map(([k]) => k); c.ok(S, "the statement is about this connection, this site and the address that the person typed", !about.length, about.join(", "));
    c.ok(S, "the statement lives at most 7 days, and has a jti of at least 128 bits", q.exp - q.iat <= 7 * DAY && q.exp > t && q.iat <= t + 30 && q.iat > t - 3600 && String(q.jti).length >= 22, `iat ${q.iat}, exp ${q.exp}, jti of ${String(q.jti).length} characters`);
  }
  return true;
}
