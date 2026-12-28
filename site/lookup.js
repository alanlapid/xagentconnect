// The lookup page: asks this site's own /api/lookup and writes the answer as text, never as HTML.
(() => {
  const form = document.getElementById("lookup"), note = document.getElementById("lookup-note"), out = document.getElementById("lookup-result");
  if (!form) return;
  const WORDS = { found: "Found", none: "Nothing there", unknown: "Could not tell" };
  const ERRORS = { not_a_domain: "That is not a public domain.", rate_limited: "Too many lookups. Try again later.", busy: "Busy. Try again in a moment." };
  const add = (parent, tag, text) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; parent.append(el); return el; };
  const facts = (f) => f.servers ? f.servers.map((s) => `${s.name} ${s.version ?? ""} ${s.status ?? ""}`.trim()).join(", ") + (f.more ? ", and more" : "")
    : Object.entries(f).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) =>
      // said only when the domain asks for it, and in words
      k === "asksNotToBeListed" ? (v ? "asks not to be listed" : "") : `${k.replace(/_/g, " ")}: ${v}`).filter(Boolean).join(" · ");
  let latest = 0; // an answer to an earlier question is dropped
  async function ask(domain) {
    const mine = ++latest;
    out.textContent = ""; note.textContent = "Asking the sources…";
    let res, body;
    try {
      res = await fetch("/api/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ domain }) });
      body = await res.json();
    } catch { if (mine === latest) note.textContent = "The lookup did not answer. Try again."; return; }
    if (mine !== latest) return;
    out.textContent = "";
    if (!res.ok) { note.textContent = ERRORS[body.error] ?? "The lookup did not answer. Try again."; return; }
    note.textContent = `${body.domain}, checked ${new Date(body.checked_at).toLocaleString()}`;
    for (const s of body.sources) {
      const row = add(out, "div"), title = add(row, "dt", s.name), cell = add(row, "dd");
      add(title, "br"); add(title, "span", WORDS[s.status] ?? "Could not tell");
      if (s.facts) add(cell, "p", facts(s.facts));
      if (s.why) add(cell, "p", s.why);
      const small = add(cell, "p"); small.className = "small";
      const link = add(small, "a", "Source"); link.href = s.url.startsWith("https://") ? s.url : "#"; link.rel = "noopener noreferrer";
      add(small, "span", ` · ${s.terms}`);
    }
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); ask(form.domain.value); });
})();
