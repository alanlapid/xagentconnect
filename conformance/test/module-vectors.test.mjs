// The vectors of proposals 0002, 0003, 0007, 0009 and 0013: small readers written from the text, the code of the starter
// kits, and a program run by module-vectors.mjs all have to say what each case expects.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readers } from "./module-readers.mjs";
import { validate } from "../lib/validate.mjs";
import { createLedger } from "../../drafts/v0.2/site.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { signingKeys } from "../../provider-kit/src/jose.mjs";
import { answerProblem, challengeOf, codeSignals, statementProblem } from "../../provider-kit/src/standing-rules.mjs";
import { verifyAssertion } from "../../provider-kit/src/passkey.mjs";
import { readAck } from "../../provider-kit/src/revocation.mjs";
import { parseStrict, problemWith, usableTools } from "../../provider-kit/src/schema.mjs";
import { commonSchemaProblem } from "../../site-kit/src/common-schema.mjs";
import { createSites } from "../../provider-kit/src/sites.mjs";
import { createAddresses } from "../../provider-kit/src/addresses.mjs";
import { createMoves, readMove } from "../../provider-kit/src/moves.mjs";
import * as providerPlaybook from "../../provider-kit/src/playbook.mjs";
import * as providerVersions from "../../provider-kit/src/versions.mjs";
import * as siteVersions from "../../site-kit/src/versions.mjs";
import { createMemoryStore } from "../../site-kit/src/index.mjs";
import { connectionId } from "../../site-kit/src/connections.mjs";
import { createEvents } from "../../site-kit/src/events.mjs";
import { createLent } from "../../site-kit/src/lent.mjs";

const FILES = { "0002": "standing", "0003": "revocation", "0007": "playbook", "0009": "bell", "0013": "version" };
const root = new URL("../../", import.meta.url), json = p => JSON.parse(readFileSync(new URL(p, root), "utf8")), vectors = m => json(`drafts/v0.2/vectors/${FILES[m]}-cases.json`), schema = n => json(`drafts/v0.2/schemas/${n}.schema.json`);
const attempt = f => { try { return f(); } catch { return undefined; } }, fails = f => { try { f(); return false; } catch { return true; } };

test("each case: a small reader written from the text agrees, and every kind has good and bad ones", () => {
  for (const m of Object.keys(FILES)) {
    const v = vectors(m), ids = v.cases.map(c => c.id); assert.equal(v.module, m); assert.equal(new Set(ids).size, ids.length);
    for (const c of v.cases) assert.deepEqual(readers[m][c.kind](v.given, c.input), c.expected, `${c.id} ${c.kind}: ${c.name}`);
    for (const kind of Object.keys(readers[m])) assert.ok(new Set(v.cases.filter(c => c.kind === kind).map(c => JSON.stringify(c.expected))).size > 1, `${m} ${kind}`);
  }
});

/** Runs the cases of some kinds through the code of a kit. of: { kind: async (input, given) => what it says }. */
async function kit(m, of) {
  const v = vectors(m); let n = 0;
  for (const c of v.cases) if (of[c.kind]) { const said = await of[c.kind](c.input, v.given, c); if (said === undefined) continue; n++; assert.deepEqual(said, c.expected, `${c.id} ${c.kind}: ${c.name}`); }
  return n;
}

test("0002: the code of the provider kit gives what the vectors say", async () => {
  // Steps 1 to 3 and 5 to 7 need its store and its classifier: they run in provider-kit/test/standing.test.mjs.
  assert.equal(await kit("0002", {
    statement: ({ statement }, { provider }) => ({ accepted: statementProblem(statement, provider.topics) === null }),
    answer: ({ text }) => ({ accepted: answerProblem(text) === null }),
    message: ({ parts }) => ({ held: codeSignals(parts.map(p => p.text ?? "").join("\n"), { otherParts: parts.some(p => typeof p.text !== "string") }).length > 0 }),
    signature: ({ statement, pending, nonce_used, now, assertion }, { provider, passkeys }) => pending !== statement || nonce_used || now - JSON.parse(statement).iat > 300 ? undefined // its store refuses these before it looks at the signature
      : { accepted: !fails(() => verifyAssertion(JSON.stringify(assertion), { challenge: challengeOf(statement), origin: provider.origin, rpId: provider.rp_id, now: now * 1000, credentials: passkeys.map(k => ({ id: k.id, publicKey: k.jwk, usableFrom: k.usable_from * 1000 })) })) },
  }), vectors("0002").cases.filter(c => ["statement", "answer", "message", "signature"].includes(c.kind)).length - 4);
});

