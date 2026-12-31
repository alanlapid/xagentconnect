// What every check shares: results, requests under the fetch rules, and the words for what is left out.
import { readFileSync } from "node:fs";
import { validate } from "./validate.mjs";
import { sseReader, sseResponse, isEventStream } from "./sse.mjs";
import { safeFetch } from "./safe-fetch.mjs";
import { resultId, withoutActions } from "./report.mjs";

export const schema = name => JSON.parse(readFileSync(new URL(`../../schemas/${name}.schema.json`, import.meta.url), "utf8"));
const LIMIT = 256 * 1024;
// Server-supplied text must not be able to drive the terminal or forge result lines.
export const printable = v => String(v).slice(0, 400).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ch => `\\u{${ch.codePointAt(0).toString(16)}}`);

/** What no run of this tool checks. */
export const NOT_CHECKED = {
  provider: [
    "What the owner's screens show: consent with the site's host and scopes, the full reply with its recipient, every argument of an action, marked values, inert site text (6.3, 7.2, 8.2, 8.4)",
    "That a grant, a reply and a sensitive action are impossible without fresh user verification, and that other sessions, cross-site forms and replayed forms are refused (6.3, 7.2, 8.2)",
    "Isolation of foreign content from models with tools, private data or memory (7.3, 8.2)",
    "Classification of sensitive actions and replies (7.2, 8.2.1). Enrolling, replacing and recovering passkeys (8.2)",
    "Revocation by the owner, proposals cancelled by it, handles given up or moved (6.5). Pairwise sub across sites (6.4)",
    "Limits: WebFinger, messages, domains, pending proposals (4.4, 7.1, 8.2). Turning discovery off (4.4)",
    "Site descriptions that must be refused: other client_id paths, other origins, shared secrets, copies that are too old (5)",
    "Tools that must be dropped, changed tools that cancel a proposal, answers that must not be retried, the 15 minute limit (8.1, 8.2, 8.5)",
    "Key rotation over time (8.3). Handles in domains the provider does not own (3.3). People without a handle (6.6)",
    "Fetch rules against private addresses and redirects (10.1)",
    "503 with Retry-After when temporarily unavailable, and how old a copy of a site's keys may be (2.3, 5)",
  ],
  site: [
    "Handle normalization and discovery as the site performs them (3, 4)",
    "The OAuth client: PKCE, state, nonce, issuer and iss checks, agent_handle comparison, connection keying (6)",
    "Binding of the authorization transaction to the browser and account, CSRF on starting a connection (6.1, 6.4)",
    "Sending with returnImmediately, polling intervals and backoff, treating replies as untrusted (7)",
    "Key pinning by thumbprint, ignoring keys other than P-256, endorsements, cache age of provider keys (8.3)",
    "Atomic replay record, 24 hour retention, a record that survives a disconnect, that an action ran only once (8.1, 8.3)",
    "The site's own authorization and confirmation of risky operations (9)",
    "Fetch rules (10.1)",
    "Behaviour when temporarily unavailable, and waiting for Retry-After (2.3, 6.4)",
  ],
};
const WITHOUT_CONNECTION = ["Authorization and tokens: PKCE, client assertions, iss, versions, refresh, reconnection, revocation (6). It needs --connect",
  "Messages, replies and actions over a connection made in this run (7, 8). It needs --connect"];
const WITHOUT_ACTIONS = ["Everything about actions (8): the document this run received has no agent_actions_mcp_url, so no connection was made. If the site offers actions to providers, check it again with the document they get"];
/** Without --retired-handle nobody looked at a deleted address (0013, section 6), and the list says so. */
export const RETIRED = "a deleted address is answered as one that never was";
const WITHOUT_RETIRED = ["That an address whose account was deleted is never given out again (0013, section 6). It needs --retired-handle with one that you deleted"];
const withoutRetired = (kind, results) => kind === "provider" && !results.some(r => r.id === resultId("0013", RETIRED) && r.status !== "SKIP");
/** The drafts for 0.3 are named only for a side that says that it has them. */
const withoutMandates = (kind, results) => kind === "provider" && results.some(r => r.id === "0016/agent-mandates-supported-is-a-list-with-mandate-1") && !results.some(r => r.id === resultId("0016", MANDATE_RAN));
export const MANDATE_RAN = "a device with a good code and a new key is registered with 201";
const WITHOUT_MANDATES = ["A mandate from the code to its end (0016): only the metadata and what the open addresses say to a stranger were looked at. It needs --connect --profile-version 0.3 --mandates"];
/** A module that the metadata names, and whose part of --connect was not asked for or did not finish. */
export const DATA_RAN = "the token response has the data in form: one object with type, version and data";
const CHANGE_RAN = "the list for another provider is one JSON object in form, of at most 80 KB";
const PEOPLE_RAN = "the message that goes out is between the same two addresses";
const PARTS_03 = [["0008/a-provider-that-lists-agent-data-request-publishes-pushed-authorization-request-endpoint", "0008", DATA_RAN, "The data for one task (0008): that what the person gives arrives, and nowhere else. It needs --connect --data"],
  ["0017/agent-provider-change-supported-is-a-list-with-change-1", "0017", CHANGE_RAN, "Changing provider (0017): only the metadata was read. The list that arrives and the one that is taken away need --connect --provider-change"],
  [resultId("0015", "agent_people_card_url is an address of the issuer's origin, without query, fragment or credentials"), "0015", PEOPLE_RAN, "People (0015): a contact with a person who accepts, writes and ends it. It needs --connect --people"]];
