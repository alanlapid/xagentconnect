// The owner's screens for standing permissions (5.3 and 6): create, read, run, end and revoke.
import { esc, visible } from "./pages.mjs";
import { refuse } from "./sites.mjs";
import { MAX } from "./standing-rules.mjs";

export function createStandingPages({ path, now, pages, respond, standing, connections, csrf, topics }) {
  const base = `${path}/standing`, inert = v => esc(visible(v, { lines: true }));
  const when = t => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const hidden = fields => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const button = (id, what, fields, label, main) => `<form method="post" action="${base}/${esc(id)}/${what}">${hidden(fields)}<button${main ? ' class="main"' : ""}>${esc(label)}</button></form>`;
  const RULE = "These are facts about a business or service offered to the public, such as its opening hours. No personal data (names, addresses, contact details, whereabouts, schedules, health), nothing about money, credentials, codes, security or access, and nothing that commits you or cannot be undone.";

  /** The whole permission, as the statement says it. */
  const show = s => `${s.authorization_details[0].answers.map(a => `<section><p><b>${esc(a.topic)}</b>: ${inert(a.topic_label)}</p><pre>\n${inert(a.text)}</pre></section>`).join("")}
<table><tr><th>Ends</th><td>${when(s.exp * 1000)}</td></tr><tr><th>Length of a run</th><td>${s.run_max_seconds / 3600} hours at most</td></tr>
<tr><th>Replies</th><td>${s.quota.per_hour} in any hour, ${s.quota.per_run} in a run, ${s.quota.total} in all</td></tr></table>`;

  async function index(owner) {
    const rows = [];
    for (const c of await connections.list(owner.id)) {
      const held = await standing.read(c.id), v = held?.ownerId === owner.id ? held : undefined;
      rows.push(`<tr><td><a href="${base}/${esc(c.id)}">${esc(c.host)}</a></td><td>${v?.permission ? standing.live(v.run) ? "Run on" : "Signed, no run" : "None"}</td></tr>`);
    }
    return pages.layout("Standing replies", `<p>Answers that you write and sign once. Your agent sends them without asking again, only during a run that you start. Actions are never covered.</p>
${rows.length ? `<table>${rows.join("")}</table>` : '<p class="soft">No connected sites.</p>'}<p><a href="${path}/">Back to your agent</a></p>`);
  }

  async function connection(owner, id) {
    const c = await standing.mine(owner.id, id), held = await standing.read(id), v = held?.ownerId === owner.id ? held : undefined, p = v?.permission, s = p && JSON.parse(p.statement);
    const token = { csrf: csrf(owner) }, on = p && standing.live(v.run), over = s && now() >= s.exp * 1000;
    let accepts; try { accepts = !!await standing.accepting(c); } catch { accepts = false; }
    const current = p ? `<h2>Signed permission</h2>${show(s)}<p class="soft">Sent so far: ${p.total}.</p>
${on ? `<p role="status"><b>A run is on until ${when(v.run.endsAt)}.</b></p>${button(id, "end", token, "End the run")}` : over ? "<p>It has ended.</p>" : `<p>No run: nothing is sent.</p>${button(id, "start", { ...token, run: v.token }, "Start a run", true)}`}
${button(id, "revoke", token, "Revoke permission")}<p class="soft">A reply that the site has already received cannot be recalled.</p>` : "";
    const answer = i => `<h2>Answer ${i}${i > 1 ? " (optional)" : ""}</h2><p><label for="topic${i}">The site's message</label><br><select id="topic${i}" name="topic${i}">${Object.entries(topics).map(([k, label]) => `<option value="${esc(k)}">${esc(label)}</option>`).join("")}</select></p>
<p><label for="text${i}">Your answer, sent exactly as written</label><textarea id="text${i}" name="text${i}" maxlength="${MAX.text * 2}"${i === 1 ? " required" : ""}></textarea></p>`;
    const number = (name, label, max, value = max) => `<p><label for="${name}">${label} (1 to ${max})</label><input id="${name}" name="${name}" type="number" min="1" max="${max}" value="${value}" required></p>`;
    const form = accepts ? `<h2>${p ? "Replace it with a new permission" : "New permission"}</h2><p class="soft">${RULE}</p>
<form method="post" action="${base}/${esc(id)}/review">${hidden(token)}${[1, 2, 3].map(answer).join("")}
${number("days", "Days it lasts", 7)}${number("hours", "Hours a run lasts", 8)}${number("per_hour", "Replies in any hour", MAX.per_hour)}${number("per_run", "Replies in a run", MAX.per_run)}${number("total", "Replies in all", MAX.total)}
<button class="main">Review permission</button></form>` : '<p class="soft">This site does not take standing replies now.</p>';
    const records = await standing.records(owner.id, id);
    const log = records.length ? `<h2>Sent and held</h2><table>${records.map(r => `<tr><td><a href="${path}/messages/${esc(r.task)}">${when(r.at)}</a></td><td>${r.result === "sent" ? `Sent ${esc(r.answer)}` : `Held at step ${r.step}: ${esc(why(r))}`}</td></tr>`).join("")}</table>` : "";
    return pages.layout("Standing replies", `<p>${esc(c.host)}</p>${v?.run?.endedAt !== undefined ? `<p>The last run ended: ${esc(v.run.why)}.</p>` : ""}${current}${log}${form}<p><a href="${base}">Back</a></p>`);
  }
  const why = r => r.why ?? (r.signals.length && r.step === 4 ? r.signals.join(", ") : { 1: "the permission did not apply", 2: "no run", 3: "already answered or refused", 4: "a risk signal", 5: "topic or meaning", 6: "your permission system objected", 7: "quota" }[r.step]);

  async function review(owner, id, form) {
    const number = name => Number(form.get(name));
    const answers = [1, 2, 3].map(i => ({ topic: form.get(`topic${i}`) ?? "", text: String(form.get(`text${i}`) ?? "").replace(/\r\n?/g, "\n") })).filter((a, i) => i === 0 || a.text.trim());
    const made = await standing.prepare(owner, id, { answers, seconds: number("days") * 86_400, runSeconds: number("hours") * 3600, quota: { per_hour: number("per_hour"), per_run: number("per_run"), total: number("total") } });
    return pages.layout("Sign this permission?", `<section><p>Site: <span class="host">${esc(made.connection.host)}</span></p></section>
<p><b>These answers will be sent to this site without asking again</b>, during runs that you start.</p>${show(JSON.parse(made.statement))}<p>By signing you confirm this rule. ${RULE}</p>
<form method="post" action="${base}/${esc(id)}/sign">${hidden({ csrf: csrf(owner), permission: made.s256, assertion: "", decision: "" })}
<button type="button" class="main" data-passkey="${esc(JSON.stringify(made.options))}">Sign with passkey</button><p role="alert" data-say></p></form><p><a href="${base}/${esc(id)}">Do not sign</a></p>`, true);
  }

  /** The routes under /connections/standing. The caller has checked the origin of a POST and who is signed in. */
  return async function route(owner, id, what, form) {
    const back = () => respond.redirect(`${base}/${encodeURIComponent(id)}`);
    if (!form) {
      if (!id && !what) return respond.page(await index(owner));
      if (id && !what) return respond.page(await connection(owner, id));
    } else if (id && what) {
      if (form.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again.");
      if (what === "review") return respond.page(await review(owner, id, form));
      if (what === "sign") { await standing.sign(owner, id, form.get("permission"), form.get("assertion")); return back(); }
      if (what === "start") { await standing.startRun(owner.id, id, form.get("run")); return back(); }
      if (what === "end") { await standing.endRun(owner.id, id); return back(); }
      if (what === "revoke") { await standing.revoke(owner.id, id); return back(); }
    }
    throw refuse(404, "There is nothing at this address.");
  };
}
