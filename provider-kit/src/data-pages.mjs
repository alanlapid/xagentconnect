// The screens of proposal 0008. The task, the labels and the purposes are the site's claims, inert like all of its texts.
// The provider's own word for an item stands first where it has one.
import { esc } from "./pages.mjs";
import { wordFor } from "./data.mjs";

export function createDataPages({ path, pages }) {
  const { host, hidden, inert, when, back } = pages.parts;
  const shown = v => typeof v === "boolean" ? (v ? "Yes" : "No") : inert(String(v));
  const title = (name, label) => { const word = wordFor(name); return word ? `<b>${esc(word)}</b><br><small>The site calls it: ${inert(label)}</small>` : `<b>${inert(label)}</b><br><small>In the site’s words</small>`; };
  const notice = policy => `<p>How the site uses your data, in its own words: <a href="${esc(policy)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">privacy notice at ${esc(new URL(policy).host)}</a></p>`;
  function input(d, name, value, id) {
    const v = value ?? "", at = `id="${id}" name="${name}" autocomplete="off"`;
    if (d.type === "boolean" || d.type === "choice") return `<select ${at}><option value="">Choose</option>${(d.type === "boolean" ? [["true", "Yes"], ["false", "No"]] : d.choices.map(c => [c, c])).map(([k, t]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${inert(t)}</option>`).join("")}</select>`;
    return `<input ${at} value="${esc(v)}"${{ integer: ' inputmode="numeric" maxlength="17"', date: ' type="date"', time: ' type="time"', email: ' inputmode="email" maxlength="200"', tel: ' inputmode="tel" maxlength="40"' }[d.type] ?? ` maxlength="${(d.max_length ?? 200) * 2}"`}>`;
  }
  const radio = (i, form, on, text) => `<label><input type="radio" name="f${i}" value="${form}"${on ? " checked" : ""}> ${text}</label><br>`;

  return {
    edit: ({ siteHost, claimedName, handle, policy, request, values, problems, fields, at }) => pages.layout("What do you want to give this site?", `<section><p>${host(siteHost)}</p><p class="soft">It calls itself “${inert(claimedName)}”. That is the site’s own claim. Check the address above.</p>
<p>Your handle: <b translate="no">${esc(handle)}</b></p><p>What it says you are doing: ${inert(request.task)}</p></section>
<p>Nothing leaves yet: you see it all once more before you approve. Never write a password, a card number or a code here.</p>
<form method="post" action="${esc(at.action)}">${hidden(fields)}${request.items.map((d, i) => `<section><p>${title(d.name, d.label)}</p><p>What for, says the site: ${inert(d.purpose)}</p>${d.required === false ? '<p class="soft">Optional. It stays off unless you turn it on.</p>' : ""}
${radio(i, "full", values[`f${i}`] === "full", "Give this")}<label for="v${i}" class="soft">${wordFor(d.name) ? esc(wordFor(d.name)) : inert(d.label)}</label>${input(d, `v${i}`, values[`v${i}`], `v${i}`)}
<label><input type="checkbox" name="k${i}" value="1"${values[`k${i}`] === "1" ? " checked" : ""}> Keep it here for next time</label><br>
${d.less ? `${radio(i, "less", values[`f${i}`] === "less", `Give less. The site calls it: ${inert(d.less.label)}`)}${input(d.less, `l${i}`, values[`l${i}`], `l${i}`)}<br>` : ""}${radio(i, "", !["full", "less"].includes(values[`f${i}`]), "Do not give it")}${problems[i] ? `<p role="alert"><b>${esc(problems[i])}</b></p>` : ""}</section>`).join("")}
<p>The site can do without what you do not give, or ask you there. It is not told why.</p>${notice(policy)}<button class="main">Continue</button><button name="answer" value="refuse" formaction="${esc(at.refuse)}" formnovalidate>Do not connect</button></form>`),

    /** The part of the consent screen with the exact values. The passkey stands for these and no others. */
    given: ({ request, given, open, id, at, policy }) => { const has = d => Object.hasOwn(given, d.name), yes = request.items.filter(has), no = request.items.filter(d => !has(d));
      return `<h2>It will get exactly this, once</h2><p>What it says you are doing: ${inert(request.task)}</p>${yes.length ? `<table>${yes.map(d => { const g = given[d.name], less = g.form === "less"; return `<tr><th>${title(d.name, d.label)}${less ? `<br><small>Less than it asked. The site calls it: ${inert(d.less.label)}</small>` : ""}</th><td><pre translate="no">${shown(g.value)}</pre><small>What for, says the site: ${inert(d.purpose)}</small></td></tr>`; }).join("")}</table>` : "<p><b>Nothing.</b> Only the connection.</p>"}
${no.length ? `<p>You do not give: ${no.map(d => wordFor(d.name) ? esc(wordFor(d.name)) : `what the site calls “${inert(d.label)}”`).join(", ")}.</p>` : ""}<p>With these the site can recognise you, here and together with others who have them. Ending the connection does not take them back.</p>${notice(policy)}
<form method="post" action="${esc(at.action)}">${hidden({ request: id, open, change: "1" })}<button>Change what I give</button></form>`; },

    mine: ({ saved, log, csrf }) => pages.layout("Your details", `<p>What you chose to keep, and which sites got what. Nothing leaves without your approval of that very thing.</p><h2>Kept here</h2>${saved.length ? saved.map(r => `<section><p>${title(r.name, r.label)}</p><pre translate="no">${r.value === null ? "It cannot be read any more." : shown(r.value)}</pre>${r.domain ? `<p class="soft">Only for ${esc(r.domain)}</p>` : ""}
<form method="post" action="${path}/data/${esc(r.id)}/delete">${hidden({ csrf })}<button>Delete it</button></form></section>`).join("") : '<p class="soft">Nothing.</p>'}
<h2>Given to sites</h2>${log.length ? `<table>${log.map(r => `<tr><th>${host(r.host)}<br><small>${when(r.at)}</small></th><td>${r.items.map(i => `${i.word ? esc(i.word) : `what the site calls “${inert(i.label)}”`}${i.form === "less" ? " (less than asked)" : ""}`).join("<br>")}</td></tr>`).join("")}</table><p class="soft">Without the values. To have a site delete them, ask the site.</p>` : '<p class="soft">Nothing.</p>'}${back}`),
  };
}