const withoutParts = (kind, results) => kind !== "provider" ? [] : PARTS_03.filter(([named, section, ran]) => results.some(r => r.id === named) && !results.some(r => r.id === resultId(section, ran))).map(([, , , text]) => text);
const DRAFTS_03 = {
  provider: { "0015/": "People (0015): what the screens show, and that a text of somebody else reaches no model with tools; that nothing but a tap accepts; repeats with the same bytes, for up to 72 hours; limits for a domain, for all new ones and for a person; knocks that cross, or wait 30 days; block, report and moving; a contact whose domain or keys change. Vectors: module-vectors.mjs --module 0015", "0008/": "The data for one task (0008): what the screen shows, with the exact values and the site's words marked as its own; that a saved value is not offered to another site; that values are deleted and in no log; a request opened twice, or after its time; a request_uri of one site opened with the client_id of another, which has to be refused", "0017/": "Changing provider (0017): that the list takes a passkey, bound to the new address, and that the person is told of it on every channel; a list for somebody else, over 80 KB or with a statement that ran out; that nothing is made from a list but lines on a page, each with the host that the provider worked out itself; that the list is deleted after 30 days", "0016/": "Mandates (0016): what the screens show, the code and digits tried many times, a compromised holder, each risk signal, resuming, ends that a site never confirms, a site that changes an action, clocks and limits over days", "0014/": "Delegated approvers (0014): everything but the metadata. They need a second person at your provider" },
  site: { "0017/": "Changing provider (0017), of which only the metadata was read. The statement comes in a token response, which this program never sends to a site: run the vectors with module-vectors.mjs --module 0017", "0008/": "The data for one task (0008), of which only policy_uri was read. No request goes from your site to this program: run the vectors with module-vectors.mjs --module 0008", "0016/": "Mandates (0016): the page that lists each one with a control to end it, and refusing all; the end by the date, by the total or with the connection; a window over days; two uses at once; more than 100 ends of unknown mandates; that an effect stops when the mandate ends meanwhile", "0014/": "Delegated approvers (0014): the page that lists each one with a control to end it, and refusing all; the end by the date or with the connection; that nobody is told that the owner approved", "0019/": "Small teams (0019): the page that lists each delegation of a connection, and a site that lowers its number while more are on" },
};
const drafts03 = (kind, results) => Object.entries(DRAFTS_03[kind]).filter(([s]) => results.some(r => r.id.startsWith(s))).map(([, text]) => text);
export const notChecked = (kind, missing, results = []) => [...withoutParts(kind, results), ...(withoutMandates(kind, results) ? WITHOUT_MANDATES : []), ...drafts03(kind, results), ...(kind === "provider" && missing.includes("connection") ? WITHOUT_CONNECTION : []), ...(withoutActions(kind, results) ? WITHOUT_ACTIONS : []), ...(withoutRetired(kind, results) ? WITHOUT_RETIRED : []), ...NOT_CHECKED[kind]];

const NETWORK = new Set(["timeout", "not_public", "EREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"]);
/** 429 at the inbox (7.1, 7.4): how often a request is repeated, and the longest waits, one by one and in the whole run. */
const REPEATS = 4, LONGEST = 120_000, ALL = 15 * 60_000;
/** Retry-After in milliseconds, as seconds or as a date (RFC 9110, 10.2.3), or undefined if it cannot be read. */
export const retryAfter = (value, now = Date.now()) => { const v = value?.trim(); if (!v) return undefined; const ms = /^\d+$/.test(v) ? Number(v) * 1000 : /[A-Za-z]/.test(v) ? Date.parse(v) - now : NaN; return Number.isNaN(ms) ? undefined : Math.max(0, ms); };
const unreachable = e => NETWORK.has(e.code ?? e.cause?.code) || e.name === "TimeoutError";