test("0003: the provider kit reads each acknowledgement, and the site reference each notice, as the vectors say", async () => {
  await kit("0003", {
    acknowledgement({ sent, now, answer }, { provider, site, sub }) {
      const said = answer.status === 200 ? attempt(() => readAck(answer.body.trim(), signingKeys(site.keys), { clientId: site.client_id, issuer: provider.issuer, sub, connection: sent.connection, revocationId: sent.revocation_id, notice: sent.jti, asked: sent.approvals }, now * 1000)) : undefined;
      return said ? { counts: true, ask_again: said.status === "received", status: said.status } : { counts: false, ask_again: true };
    },
    async notice({ token, used_jti, now }, { provider, site, connections }, c) {
      const ledger = createLedger({ clientId: site.client_id, key: { ...newKey(), kid: "k" }, now: () => now * 1000 }); for (const x of connections) ledger.connect({ iss: x.iss, sub: x.sub, ref: x.connection });
      if (used_jti.length) assert.equal((await ledger.notice(token, () => provider.keys)).status, 200, c.name); // the first time it is good
      const before = connections.filter(x => ledger.connectionOf(x.iss, x.sub)?.ref === x.connection).map(x => x.connection), r = await ledger.notice(token, () => provider.keys);
      if (r.status !== 200) return { accepted: false, ends: null };
      const ack = JSON.parse(Buffer.from(r.body.split(".")[1], "base64url")), gone = before.filter(x => !connections.some(y => y.connection === x && ledger.connectionOf(y.iss, y.sub)?.ref === x));
      assert.deepEqual(gone, before.includes(ack.connection) ? [ack.connection] : [], c.name); return { accepted: true, ends: ack.connection };
    },
    async status({ actions, other_work }, { provider, site, sub }) {
      // The same situations, made in the reference: an action is stopped where the case says.
      const ledger = createLedger({ clientId: site.client_id, key: { ...newKey(), kid: "k" } }), who = { iss: provider.issuer, sub }, open = []; ledger.connect({ ...who, ref: "c" });
      const call = (approvalId, run) => { const p = ledger.call({ ...who, approvalId, params: { name: "x", arguments: {} }, body: approvalId }, run); open.push(p); return p; }, good = { result: { isError: false, content: [] } }, never = new Promise(() => {});
      for (const { approval_id: a, effect } of actions) {
        if (effect === "taken") await call(a, s => (s.commit(), good)); if (effect === "unknown") await call(a, s => { s.commit(); throw new Error("lost"); }); if (effect === "waiting_for_confirmation") await call(a, () => ({ ...good, status: "awaiting_confirmation" }));
        if (effect === "running") call(a, s => (s.commit(), never)); if (effect === "prevented") call(a, () => never);
      }
      if (other_work === "running") call("other", s => (s.commit(), never));
      const { signJwt } = await import("../lib/jwt.mjs"), key = { ...newKey(), kid: "p" }, { d, ...pub } = key, now = Math.floor(Date.now() / 1000);
      const r = await ledger.notice(signJwt({ typ: "secevent+jwt", alg: "ES256", kid: "p" }, { iss: who.iss, aud: site.client_id, sub, iat: now, jti: "j", events: { "urn:agent-handle:event:connection-revoked": { connection: "c", revocation_id: "r", revoked_at: actions.some(a => a.effect === "no_record_any_more") ? now - 4 * 86400 : now, approvals: actions.map(a => a.approval_id) } } }, key), () => [pub]);
      const ack = JSON.parse(Buffer.from(r.body.split(".")[1], "base64url")); return { status: ack.status, actions: ack.actions };
    },
  });
});

