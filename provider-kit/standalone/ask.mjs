// The page where the owner tells an agent what to do at a site: every action begins here, in the owner's words (8.2 rule 7).
//   With an isolated model and the local API   the words wait, and one of the owner's agents has them prepared
//   With an isolated model only                they are prepared at once
//   Without a model                            the owner fills in the form
// Nothing is sent from here: the approval screen comes after, with the passkey.
import { esc, visible } from "../src/pages.mjs";
import { createPreparer } from "../src/local-api.mjs";

/** choose: the isolated model, as in src/local-api.mjs. instructions(): where words wait for an agent, if there is a local API. */
export function createAsk({ choose, instructions = () => undefined, onError = (e, where) => console.error(`[xagentconnect] ${where}: ${e.message}`) } = {}) {
  return async function ask(request, { form, provider, owner, layout, origin }) {
    const url = new URL(request.url); if (url.pathname !== "/ask") return null;
    const me = await owner(request); if (!me) return new Response(null, { status: 303, headers: { location: "/account/signin?next=%2Fask" } });
    const html = (body, status = 200) => new Response(layout("Tell your agent what to do", body), { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
    const back = "<p><a href=\"/ask\">Back</a></p>", go = to => new Response(null, { status: 303, headers: { location: new URL(to).pathname } });
    const byHand = !choose || url.searchParams.get("by") === "hand", connections = (await provider.connections.list(me.id)).filter(c => c.act);
    if (request.method === "POST") {
      if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
      const f = await form(), instruction = f.get("instruction") ?? "";
      try {
        if (byHand) { const [connectionId, tool] = (f.get("tool") ?? "").split(" "); return go((await provider.actions.propose({ ownerId: me.id, connectionId, tool, args: f.get("args"), instruction })).url); }
        const connection = connections.find(c => c.id === f.get("site")); if (!connection) return html(`<p>Choose a connected site.</p>${back}`, 400);
        const waiting = instructions();
        if (waiting) { await waiting.add({ ownerId: me.id, connectionId: connection.id, text: instruction }); return html("<p role=\"status\"><b>Your agents have it.</b> When one of them has prepared the action, it waits for your passkey.</p><p><a href=\"/connections/\">Messages and actions</a></p>"); }
        return go((await createPreparer({ provider, choose })({ ownerId: me.id, connectionId: connection.id, instruction })).url);
      } catch (e) { if (!e.expected && !e.closed) onError(e, "ask"); return html(`<p>${e.expected ? esc(visible(e.message)) : "It could not be prepared. Nothing was sent. You can fill it in yourself."}</p>${back}${byHand ? "" : "<p><a href=\"/ask?by=hand\">Fill it in yourself</a></p>"}`, e.expected ? e.status : 422); }
    }
    const words = "<p><label>Your instruction <textarea name=\"instruction\" required maxlength=\"4000\"></textarea></label></p>", none = "<p>No connected site offers actions yet. The list arrives a second or two after connecting.</p>";
    if (!byHand) return html(connections.length ? `<form method="post" action="/ask">${words}<p><label>Site <select name="site">${connections.map(c => `<option value="${esc(c.id)}">${esc(c.host)}</option>`).join("")}</select></label></p><button class="main">Prepare</button></form><p><a href="/ask?by=hand">Fill it in yourself</a></p>` : none);
    const options = [];
    for (const c of connections) for (const t of await provider.actions.tools(me.id, c.id)) options.push(`<option value="${esc(`${c.id} ${t.name}`)}">${esc(t.name)} at ${esc(c.host)}</option>`);
    return html(options.length ? `<form method="post" action="/ask${choose ? "?by=hand" : ""}">${words}<p><label>Action <select name="tool">${options.join("")}</select></label></p>
    <p><label>Arguments, as JSON <textarea name="args">{}</textarea></label></p><button class="main">Prepare</button></form>` : none);
  };
}
