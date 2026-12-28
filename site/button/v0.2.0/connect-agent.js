/*! Connect Agent v0.2.0, the standard button of xAgentConnect. Apache-2.0. https://xagentconnect.com/developers/button
    <script src="/connect-agent.js" defer></script>
    <connect-agent action="/agent/connect"><input type="hidden" name="csrf" value="..."></connect-agent>
    Contacts nobody, stores nothing. The panel asks for the person's agent address, or for the provider where they
    want to get one, and posts it to your own server (specification, sections 6.1, 6.6 and Appendix A). */
(function () {
  "use strict";
  if (!window.customElements || customElements.get("connect-agent")) return;
  var CSS = ".ca{--bg:#111111;--ink:#ffffff;--line:#111111;--over:#333333}.ca.black{--bg:#111111;--ink:#ffffff;--line:#111111;--over:#333333}.ca.white{--bg:#ffffff;--ink:#111111;--line:#767676;--over:#ececec}.ca.outline{--bg:transparent;--ink:#111111;--line:#111111;--over:rgba(17,17,17,.08)}.ca.amber{--bg:#ffb000;--ink:#171d1a;--line:#ffb000;--over:#ffc445}.ca.green{--bg:#17593f;--ink:#ffffff;--line:#17593f;--over:#1f7050}.ca{--ring:#111;--halo:#fff;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;margin:0;min-height:44px;max-width:100%;padding:0 1.25em;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:600 16px/1.2 \"DM Sans\",system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;letter-spacing:-.01em;text-align:center;text-decoration:none;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background-color .15s}.ca:hover{background:var(--over)}.ca:active{transform:translateY(1px)}.ca:focus-visible{outline:3px solid var(--ring);outline-offset:2px;box-shadow:0 0 0 2px var(--halo)}.ca .t{overflow:hidden;text-overflow:ellipsis;padding:.1em 0}.ca.small{min-height:40px;font-size:14px}.ca.large{min-height:52px;font-size:18px}.ca.pill{border-radius:999px}.ca.square{border-radius:0}.ca[disabled]{cursor:default;opacity:.55}.ca[aria-busy=true]{cursor:progress;opacity:.75}@media (prefers-reduced-motion:reduce){.ca{transition:none}.ca:active{transform:none}}@media (forced-colors:active){.ca{border-color:ButtonText}}:host([theme=dark]) .ca{--ring:#fff;--halo:#111}:host([theme=dark]) .ca:not(.black):not(.white):not(.outline):not(.amber):not(.green){--bg:#ffffff;--ink:#111111;--line:#767676;--over:#ececec}:host([theme=dark]) .ca.black{--bg:#111111;--ink:#ffffff;--line:#8a8a8a;--over:#333333}:host([theme=dark]) .ca.outline{--bg:transparent;--ink:#ffffff;--line:#ffffff;--over:rgba(255,255,255,.14)}@media (prefers-color-scheme:dark){:host([theme=auto]) .ca{--ring:#fff;--halo:#111}:host([theme=auto]) .ca:not(.black):not(.white):not(.outline):not(.amber):not(.green){--bg:#ffffff;--ink:#111111;--line:#767676;--over:#ececec}:host([theme=auto]) .ca.black{--bg:#111111;--ink:#ffffff;--line:#8a8a8a;--over:#333333}:host([theme=auto]) .ca.outline{--bg:transparent;--ink:#ffffff;--line:#ffffff;--over:rgba(255,255,255,.14)}}:host{display:inline-block;max-width:100%;vertical-align:middle}:host([hidden]){display:none}dialog{--p-bg:#fffdf6;--p-ink:#1a1204;--p-soft:#5c4a26;--p-line:#a98a4a;--p-accent:#8a5300;box-sizing:border-box;width:min(27rem,calc(100vw - 1.5rem));max-height:calc(100dvh - 1.5rem);overflow:auto;margin:auto;padding:1.5rem;border:1px solid var(--p-line);border-radius:18px;background:var(--p-bg);color:var(--p-ink);font:400 16px/1.5 \"DM Sans\",system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;text-align:left;white-space:normal}dialog::backdrop{background:rgba(23,29,26,.6)}.top{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}h2{font-size:1.45rem;line-height:1.2;letter-spacing:-.02em;margin:0 0 .35rem}p{margin:0 0 1rem;color:var(--p-soft)}label{display:block;font-weight:600;margin:0 0 .35rem}input{box-sizing:border-box;width:100%;min-height:48px;padding:0 .85rem;border:1.5px solid var(--p-line);border-radius:10px;background:transparent;color:inherit;font:inherit}.go,.pick{box-sizing:border-box;width:100%;min-height:48px;margin:.75rem 0 0;padding:.4rem 1rem;border-radius:10px;font:inherit;font-weight:600;cursor:pointer}.go{border:1.5px solid var(--p-ink);background:var(--p-ink);color:var(--p-bg)}.pick{border:1.5px solid var(--p-line);background:transparent;color:inherit;text-align:left}.pick:hover{border-color:var(--p-ink)}.pick small{display:block;font-weight:400;color:var(--p-soft)}.x{flex:none;width:44px;height:44px;margin:-.6rem -.6rem 0 0;border:0;border-radius:10px;background:none;color:inherit;font:1.6rem/1 system-ui,sans-serif;cursor:pointer}:focus-visible{outline:3px solid var(--p-accent);outline-offset:2px}.none{margin-top:1.5rem;padding-top:1.25rem;border-top:1px solid var(--p-line)}.offer{margin-top:1.25rem;padding:1rem;border:2px solid var(--p-accent);border-radius:14px;background:color-mix(in srgb,var(--p-accent) 9%,var(--p-bg))}.offer .pick{border-color:var(--p-accent);background:var(--p-accent);color:var(--p-bg);font-weight:700;text-align:center}.offer .pick:hover{border-color:var(--p-ink)}.offer .pick small{color:inherit}.none h3{font-size:1.05rem;margin:0 0 .25rem}.none p{margin-bottom:.75rem}.err{margin:.5rem 0 0;color:inherit;font-weight:600}.err:empty{display:none}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}:host([theme=dark]) dialog{--p-bg:#222a26;--p-ink:#fff8e8;--p-soft:#cbbd9c;--p-line:#6b7d72;--p-accent:#ffb000}@media (prefers-color-scheme:dark){:host([theme=auto]) dialog{--p-bg:#222a26;--p-ink:#fff8e8;--p-soft:#cbbd9c;--p-line:#6b7d72;--p-accent:#ffb000}}", COLORS = ["black", "white", "outline", "amber", "green"], LABEL = "Connect Agent";
  var HANDLE = /^(?:[a-z0-9._-]{1,64}@)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?=[a-z0-9-]*[a-z])[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  var sheet = null;

  function el(tag, props, children) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") e.textContent = props[k];
      else e.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  /** Section 3.2 steps 1 to 5; the URL parser turns international names into A-labels. Null if not a handle. */
  function normalize(value) {
    var v = String(value).trim().replace(/^@/, "").toLowerCase(), at = v.lastIndexOf("@");
    var host = v.slice(at + 1);
    if (!host || /[\s/:?#%\\@[\]]/.test(host)) return null;
    try { v = v.slice(0, at + 1) + new URL("https://" + host).hostname; } catch (e) { return null; }
    return HANDLE.test(v) ? v : null;
  }

  class ConnectAgent extends HTMLElement {
    static get observedAttributes() { return ["color", "size", "shape", "state", "handle", "disabled"]; }
    connectedCallback() {
      if (!this.shadowRoot) {
        var root = this.attachShadow({ mode: "open" });
        if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); }
        root.adoptedStyleSheets = [sheet]; // not subject to the page's style-src
        this._t = el("span", { "class": "t" });
        this._b = el("button", { type: "button", translate: "no", part: "button" });
        this._b.appendChild(this._t);
        this._b.addEventListener("click", this._press.bind(this));
        root.appendChild(this._b);
        this._live = el("span", { role: "status", "class": "sr" });
        root.appendChild(this._live);
      }
      this._draw();
    }
    attributeChangedCallback() { if (this._b) this._draw(); }
    focus(o) { if (this._b) this._b.focus(o); }

    _draw() {
      var state = this.getAttribute("state"), handle = this.getAttribute("handle"), b = this._b;
      var on = state === "connected", busy = state === "connecting";
      var size = this.getAttribute("size"), shape = this.getAttribute("shape"), color = this.getAttribute("color"), text = on ? (handle ? "@" + handle.replace(/^@/, "") : "Connected") : LABEL;
      b.className = "ca" + (size === "small" || size === "large" ? " " + size : "") + (shape === "pill" || shape === "square" ? " " + shape : "") + (COLORS.indexOf(color) >= 0 ? " " + color : "");
      this._t.textContent = text;
      if (on && handle) b.setAttribute("aria-label", text + ", agent connected"); else b.removeAttribute("aria-label");
      if (busy) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy");
      b.disabled = this.hasAttribute("disabled");
      if (this._was !== undefined && this._was !== state) this._live.textContent = on ? "Agent connected." : busy ? "Connecting." : "";
      this._was = state;
    }
    /** true if the page has not handled it itself with preventDefault() */
    _tell(name, detail) {
      return this.dispatchEvent(new CustomEvent("connect-agent:" + name, { bubbles: true, cancelable: true, detail: detail || {} }));
    }
    _press() {
      var state = this.getAttribute("state");
      if (state === "connecting") return;
      if (state === "connected") return void this._tell("manage", { handle: this.getAttribute("handle") });
      if (this._tell("press")) this.open();
    }
    close() { if (this._d) this._d.close(); }

    open() {
      if (this._d) this._d.remove();
      var self = this;
      var err = el("p", { "class": "err", role: "alert", id: "e" });
      var input = el("input", { id: "h", name: "handle", type: "text", inputmode: "email", autocapitalize: "none", autocomplete: "off", spellcheck: "false", maxlength: "320", placeholder: "@name.provider.example", "aria-describedby": "e" });
      var x = el("button", { type: "button", "class": "x", "aria-label": "Close", text: "\u00d7" });
      x.addEventListener("click", function () { self.close(); });
      var form = el("form", { novalidate: "" }, [el("label", { "for": "h", text: "Your agent’s address" }), input, err, el("button", { "class": "go", text: "Continue" })]);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var handle = normalize(input.value);
        err.textContent = handle ? "" : "Write the whole address, like @name.provider.example.";
        if (!handle) { input.setAttribute("aria-invalid", "true"); return input.focus(); }
        self._send({ handle: handle });
      });
      var list = this.providers, none = el("div", { "class": list.length ? "none offer" : "none" }, [el("h3", { text: list.length ? "New here? Get your agent" : "No agent yet?" })]);
      none.appendChild(el("p", { text: list.length
        ? "Create it at a provider you choose and come back here connected. Any other provider works too."
        : "Get one at any provider that speaks xAgentConnect, then come back with its address." }));
      list.forEach(function (p) {
        var b = el("button", { type: "button", "class": "pick", text: "Create my agent with " + p.name });
        b.appendChild(el("small", { text: p.host }));
        b.addEventListener("click", function () { self._send({ provider: p.issuer }); });
        none.appendChild(b);
      });
      var d = this._d = el("dialog", { "aria-labelledby": "t" }, [
        el("div", { "class": "top" }, [el("h2", { id: "t", text: "Connect your agent" }), x]),
        el("p", { text: "To " + (location.host || "this site") + ". Your provider asks you to approve it, on its own page." }), form, none]);
      d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
      this.shadowRoot.appendChild(d);
      d.showModal();
      input.focus();
    }
    /** <data value="https://issuer.example">Name</data> children, in the page's order */
    get providers() {
      return Array.prototype.map.call(this.querySelectorAll("data[value]"), function (d) {
        var host = ""; // an address that is not one is left out: it must not take the panel with it
        try { var u = new URL(d.value); if (u.protocol === "https:" && !u.username && !u.password) host = u.host; } catch (e) { /* left out */ }
        return { issuer: d.value, name: d.textContent.trim(), host: host };
      }).filter(function (p) { return p.host && p.name; });
    }
    /** A real form post to the site's own server, with the hidden fields given (such as a CSRF token). */
    _send(what) {
      if (!this._tell("submit", what)) return this.close();
      var action = this.getAttribute("action");
      if (!action) return console.warn("connect-agent: no action, and connect-agent:submit was not handled.");
      var url = new URL(action, location.href);
      if (url.origin !== location.origin) return console.warn("connect-agent: action must be on this site.");
      var form = el("form", { method: "post", action: url.href, hidden: "" });
      this.querySelectorAll("input[type=hidden][name]").forEach(function (i) { form.appendChild(el("input", { type: "hidden", name: i.name, value: i.value })); });
      Object.keys(what).forEach(function (k) { form.appendChild(el("input", { type: "hidden", name: k, value: what[k] })); });
      this.close();
      this.setAttribute("state", "connecting");
      document.body.appendChild(form);
      HTMLFormElement.prototype.submit.call(form); // a hidden field may be called "submit"
    }
  }
  customElements.define("connect-agent", ConnectAgent);
  // back from the provider with the Back button: the page may be restored as it was left
  addEventListener("pageshow", function (e) {
    if (e.persisted) document.querySelectorAll('connect-agent[state="connecting"]').forEach(function (b) { b.removeAttribute("state"); });
  });
})();