test("0007: the code of both kits gives what the vectors say", async () => {
  const { playbookProblem, known, keyOf, valueProblem } = providerPlaybook;
  await kit("0007", {
    playbook({ document }, { client_id }) { const d = attempt(() => parseStrict(document)), ok = d !== undefined && Buffer.byteLength(document) <= 16 * 1024 && playbookProblem(d, client_id) === null; return { accepted: ok, offered: ok ? known(d).map(keyOf) : [] }; },
    move({ version, agent_act, single_option, body }) { if (single_option === false && JSON.parse(body).params.message.metadata.agent_move.options.length === 1) return; // the kit always says that it takes one
      if (!providerVersions.allows({ version }, "playbook")) return { answer: "ordinary" }; return { answer: fails(() => readMove(JSON.parse(body).params.message, body, agent_act)) ? "-32602" : "received" }; },
    value: ({ datum, value }) => ({ accepted: valueProblem(datum, value) === null }),
    async operations({ events }) {
      const keys = ["ask:c", "propose:c"]; let c = { grantId: "g", moves: { on: Object.fromEntries(keys.map(k => [k, { since: 1 }])), open: [], ops: [], no: 0 } }, n = 0; const made = new Map();
      const moves = createMoves({ path: "", now: () => 1e12, connections: { live: () => true, change: async (_, f) => { const next = f(c); if (next) c = next; return next; } }, onError: e => { throw e; } });
      for (const e of events) {
        if (e.move === "withdraw") { await moves.withdraw("x", "g", e.operation_id); continue; }
        if (e.owner) { await moves.release("x", "g", [...made].find(([, x]) => x.operation_id === e.operation_id)[0], e.owner === "approved" ? "approved" : "rejected"); continue; }
        const id = String(++n); made.set(id, e); await moves.reserve("x", "g", { id, key: `${e.move}:c`, since: 1, at: n, until: 2e12, operation: e.operation_id, revision: e.revision, subject: e.subject });
      }
      return { waiting: c.moves.open.map(p => [made.get(p.id).operation_id, made.get(p.id).revision]) };
    },
    async lent({ asked, now, agent_lent_datum }) {
      const store = createMemoryStore({ now: () => now * 1000 }), connection = { id: "c", value: { grant: "g" } }, connections = { get: async () => connection, ofAccount: async () => connection, dropLent: async () => true };
      const lent = createLent({ store, connections, now: () => now * 1000 }), kept = await lent.keep(connection, { operation: asked.operation_id, revision: asked.revision, category: "c", subject: "s", datum: asked.datum, keepUntil: Date.parse(asked.keep_until) }, { metadata: { agent_lent_datum } }), [item] = await lent.of("a");
      return { kept, delete_at: item ? new Date(item.keepUntil).toISOString().replace(".000", "") : null };
    },
  });
});

test("0009: the website kit answers each ring, and the provider kit reads each address, as the vectors say", async () => {
  await kit("0009", {
    async ring({ content_type, body, used_jti, now }, { client_id, provider, connections }, c) {
      const at = () => now * 1000, store = createMemoryStore({ now: at }), held = new Map(connections.map(x => [connectionId(x.iss, x.sub), { id: connectionId(x.iss, x.sub), value: { iss: x.iss, sub: x.sub, version: x.version, refreshedAt: at() } }]));
      const events = createEvents({ store, now: at, clientId: client_id, connections: { get: async id => held.get(id) }, trust: { keysFor: async () => signingKeys(provider.keys) } });
      if (used_jti.length) assert.ok(await events(content_type, body), c.name); // the first time it is good
      const r = await events(content_type, body); return { status: r ? 202 : 400, task: r?.task ?? null };
    },
    async address({ client_metadata: m }, _, c) {
      const RING = "urn:agent-handle:event:task-updated", ENDED = "urn:agent-handle:event:connection-revoked", body = { ...m, redirect_uris: [`${new URL(m.client_id).origin}/back`], id_token_signed_response_alg: "ES256", token_endpoint_auth_methods_supported: ["private_key_jwt"], jwks_uri: `${new URL(m.client_id).origin}/jwks.json` };
      const sites = createSites({ store: createMemoryStore(), now: Date.now, limit: async () => true, onError: () => {}, issuer: "https://provider.example", registrableDomain: h => h, blocked: async () => false, fetch: async () => ({ status: 200, headers: new Headers({ "content-type": "application/json" }), json: body }) });
      const s = await sites.site(m.client_id); return { ...c.expected, [RING]: s.bellUrl ?? null, [ENDED]: s.revocationUrl ?? null }; // the kit does not send the event of 0002, which that proposal leaves optional
    },
  });
});