export function context(options) {
  const results = [], missing = [], map = options.map ?? {}, startedAt = Date.now(); let waited = 0;
  const add = (status, section, name, detail = "", error) => results.push({ id: resultId(section, printable(name)), status, section, name: printable(name), detail: printable(detail), ...(error ? { error } : {}) });
  const ctx = {
    results, map, missing,
    /** A part that did not run, so that no report claims it: published, handle, connection, a step of it, actions. */
    lacks(part) { if (!missing.includes(part)) missing.push(part); },
    ok: (section, name, cond, detail = "", level = "FAIL") => { add(cond ? "PASS" : level, section, name, cond ? "" : detail); return !!cond; },
    /** A word about the last check, also when it passed. */
    note(text) { results.at(-1).detail = printable(text); },
    /** A check that an exception stopped. Out of reach is told apart from wrong. */
    broke(section, name, e, level = "FAIL") {
      // A limit is allowed (7.1), so it is no fault. What it stopped was not seen, so it is no pass either.
      if (e.code === "rate_limited") { ctx.lacks("rate-limited"); add("SKIP", section, name, e.message); return false; }
      const code = e.code ?? e.cause?.code; add(level, section, name, code && !e.message.includes(code) ? `${e.message} (${code})` : e.message, unreachable(e) ? "unreachable" : undefined); return false;
    },
    skip: (section, name, detail) => add("SKIP", section, name, detail),
    shape(section, name, schemaName, value) {
      const errors = validate(schema(schemaName), value);
      return ctx.ok(section, name, errors.length === 0, errors.slice(0, 4).join("; "));
    },
    /** Never follows a redirect. Another party's host is reached only under the fetch rules of 10.1 (safe-fetch.mjs):
     *  https, public addresses, bounded size and time. --map sends an https origin to a server of your own instead.
     *  rpcId: read an event stream up to the JSON-RPC response with that id. */
    async request(url, init = {}, rpcId) {
      const u = new URL(url), timeout = options.timeout ?? 10_000;
      if (u.protocol !== "https:") throw new Error(`refusing a non-https URL: ${url}`);
      if (options.maxTime && Date.now() - startedAt > options.maxTime) throw Object.assign(new Error("the whole check takes too long"), { code: "timeout" });
      const stream = headers => isEventStream(headers.get("content-type")), read = sseReader(rpcId), complete = (piece, headers) => stream(headers) && !!read(piece); // the server may keep the stream open
      let r;
      if (!map[u.origin]) r = await safeFetch(url, { ...init, timeout, limit: LIMIT, onText: complete, ...options.net });
      else {
        const res = await fetch(map[u.origin] + u.pathname + u.search, { redirect: "manual", signal: AbortSignal.timeout(timeout), ...init }), chunks = [], decoder = new TextDecoder(); let size = 0;
        for await (const c of res.body ?? []) {
          if ((size += c.length) > LIMIT) throw new Error("response larger than 256 KB");
          chunks.push(c);
          if (complete(decoder.decode(c, { stream: true }), res.headers)) break;
        }
        r = { status: res.status, headers: res.headers, text: Buffer.concat(chunks).toString("utf8"), size };
        try { r.json = JSON.parse(r.text); } catch { /* not JSON */ }
      }
      return stream(r.headers) ? { ...r, json: sseResponse(r.text, rpcId) } : r;
    },
    /**
     * Sends a request to the inbox, and after a 429 the very same one again, with the same messageId, once the delay of
     * Retry-After has passed (7.1, 7.4). If the limit stays, or the delay is longer than this run can wait, it throws
     * "rate_limited". took: how long the last answer took, without the waits.
     */
    async patiently(send, signal) {
      for (let n = 0; ; n++) {
        const at = Date.now(), r = await send(); r.took = Date.now() - at; if (r.status !== 429) return r;
        const ms = Math.max(1000, retryAfter(r.headers.get("retry-after")) ?? 2000 * 2 ** n), late = options.maxTime && Date.now() + ms - startedAt > options.maxTime;
        if (n === REPEATS || ms > LONGEST || waited + ms > ALL || late) throw Object.assign(new Error(`rate limited: the provider answered 429 (7.1)${n ? `, also after ${n} ${n === 1 ? "wait" : "waits"}` : ""}, and this run cannot wait longer. Repeat it later, or with a higher limit for the test`), { code: "rate_limited" });
        waited += ms; options.connect?.say?.(`The provider asks for a pause (429). Going on in ${Math.ceil(ms / 1000)} seconds.`); await new Promise((done, stop) => {
          const aborted = () => { clearTimeout(t); stop(new Error("the step ended")); }, t = setTimeout(() => { signal?.removeEventListener("abort", aborted); done(); }, ms);
          if (signal?.aborted) aborted(); else signal?.addEventListener("abort", aborted, { once: true });
        });
      }
    },
    async document(section, name, url) {
      try {
        const r = await ctx.request(url);
        return ctx.ok(section, `${name} is served`, r.status === 200 && r.json && typeof r.json === "object", `status ${r.status}`) ? r : null;
      } catch (e) { ctx.broke(section, `${name} is served`, e); return null; }
    },
  };
  return ctx;
}
