// The Link twoyoo button: twoyoo's connect.js draws it, with those two words.
// Put <span id="connect-agent"></span> where the button goes, then <script src="/connect-button.js"></script>.
// It also fills a span that appears later, as in Next.js or React client-side navigation.
(function () {
  "use strict";
  if (window.__connectAgent) return;
  window.__connectAgent = true;
  var mounted = new WeakSet();
  var script;
  function say(text) {
    var slot = document.getElementById("connect-agent");
    if (slot) slot.textContent = text;
  }
  document.addEventListener("twoyoo:connected", function (e) {
    fetch("/api/connect/exchange", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: e.detail.code, state: e.detail.state }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { say(j.connected ? "Connected as " + j.handle : "Not connected. Reload and try again."); })
      .catch(function () { say("Not connected. Reload and try again."); });
  });
  function mount() {
    var slot = document.getElementById("connect-agent");
    if (!slot || mounted.has(slot)) return;
    mounted.add(slot);
    fetch("/api/connect/session").then(function (r) { return r.json(); }).then(function (j) {
      if (!j.button) return console.warn("Link twoyoo: check TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET on your server.");
      var el = document.createElement("span");
      var data = { "twoyoo-connect": "", "client-id": j.button.clientId, "redirect-uri": j.button.redirectUri, scopes: j.button.scopes,
        "code-challenge": j.button.codeChallenge, state: j.button.state, nonce: j.button.nonce };
      Object.keys(data).forEach(function (k) { el.setAttribute("data-" + k, data[k]); });
      slot.textContent = "";
      slot.appendChild(el);
      if (script) return window.twoyoo && window.twoyoo.renderButtons && window.twoyoo.renderButtons();
      script = document.createElement("script");
      script.src = "https://twoyoo.com/connect.js";
      document.body.appendChild(script);
    });
  }
  new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
  mount();
})();