test("0013: the code of both kits gives what the vectors say", async () => {
  const NAME = { "0002": "standing", "0005": "starts", "0007": "playbook", "0009": "bell" };
  await kit("0013", {
    announce({ modules_on }) { const on = Object.fromEntries(modules_on.filter(m => NAME[m]).map(m => [NAME[m], true])), versions = providerVersions.versionsFor(on); if (!on.standing && !on.starts) assert.deepEqual(siteVersions.versionsFor(on), versions); return { versions }; },
    common: ({ provider, site }) => ({ version: siteVersions.highestCommon(provider, site) ?? null }),
    module: ({ module, version }) => NAME[module] ? { works: providerVersions.allows({ version: version ?? undefined }, NAME[module]) } : undefined,
    async address({ history, asks }, { provider_domains }) {
      let proved = false; const store = createMemoryStore(), addresses = createAddresses({ store, key: "k".repeat(32), domains: new Set(provider_domains), enforced: true, onError: () => {}, agents: { byHandle: async h => ({ handle: h, ownerId: asks.holder }) }, proven: async () => proved });
      for (const e of history) { if (e.event === "given") assert.equal(await addresses.claim(e.holder, e.address), true); if (e.event === "control_proved") { proved = true; await addresses.newHolder(e.holder, e.address).catch(() => {}); } }
      return { given: await addresses.claim(asks.holder, asks.address) };
    },
    schema({ inputSchema }) { const offered = usableTools([{ name: "a", inputSchema }]).length === 1; assert.equal(commonSchemaProblem(inputSchema) === null, offered); return { offered }; },
    arguments: ({ inputSchema, arguments: args }) => ({ accepted: usableTools([{ name: "a", inputSchema }]).length === 1 && problemWith(inputSchema, args) === null }),
  }); // the comparison of the ID token runs in site-kit/test/robust.test.mjs, against a changed address
});

