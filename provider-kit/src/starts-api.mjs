// The local API for an agent that may ask for actions (proposal 0005), with the secret of provider.starts.connect or
// delegate. What comes back is closed values: no text of a site, and no route that approves, allows or widens anything.
const STATUS = { not_available: 404, not_found: 404, slow_down: 429, limit: 429, bad_request: 400, bad_values: 400, bad_signature: 401 };

export const isStartKey = authorization => /^Bearer xas_[A-Za-z0-9_-]{43}$/.test(authorization ?? "");

/** Answers route(request, { bodyOf, json, closed }), for createLocalApi. */
export function createStartsApi({ provider }) {
  return async function route(request, { bodyOf, json, closed }) {
    const me = await provider.starts?.byKey(request.headers.get("authorization").slice(7)); if (!me) return json({ error: "invalid_key" }, 401, { "www-authenticate": "Bearer" });
    const [, version, what, id, verb, more] = new URL(request.url).pathname.split("/"), get = request.method === "GET", post = request.method === "POST";
    const said = (r, status = 200) => r.refused ? json({ error: r.refused }, STATUS[r.refused] ?? 409) : json(r, status);
    if (version === "v1" && more === undefined) {
      if (get && what === "catalogue" && !id) return json({ actions: await provider.starts.catalogue(me) });
      // The names are ours: a member of the body can neither replace who asks nor add anything.
      const members = async names => { const b = await bodyOf(request); if (Object.keys(b).some(k => !names.includes(k))) throw closed(400, "bad_request"); return b; };
      if (post && what === "requests" && !id) return said(await provider.starts.request({ ...await members(["action_ref", "values", "request_id"]), ...me }), 201);
      if (get && what === "requests" && id && !verb) return said(await provider.starts.status({ ...me, id }));
      if (post && what === "helpers" && !id) return said(await provider.starts.delegate({ ...await members(["actions", "perDay", "hours"]), ...me }), 201);
      if (post && what === "helpers" && verb === "end") return json({ done: await provider.starts.endHelper({ ...me, helperId: id }) });
    }
    throw closed(404, "not_found");
  };
}
