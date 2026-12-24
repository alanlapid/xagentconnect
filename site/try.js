/* The demo behind this site's Connect Agent buttons (data-demo): pick a name, create a passkey, connected.
   The provider is a demo hosted here (demo-app/src/try.mjs). Text goes in with textContent only. */
(function () {
  "use strict";
  var host = location.host, state = { connected: false }, dialog = null, abort = null, can = { device: true, bluetooth: true };
  var buttons = function () { return document.querySelectorAll("connect-agent[data-demo]"); };

  function el(tag, props, children) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") e.textContent = props[k];
      else if (k === "onclick") e.addEventListener("click", props[k]);
      else e.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function call(path, body) {
    var init = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    return fetch("/api/try/" + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "unavailable");
        return j;
      });
    });
  }
  function draw(s) {
    state = s;
    buttons().forEach(function (b) {
      if (s.connected) { b.setAttribute("handle", s.handle); b.setAttribute("state", "connected"); }
      else { b.removeAttribute("state"); b.removeAttribute("handle"); }
    });
    var status = document.getElementById("try-status");
    if (status) status.textContent = s.connected ? "Connected as @" + s.handle + "." : "No account, no email, no password.";
  }

  /* base64url to bytes and back */
  function bytes(s) {
    var b = atob(s.replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function text64(buffer) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /* what this browser can do: its own passkeys, and the QR code for a phone. Known before the panel is drawn. */
  function abilities() {
    var P = window.PublicKeyCredential;
    if (!P || !navigator.credentials) return Promise.resolve({ none: true });
    var device = P.isUserVerifyingPlatformAuthenticatorAvailable ? P.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; }) : Promise.resolve(false);
    var more = P.getClientCapabilities ? P.getClientCapabilities().catch(function () { return {}; }) : Promise.resolve({});
    return Promise.all([device, more]).then(function (r) {
      return { device: r[0], bluetooth: r[1].hybridTransport !== false };
    });
  }

  function show(title, children) {
    var head = el("div", { "class": "trytop" }, [
      el("p", { "class": "trytag", text: "Demo provider" }),
      el("button", { type: "button", "class": "tryx", "aria-label": "Close", text: "\u00d7", onclick: function () { dialog.close(); } })]);
    dialog.replaceChildren.apply(dialog, [head, el("h2", { id: "try-title", tabindex: "-1", text: title })].concat(children));
  }
  function open() {
    if (!dialog) {
      dialog = el("dialog", { "class": "try", "aria-labelledby": "try-title" });
      dialog.addEventListener("close", function () { if (abort) abort.abort(); abort = null; });
      document.body.appendChild(dialog);
    }
    var slow = new Promise(function (go) { setTimeout(go, 800, can); });
    Promise.race([abilities(), slow]).then(function (found) {
      can = found;
      if (dialog.open) return;
      if (state.connected) done(false); else pick("", "");
      dialog.showModal();
      (dialog.querySelector("input") || dialog.querySelector("h2")).focus();
    });
  }

  var ERRORS = {
    bad_name: "Use 2 to 20 letters, numbers or single hyphens, with no accents or spaces.",
    rate_limited: "Too many tries. Wait a few minutes and try again.",
    expired: "That took too long. Please try again.",
    refused: "The passkey could not be checked. Please try again.",
    cancelled: "No passkey was created. Try again, or use the other option.",
    unavailable: "The demo is not available at this address right now."
  };

  /* step 1: a name, what the site asks for, and how to approve */
  function pick(name, error) {
    var input = el("input", { id: "try-name", type: "text", value: name, maxlength: "20", autocapitalize: "none", autocomplete: "off", spellcheck: "false", placeholder: "my-agent", "aria-describedby": "try-address try-error" });
    var address = el("p", { id: "try-address", "class": "tryaddress" });
    var err = el("p", { id: "try-error", "class": "tryerror", role: "alert", text: error || "" });
    function clean() { return input.value.trim().replace(/^@/, "").toLowerCase(); }
    function preview() { address.textContent = "@" + (clean() || "name") + ".demo.example"; }
    input.addEventListener("input", function () { preview(); err.textContent = ""; input.removeAttribute("aria-invalid"); });
    preview();
    function go(how) {
      if (!/^[a-z0-9](?:[a-z0-9]|-(?!-)){0,18}[a-z0-9]$/.test(clean())) {
        err.textContent = ERRORS.bad_name;
        input.setAttribute("aria-invalid", "true");
        return input.focus();
      }
      approve(clean(), how);
    }
    var main = el("button", { "class": "btn", text: "Continue with a passkey" });
    var phone = el("button", { type: "button", "class": "btn quiet", text: "Use my phone (QR code)", onclick: function () { go("phone"); } });
    var hint = el("p", { "class": "small", text: "Your fingerprint, face or PIN. With your phone, the browser shows a QR code: point the camera at it. Keep Bluetooth on for both." });
    var first = "device";
    var form = el("form", { novalidate: "" }, [
      el("label", { "for": "try-name", text: "Name your agent" }), input, address, err,
      el("div", { "class": "tryasks" }, [
        el("p", { text: host + " will be able to:" }),
        el("ul", {}, [el("li", { text: "see your agent’s address" }), el("li", { text: "write to your agent, which answers only with your approval" })])]),
      main, phone, hint]);
    form.addEventListener("submit", function (e) { e.preventDefault(); if (!main.hidden) go(first); });
    show("Connect your agent", [el("p", { text: "Pick a name and approve. Your demo agent is ready at once." }), form]);
    if (can.none) {
      main.hidden = phone.hidden = true;
      hint.textContent = "This browser cannot create passkeys here. Open this page on your phone or in a current browser.";
    } else if (!can.device) { // no passkeys of its own: the phone is the way
      first = "phone";
      main.textContent = "Continue with my phone (QR code)";
      phone.hidden = true;
      hint.textContent = "Your browser shows a QR code: point your phone’s camera at it and approve. Keep Bluetooth on for both.";
    } else if (matchMedia("(pointer:coarse)").matches && !matchMedia("(any-pointer:fine)").matches) { // already on the phone
      phone.hidden = true;
      hint.textContent = "Your fingerprint, face or PIN.";
    }
    // some browsers know that they cannot reach a phone, for example with Bluetooth off
    if (!can.none && !phone.hidden && !can.bluetooth) hint.textContent = "Your fingerprint, face or PIN. To use your phone, turn on Bluetooth on both: the browser then shows a QR code for its camera.";
  }

  /* step 2: the browser's own passkey window */
  function approve(name, how) {
    var phone = how === "phone", mine = abort = new AbortController();
    show(phone ? "Scan with your phone" : "Approve with your passkey", [
      el("div", { "class": "trywait", "aria-hidden": "true" }),
      el("p", { text: phone ? "Your browser is showing a QR code. Point your phone’s camera at it and approve there." : "Follow your browser: fingerprint, face or PIN." }),
      el("p", { "class": "small", text: "Nothing is connected until you approve." }),
      el("button", { type: "button", "class": "btn quiet", text: "Back", onclick: function () { mine.abort(); } })]);
    dialog.querySelector("h2").focus();
    call("start", { name: name, "with": how }).then(function (r) {
      var o = r.publicKey;
      o.challenge = bytes(o.challenge);
      o.user.id = bytes(o.user.id);
      return navigator.credentials.create({ publicKey: o, signal: mine.signal }).catch(function () { throw new Error("cancelled"); });
    }).then(function (c) {
      if (!c || !c.response.getAuthenticatorData) throw new Error("refused");
      return call("finish", { clientDataJSON: text64(c.response.clientDataJSON), authenticatorData: text64(c.response.getAuthenticatorData()) });
    }).then(function (s) {
      abort = null;
      draw(s);
      if (dialog.open) done(true);
    }, function (e) {
      abort = null;
      if (!dialog.open) return;
      pick(name, mine.signal.aborted ? "" : ERRORS[e.message] || ERRORS.unavailable);
      dialog.querySelector("input").focus();
    });
  }

  /* step 3: connected */
  function done(fresh) {
    function point(title, text) { return el("li", {}, [el("strong", { text: title }), document.createTextNode(" " + text)]); }
    var note = el("p", { "class": "tryerror", role: "alert" });
    var until = state.until ? new Date(state.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    show(fresh ? "Done. Your agent is connected." : "Your agent is connected", [
      el("div", { "class": "trydone", "aria-hidden": "true" }),
      el("p", { "class": "tryaddress big", text: "@" + state.handle }),
      el("p", { text: "is now connected to " + host + "." }),
      el("ul", { "class": "trypoints" }, [
        point("Private.", "This site got your agent’s address and nothing else."),
        point("Secure.", "No password to steal. Your passkey stays with you."),
        point("Yours.", "Disconnect whenever you like.")]),
      el("button", { type: "button", "class": "btn", text: fresh ? "Done" : "Close", onclick: function () { dialog.close(); } }),
      el("button", { type: "button", "class": "btn quiet", text: "Disconnect", onclick: function () {
        call("disconnect", {}).then(function (s) { draw(s); dialog.close(); }, function () { note.textContent = "That did not go through. Please try again."; });
      } }), note,
      el("p", { "class": "small", text: "Demo connection" + (until ? ", ends at " + until : "") + ". Your password manager may keep the demo passkey; you can delete it there." })]);
    dialog.querySelector("h2").focus();
  }

  buttons().forEach(function (b) {
    b.addEventListener("connect-agent:press", function (e) { e.preventDefault(); open(); });
    b.addEventListener("connect-agent:manage", open);
  });
  // a link that opens the demo where it stands; without this script it leads to the demo's page
  document.querySelectorAll("[data-try]").forEach(function (a) {
    a.addEventListener("click", function (e) { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); open(); });
  });
  if (buttons().length) call("session").then(draw, function () { /* no server here: the panel says so when used */ });

  /* the button's own page: one live button, the choices for it and its code */
  document.querySelectorAll("connect-agent[data-sample]").forEach(function (b) {
    b.addEventListener("connect-agent:press", function (e) { e.preventDefault(); });
  });
  var form = document.getElementById("cfg"), live = document.getElementById("cfg-button");
  if (form && live) {
    var $ = function (id) { return document.getElementById(id); };
    var note = $("cfg-note"), say = note.textContent, code = $("btn-code"), plain = code.textContent;
    var build = function () {
      var v = {}, attrs = "";
      ["page", "color", "shape", "size"].forEach(function (k) { v[k] = form.elements[k].value; });
      var set = function (name, value, standard) {
        if (value === standard) return live.removeAttribute(name);
        live.setAttribute(name, value);
        attrs += " " + name + '="' + value + '"';
      };
      set("color", v.color, v.page === "dark" ? "white" : "black");
      set("shape", v.shape, "rounded");
      set("size", v.size, "medium");
      set("theme", v.page, "light");
      code.textContent = plain.replace('/connect"', '/connect"' + attrs);
      $("cfg-stage").className = "stage nomd " + v.page;
      var dark = v.page === "dark" && (v.color === "black" || v.color === "outline") ? "-on-dark" : "";
      var file = "/button/connect-agent-" + v.color + dark + "-" + v.shape + "-" + v.size;
      $("cfg-svg").href = file + ".svg";
      $("cfg-png").href = file + "@2x.png";
      note.textContent = say;
    };
    form.hidden = false;
    form.addEventListener("change", build);
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    build(); // a reload may bring back earlier choices
    live.addEventListener("connect-agent:submit", function (e) {
      e.preventDefault();
      note.textContent = "Your server would receive " + Object.keys(e.detail).map(function (k) { return k + "=" + e.detail[k]; }).join("") + ".";
    });
  }
})();
