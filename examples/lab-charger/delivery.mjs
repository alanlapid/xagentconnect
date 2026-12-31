// A pretend delivery: what this site asks for one task, with the agent or with its own form (proposal 0008, a draft).
// It is the same few things both ways, they are kept for an hour, and nothing is ever sent.
import { inert } from "../../site-kit/src/index.mjs";
import { formOf, isValue } from "../../site-kit/src/data-rules.mjs";

const MINUTE = 60_000, DAY = 86400_000, KIND = "lab-delivery";
/** How long this site shows what it got. The person reads it with each item, before they give it. */
export const KEPT = 60 * MINUTE;
const GONE = "This test site deletes it after 1 hour.";
/** No street, no telephone, no e-mail: a pretend parcel does not need them. The names are not autofill tokens on purpose, so that a
 * provider does not put the real name or postcode of the person there by itself. A real shop does the opposite. */
export const ITEMS = [
  { name: "parcel-name", type: "text", label: "Name on the parcel", purpose: `To write it on a pretend label. A made-up name is fine. ${GONE}`, max_length: 40 },
  { name: "parcel-postcode", type: "text", label: "Postcode", purpose: `To choose a pretend route. A made-up one is fine. ${GONE}`, max_length: 10, less: { type: "text", label: "Only its first part", max_length: 4 } },
  { name: "delivery-time", type: "choice", label: "Time of day", purpose: `To choose a pretend round. ${GONE}`, choices: ["Morning", "Afternoon", "Evening"] },
  { name: "delivery-note", type: "text", label: "A word for the courier", purpose: `To print it under the name. Leave it out if you like. ${GONE}`, max_length: 60, required: false }];
export const PATHS = { page: "/delivery", form: "/delivery/form", remove: "/delivery/delete", privacy: "/privacy" };
/** For dataRequests of the kit. */
export const REQUEST = { task: "Send a pretend parcel", items: ITEMS, form: PATHS.form, after: PATHS.page };
/** Made up, and already in the form, so that nobody has to think of something or type what is theirs. */
const MADE_UP = { "parcel-name": "Robin Example", "parcel-postcode": "ZZ1 1ZZ", "delivery-time": "Afternoon" };

/** { name: { form, value } } with everything that is required and nothing that was not asked for, or null. */
export function complete(data) {
  const out = {};
  for (const item of ITEMS) {
    const x = Object.hasOwn(data, item.name) ? data[item.name] : undefined;
    if (!x) { if (item.required === false) continue; return null; }
    const datum = formOf(item, x.form); if (!datum || !isValue(datum, x.value)) return null;
    out[item.name] = { form: x.form, value: x.value };
  }
  return out;
}

export function createDeliveries({ store, now, onError }) {
  /** `until` ends it for everybody. The record is found by that date and deleted; expiresAt is only for when nobody came to do it. */
  async function keep(account, by, data) {
    const t = now(), value = { by, data, at: t, until: t + KEPT }, options = { at: value.until, expiresAt: value.until + DAY };
    for (let n = 0; n < 10; n++) { const held = await store.get(KIND, account); if (held ? await store.replace(KIND, account, held.version, value, options) : await store.create(KIND, account, value, options)) return; }
    throw new Error("a delivery is changing too often");
  }
  const remove = account => store.take(KIND, account);
  return {
    keep, remove,
    async of(account) { const held = await store.get(KIND, account); if (!held) return null; if (held.value.until > now()) return held.value; await remove(account); return null; },
    /** Also with the module off: what came before that has to go too. */
    async sweep() { for (const { id } of await store.due(KIND, now(), 100)) try { const v = await store.get(KIND, id); if (v && v.value.until <= now()) await remove(id); } catch (e) { onError(e, "delivery"); } } };
}

