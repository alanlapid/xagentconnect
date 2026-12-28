/*! Connect Agent, the standard button of xAgentConnect. Apache-2.0. https://xagentconnect.com/developers/button
    <script src="/connect-agent.js" defer></script>
    <connect-agent action="/agent/connect"><input type="hidden" name="csrf" value="..."></connect-agent>
    Contacts nobody, stores nothing. The panel asks for the person's agent address, or for the provider where they
    want to get one, and posts it to your own server (specification, sections 6.1, 6.6 and Appendix A). */
(function () {
  "use strict";
  if (!window.customElements || customElements.get("connect-agent")) return;
  var CSS = "__CSS__", COLORS = "__COLORS__", LABEL = "Connect Agent";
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