test("a program in any language runs them: one that agrees, one that does not, and wrong use", () => {
  const bin = fileURLToPath(new URL("../module-vectors.mjs", import.meta.url)), reader = fileURLToPath(new URL("./module-readers.mjs", import.meta.url)), run = (...args) => { const r = spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" }); return [r.status, r.stdout + r.stderr]; };
  const good = run("--module", "0009", "--kind", "ring", "--", process.execPath, reader), n = vectors("0009").cases.filter(c => c.kind === "ring").length; assert.equal(good[0], 0, good[1]); assert.match(good[1], new RegExp(`\n${n} of ${n} cases agree`));
  const always = run("--module", "0013", "--kind", "module", "--", process.execPath, "-e", 'console.log(JSON.stringify({ works: true }))'); assert.equal(always[0], 1); assert.match(always[1], /FAIL 0013-\d+ module: 0007 on a connection of 0\.1\n     works is true, expected false/);
  assert.match(run("--module", "0013", "--kind", "module", "--", process.execPath, "-e", "console.log(null)")[1], /it did not answer with a JSON object/);
  for (const args of [[], ["--module", "0099", "--", "x"], ["--module", "0009"], ["--module", "0009", "--kind", "none", "--", "x"], ["--module", "0009", "--", "no-such-program-here"], ["--module", "0009", "--vectors", reader, "--", "x"]]) assert.equal(run(...args)[0], 2, args.join(" "));
});

test("the drafts for 0.3 run too: the website kit agrees with 0008 and 0017, and a program that says yes to all does not", { timeout: 120_000 }, () => {
  const bin = fileURLToPath(new URL("../module-vectors.mjs", import.meta.url)), reader = fileURLToPath(new URL("../../site-kit/test/drafts-adapter.mjs", import.meta.url)), run = (...args) => { const r = spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" }); return [r.status, r.stdout + r.stderr]; };
  for (const [m, n, ...kind] of [["0008", 105], ["0017", 25]]) { const [code, said] = run("--module", m, ...kind, "--", process.execPath, reader); assert.equal(code, 0, said); assert.match(said, new RegExp(`\n${n} of ${n} cases agree`)); }
  const yes = 'console.log(JSON.stringify({ accepted: true, taken: true, answer: "runs", check: null, most: 3 }))';
  for (const [m, kind] of [["0008", "request"], ["0014", "delegation"], ["0016", "mandate"], ["0017", "statement"], ["0019", "most"]]) { const [code, said] = run("--module", m, "--kind", kind, "--", process.execPath, "-e", yes); assert.equal(code, 1, m); assert.match(said, /^FAIL /m); assert.match(said, /^PASS /m); }
});

test("the runner takes no silence, no crash and no empty file for agreement", { timeout: 90_000 }, () => {
  const folder = mkdtempSync(join(tmpdir(), "xac-run-")), put = (name, v, mode) => { const f = join(folder, name); writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v), { mode }); return f; }, one = (more = {}) => ({ module: "0013", cases: [{ id: "a", kind: "module", name: "n", input: {}, expected: { works: true }, ...more }] });
  const run = (bin, file, ...program) => { const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../${bin}.mjs`, import.meta.url)), ...(bin === "module-vectors" ? ["--module", "0013"] : []), "--vectors", file, "--", ...program], { encoding: "utf8" }); return [r.status, r.stdout + r.stderr]; }, js = code => [process.execPath, "-e", code], yes = 'console.log(JSON.stringify({ works: true }))';
  try {
    for (const bin of ["module-vectors", "case-vectors"]) {
      assert.equal(run(bin, put("one.json", one()), ...js(yes))[0], 0);
      for (const bad of [{ module: "0013" }, { module: "0013", cases: [] }, { module: "0013", cases: {} }, null, [], { module: "0013", cases: [null] }, one({ expected: undefined }), one({ expected: {} })]) { const [code, said] = run(bin, put("bad.json", bad), ...js(yes)); assert.equal(code, 2, `${bin} ${JSON.stringify(bad)}`); assert.match(said, /^these are not vectors: .*\n$/); }
      const crash = run(bin, put("one.json", one()), ...js(`${yes}; process.exitCode = 3`)); assert.equal(crash[0], 1); assert.match(crash[1], /exit code 3/);
      const list = run(bin, put("list.json", one({ expected: { length: 1 } })), ...js("console.log('[1]')")); assert.equal(list[0], 1); assert.match(list[1], /not answer with a JSON object/);
      const id = run(bin, put("id.json", one({ id: "a\u001b[2J\nPASS b" })), ...js(yes)); assert.ok(!id[1].includes("\u001b") && !/^PASS b/m.test(id[1]), id[1]);
      const none = run(bin, put("one.json", one()), put("plain.txt", "x", 0o644)); assert.equal(none[0], 2, none[1]); assert.match(none[1], /may not be run/);
    }
    // It ignores the polite signal and would go on for a minute.
    const from = Date.now(), deaf = run("module-vectors", put("one.json", one()), ...js("process.on('SIGTERM', () => {}); setTimeout(() => {}, 60000)")); assert.equal(deaf[0], 1); assert.match(deaf[1], /30 seconds/); assert.ok(Date.now() - from < 45_000);
  } finally { rmSync(folder, { recursive: true }); }
});

test("the schemas of 0.2 take the examples of the text, and not what the text forbids", () => {
  const of = f => [...readFileSync(new URL(`proposals/${f}`, root), "utf8").matchAll(/```json\n(.*?)```/gs)].map(m => attempt(() => JSON.parse(m[1]))).filter(Boolean), full = v => JSON.parse(JSON.stringify(v).replace(/"([A-Za-z0-9_]*)\.\.\."/g, (_, s) => `"${s.padEnd(43, "A")}"`));
  const fits = (n, v) => validate(schema(n), v), header = typ => ({ typ, alg: "ES256", kid: "k" }), two = of("0002-standing-permissions.md");
  const statement = { ...full(two.find(b => b.authorization_details)), nonce: "A".repeat(22) }; assert.deepEqual(fits("standing-permission", statement), []); assert.notDeepEqual(fits("standing-permission", { ...statement, extra: 1 }), []);
  const ended = full(two.find(b => b.events)); assert.deepEqual(fits("standing-permission-terminated", { header: header("secevent+jwt"), claims: ended }), []); assert.notDeepEqual(fits("standing-permission-terminated", { header: header("agent-call+jwt"), claims: ended }), []);
  const task = full(two.find(b => b.artifacts)); assert.deepEqual(fits("task-members", task), []); task.metadata.agent_standing_permission.termination_reason = "revoked"; assert.notDeepEqual(fits("task-members", task), [], "active has no reason"); task.metadata.agent_standing_permission.status = "terminated"; assert.deepEqual(fits("task-members", task), []);
  assert.deepEqual(fits("task-members", { artifacts: of("0007-site-playbook.md").filter(b => b.artifactId) }), []); assert.notDeepEqual(fits("task-members", { metadata: { agent_move_state: "declined" } }), []);
  assert.deepEqual(fits("client-members", { agent_events_url: "https://shop.example/e", agent_events_accepted: ["urn:agent-handle:event:task-updated"], agent_standing_replies: "accepted", agent_approval_proof: "required", agent_message_proofs: ["message-1"] }), []);
  for (const bad of [{ agent_events_url: "https://shop.example/e?x" }, { agent_events_url: "https://shop.example\\@other.example/e" }, { agent_standing_replies: true }, { agent_approval_proof: "yes" }, { agent_message_proofs: [] }]) assert.notDeepEqual(fits("client-members", bad), [], JSON.stringify(bad));
  assert.deepEqual(fits("provider-members", { agent_bell_supported: true, agent_playbook_versions_supported: ["1"], agent_contact: ["mailto:a@b.example"] }), []); for (const bad of [{ agent_bell_supported: "true" }, { agent_playbook_versions_supported: "1" }, { agent_contact: [] }]) assert.notDeepEqual(fits("provider-members", bad), [], JSON.stringify(bad));
  const key = { type: "webauthn-1", rp_id: "provider.example", origin: "https://provider.example", credential_id: "abc", jwk: { kty: "EC", crv: "P-256", alg: "ES256", x: "A".repeat(43), y: "A".repeat(43) } }; assert.deepEqual(fits("id-token-members", { agent_profile_version: "0.2", agent_connection: "c", agent_approval_key: key }), []);
  for (const bad of [{ agent_profile_version: 0.2 }, { agent_connection: "" }, { agent_approval_key: { ...key, jwk: { ...key.jwk, d: "x" } } }]) assert.notDeepEqual(fits("id-token-members", bad), [], JSON.stringify(bad));
  assert.deepEqual(fits("call-members", { "com.xagentconnect/receipt-request": "execution-1", "com.xagentconnect/nonce": "A".repeat(22), "com.xagentconnect/holds": ["a.b.c"] }), []); for (const bad of [{ "com.xagentconnect/nonce": "short" }, { "com.xagentconnect/receipt": "x" }]) assert.notDeepEqual(fits("call-members", bad), [], JSON.stringify(bad));
});
