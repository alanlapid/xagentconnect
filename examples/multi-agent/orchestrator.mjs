// An orchestrator with three agents of its own, beside an xAgentConnect provider. It uses HTTP only, and nothing of the
// kit: write yours in any language. To read and to copy from, not a framework.
//
//   orders    has the owner's instructions prepared as actions, at one shop and with one action
//   replies   writes drafts for the messages that arrive
//   courier   writes to another person's agent when an action is done (contact.mjs)
//
// Each has a key of its own, so none can do the work of another. None of them can approve.
import http from "node:http";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";

const sha = v => createHash("sha256").update(v).digest();

/** One agent's way to the provider. Answers the JSON; an error carries the closed code of the API. */
export const client = (base, key) => async (method, path, body) => {
  const r = await fetch(base + path, { method, redirect: "error", signal: AbortSignal.timeout(90_000), headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
  const json = await r.json(); if (!r.ok) throw Object.assign(new Error(json.error), { status: r.status, code: json.error });
  return json;
};

/**
 * api: where the local API answers. keys: { orders, replies }. file: where parked work is kept, so that a restart loses nothing.
 * done(action): what your platform does next. Answers { onEvent, sweep, parked, listen }.
 */
export function createOrchestrator({ api, keys, file, done = async () => {}, log = console.log }) {
  const orders = client(api, keys.orders), replies = client(api, keys.replies);
  const state = file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { parked: {}, seen: [] };
  const save = () => { if (file) { writeFileSync(`${file}.new`, JSON.stringify(state), { mode: 0o600 }); renameSync(`${file}.new`, file); } };

  /** Closes a wait. `unknown` is never tried again: the site may have acted, and only the person can look there. */
  async function resume(id, status) {
    const work = state.parked[id]; if (!work) return;
    log(`orders: ${id} ended as ${status}`);
    if (status === "sent") await done({ id, ...work });
    delete state.parked[id]; save();
  }

  /** Identifiers and closed values, so it may start a workflow. Throwing makes the provider send it again. */
  async function onEvent(e) {
    if (state.seen.includes(e.id)) return;
    if (e.type === "instruction") {
      try {
        const a = await orders("POST", "/v1/actions", { instructionId: e.instructionId });
        state.parked[a.id] = { connectionId: a.connectionId, url: a.url, deadline: a.deadline }; // the workflow waits here, not a process
        log(`orders: prepared ${a.id}. It waits for the owner at ${a.url}`);
      } catch (x) { if (!["not_prepared", "no_actions", "not_found", "already_taken"].includes(x.code)) throw x; log(`orders: not prepared (${x.code})`); }
    }
    if (e.type === "action") await resume(e.proposalId, e.status);
    if (e.type === "message" && e.messageId) {
      try { await replies("POST", `/v1/messages/${e.messageId}/draft`, { text: "Thank you, I have your message." }); log(`replies: a draft for ${e.messageId}`); }
      catch (x) { if (!["not_found", "closed", "changed"].includes(x.code)) throw x; }
    }
    state.seen = [...state.seen, e.id].slice(-1000); save();
  }

  /** On a timer: events can be late, or lost with this machine. Whatever is over is closed here. */
  async function sweep() {
    for (const id of Object.keys(state.parked)) {
      const a = await orders("GET", `/v1/actions/${id}`).catch(x => x.code === "not_found" ? { status: "gone" } : null);
      if (a && !["pending", "approved"].includes(a.status)) await resume(id, a.status);
    }
  }

  /** Where the provider sends its events: XAC_NOTIFY_URL, with XAC_ADAPTER_TOKEN. */
  const listen = ({ port, token }) => new Promise((ready, failed) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (req.method !== "POST" || !timingSafeEqual(sha(req.headers.authorization ?? ""), sha(`Bearer ${token}`))) return res.writeHead(401).end();
        let text = ""; for await (const c of req) if ((text += c).length > 16_384) return res.writeHead(413).end();
        await onEvent(JSON.parse(text)); res.writeHead(204).end();
      } catch (e) { log(`event not taken: ${e.message}`); res.writeHead(500).end(); }
    });
    server.once("error", failed).listen(port, "127.0.0.1", () => ready(server));
  });
  return { onEvent, sweep, listen, parked: () => ({ ...state.parked }) };
}