const button = (path, text, fields = "") => `<form method="post" action="${path}">${fields}<button>${text}</button></form>`;
/** what: the delivery, or null. c: the connection, or null. standing: is there a mandate or another approver that a new connection would end? */
export function deliveryPage({ what, c, standing, connect }) {
  const about = '<p class="note"><b>Nothing is sent. There is no parcel.</b> Give made-up things, not your own. This site deletes them after 1 hour.</p>';
  if (what) return `${about}<h2>What this site got</h2><p>${what.by === "agent" ? "From your agent’s provider, after you approved it there. This is all that arrived:" : "From the form on this site:"}</p>
<ul>${ITEMS.map(i => { const x = what.data[i.name]; return `<li>${i.label}: ${x ? `<b>${inert(x.value)}</b>${x.form === "less" ? " (only a part of it, as you chose)" : ""}` : "not given"}</li>`; }).join("")}</ul>
<p>It is shown until ${new Date(what.until).toISOString().slice(0, 16).replace("T", " ")} UTC, only in this browser.</p>${button(PATHS.remove, "Delete it now")}`;
  const ask = '<input type="hidden" name="data" value="delivery">', live = c && !c.suspended;
  return `${about}<h2>With your agent</h2><p>Your provider shows you each thing that this site asks for, and what for. You decide there, once.</p>
${live ? `${button("/agent/connect", "Use my agent", `${ask}<input type="hidden" name="handle" value="${inert(c.handle)}">`)}<p>It connects <b translate="no">${inert(c.handle)}</b> again, for this.${standing ? " <b>The machines, agents and other people that you allowed here end with the connection that you have now.</b>" : ""}</p>` : connect(ask)}
<h2>Without it</h2><p><a href="${PATHS.form}">Fill in the form</a>. It asks for the same.</p><p>You come to the form too if your provider cannot answer this yet, or if you leave out something that is needed.</p>
<h2>What it asks for</h2><ul>${ITEMS.map(i => `<li><b>${i.label}</b>${i.required === false ? " (optional)" : ""}. ${i.purpose}${i.less ? ` You can give less: ${i.less.label.toLowerCase()}.` : ""}</li>`).join("")}</ul>`;
}
export const formPage = (wrong = false) => `<p class="note"><b>Nothing is sent. There is no parcel.</b> What is written here is made up. Leave it like that. This site deletes it after 1 hour.</p>${wrong ? "<p><b>Something is missing or does not fit.</b> Nothing was kept.</p>" : ""}
<form method="post" action="${PATHS.form}">${ITEMS.map(i => { const need = i.required === false ? "" : " required"; return `<p><label>${i.label}${need ? "" : " (optional)"}<br>${i.type === "choice"
    ? `<select name="${i.name}"${need}>${i.choices.map(v => `<option${v === MADE_UP[i.name] ? " selected" : ""}>${v}</option>`).join("")}</select>` : `<input name="${i.name}" maxlength="${i.max_length}" value="${MADE_UP[i.name] ?? ""}" autocomplete="off"${need}>`}</label></p>`; }).join("")}<button>Send the pretend parcel</button></form><p><a href="${PATHS.page}">Back</a></p>`;
/** The fields of the form as the same thing that an agent gives. */
export const fromForm = fields => complete(Object.fromEntries(ITEMS.map(i => [i.name, (fields.get(i.name) ?? "").trim()]).filter(([, v]) => v).map(([k, value]) => [k, { form: "full", value }])));

export const privacyPage = () => `<p>This is a test site. Nothing real is behind it, and it is not a place for real personal data.</p>
<h2>The pretend delivery</h2><ul>${ITEMS.map(i => `<li><b>${i.label}</b>${i.required === false ? ", only if you give it" : ""}: shown to you for 1 hour. Then it is deleted.</li>`).join("")}</ul>
<p>You can delete it before, on <a href="${PATHS.page}">its page</a>. After the hour nobody is shown it any more. The record is then erased with a later visit that anybody makes: within another hour, while the site has visits. It goes to nobody else, it is in no address and no log, and it is used for nothing but that page.</p>
<h2>The rest</h2><p>A random account for each browser, in a cookie. If you connect an agent: its address, the keys and tokens of the connection, and what was signed and reserved. Reservations go after 30 days. “Delete my test account” on <a href="/">the first page</a> deletes the account and what it holds.</p>`;
