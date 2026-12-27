// Questions of a site for one datum (proposal 0007, section 7). The owner gives it, gives less, or declines. What is given
// is lent: it has an end, and from then on this provider no longer hands it out.
import { sha256 } from "./jose.mjs";
import { refuse } from "./sites.mjs";
import { valueProblem } from "./playbook.mjs";
import { LENT, LIMITS } from "./moves.mjs";

const DAY = 24 * 3600_000;
const SAY = { pending: "Waiting for you", given: "You gave it", declined: "You did not give it", expired: "Expired", cancelled: "Cancelled" };
const WHY = { replaced: "the site sent a newer one", withdrawn: "the site took it back", connection_ended: "the connection ended", switched_off: "this is no longer allowed", said_no: "you said no to the same question" };

export function createAsks({ path, store, issuer, now, connections, moves, pages, respond, verify, csrf, emit, bell }) {
  const options = a => ({ group: a.ownerId, expiresAt: Math.max(a.until, a.given?.keepUntil ?? 0) + 30 * DAY });
  const say = a => `${SAY[a.status]}${a.why ? `: ${WHY[a.why]}` : ""}.`;
  /** A "no" is kept for the person, the site's domain and the datum, so that a new connection or question does not get around it. */
  const noId = (ownerId, domain, name) => sha256(JSON.stringify([ownerId, domain, name]));

  async function settle(id, status, more = {}) {
    for (let n = 0; n < 5; n++) {
      const held = await store.get("ask", id); if (held?.value.status !== "pending") return null;
      const next = { ...held.value, ...more, status };
      if (!await store.replace("ask", id, held.version, next, options(next))) continue;
      await moves.release(next.connection, next.grantId, id, status);
      await emit({ type: "ask", from: "site", ownerId: next.ownerId, connectionId: next.connection, askId: id, status });
      return next;
    }
    return null;
  }
  async function current(ownerId, id) {
    let a = (await store.get("ask", id))?.value;
    if (!a || a.ownerId !== ownerId) throw refuse(404, "There is no such question.");
    if (a.status === "pending" && a.until <= now()) a = await settle(id, "expired") ?? (await store.get("ask", id)).value;
    if (a.status === "pending") {
      const c = await connections.usable(a.connection, a.grantId), why = !c ? "connection_ended" : await moves.stands(c, id, a.site) ? undefined : "switched_off";
      if (why) a = await settle(id, "cancelled", { why }) ?? (await store.get("ask", id)).value;
    }
    return a;
  }
  const saidNo = async (ownerId, domain, name) => !!await store.get("site-no", noId(ownerId, domain, name));
  async function prepare(id, a) {
    const value = { ...a, status: "pending", at: now() };
    if (await store.create("ask", id, value, options(value))) await emit({ type: "ask", from: "site", ownerId: a.ownerId, connectionId: a.connection, askId: id, status: "pending" });
    await current(a.ownerId, id); // turned off, or ended, at this very moment: then it does not wait for anybody
  }

  const page = async (owner, id) => { const a = await current(owner.id, id); return respond.page(pages.ask({ id, siteHost: a.host, ask: a, open: a.status === "pending", say: say(a), now: now(), csrf: csrf(owner) })); };
  const datumOf = (a, form) => form === "less" ? a.entry.datum.less : form === "full" ? a.entry.datum : undefined;
  /** What the form says, checked. Nothing is corrected: what is shown next is what will be sent. */
  function read(a, form) {
    const level = form.get("form"), datum = datumOf(a, level); if (!datum) throw refuse(400, "Choose what to give.");
    const raw = (form.get("value") ?? "").trim(), value = datum.type === "integer" && /^-?\d{1,16}$/.test(raw) ? Number(raw) : datum.type === "boolean" && ["true", "false"].includes(raw) ? raw === "true" : raw, problem = valueProblem(datum, value);
    if (problem) throw refuse(400, `That cannot be sent: ${problem}.`);
    return { level, value };
  }
  const binding = (id, a, x) => [id, a.grantId, x.level, x.value, x.keepUntil];
  async function review(owner, id, form) {
    const a = await current(owner.id, id); if (a.status !== "pending") return respond.redirect(`${path}/asks/${id}`);
    const days = form.get("days"); if (days && !/^\d{1,2}$/.test(days)) throw refuse(400, "Choose for how long.");
    const x = { ...read(a, form), keepUntil: Math.min(a.keepUntil, days ? now() + Number(days) * DAY : Infinity) };
    if (x.keepUntil <= now()) throw refuse(400, "That time is over already.");
    return respond.page(pages.askReview({ id, siteHost: a.host, ask: a, datum: datumOf(a, x.level), given: x, fields: { form: x.level, value: String(x.value), until: String(x.keepUntil) }, options: await verify.options(owner, "lend", binding(id, a, x)) }));
  }
  /** One write gives it. The Task shows it from then on (lentOf), so nothing can be half given. */
  async function give(owner, id, form) {
    const there = respond.redirect(`${path}/asks/${id}`); if (form.get("decision") !== "approve") return there;
    const a = await current(owner.id, id); if (a.status !== "pending") return there;
    const x = { ...read(a, form), keepUntil: Number(form.get("until")) };
    await verify.check(owner, "lend", binding(id, a, x), form.get("assertion"));
    if (!(x.keepUntil > now() && x.keepUntil <= a.keepUntil)) throw refuse(400, "That time is over already.");
    if ((await current(owner.id, id)).status !== "pending") return there; // taken back while the passkey was asked
    if (await settle(id, "given", { given: { form: x.level, value: x.value, keepUntil: x.keepUntil } })) await bell?.ring(a.connection, a.task);
    return there;
  }
  async function decline(owner, id) {
    const a = await current(owner.id, id);
    if (a.status === "pending") {
      const no = noId(owner.id, a.domain, a.entry.datum.name), o = { group: owner.id, expiresAt: now() + LIMITS.noDays * DAY };
      await store.create("site-no", no, {}, o); // first: a "no" that is only half written still holds
      await settle(id, "declined");
      // The same question may wait under another connection of that domain.
      for (const { id: other, value: b } of await store.list("ask", owner.id, 500)) if (b.status === "pending" && b.domain === a.domain && b.entry.datum.name === a.entry.datum.name) await settle(other, "cancelled", { why: "said_no" });
    }
    return respond.redirect(`${path}/asks/${id}`);
  }

  /** The Artifact with the datum, while it is lent. The site sees it and nothing about the decision otherwise. */
  async function lentOf(id) {
    const a = (await store.get("ask", id ?? "-"))?.value, g = a?.given; if (!g || g.keepUntil <= now()) return [];
    const c = (await connections.get(a.connection))?.value; if (!connections.live(c) || c.grantId !== a.grantId) return []; // lent under one grant, not to the next
    return [{ artifactId: `lent-${id}`, parts: [{ text: String(g.value) }], metadata: { [LENT]: { operation_id: a.operation, revision: a.revision, datum: a.entry.datum.name, form: g.form, value: g.value, keep_until: new Date(g.keepUntil).toISOString() } } }];
  }
  /** Identifiers and closed values. No text of the site, except its host, and no datum. */
  const summary = (id, a) => ({ id, connectionId: a.connection, host: a.host, status: a.status, say: say(a), at: a.at, until: a.until, url: `${issuer}${path}/asks/${id}` });
  const get = async (ownerId, id) => summary(id, await current(ownerId, id));
  const list = async ownerId => Promise.all((await store.list("ask", ownerId, 50)).map(async ({ id, value }) => summary(id, await current(ownerId, id).catch(() => value)))); // one that fails must not hide the others, nor the page that ends a connection
  return { settle, current, saidNo, prepare, page, review, give, decline, lentOf, get, list };
}
