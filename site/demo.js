/* On every page: the live twoyoo section of the demo, where this site has an app registered there, and
   the copy buttons. The standard Connect Agent button is button/connect-agent.js and its demo try.js.
   Nothing third-party is loaded: pressing Link twoyoo in that section sends the whole page to twoyoo, which
   sends it back. No cookie exists before that press.
   The elements of the demo and of Build with your AI are optional: each page has only some. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var state = null, timer = null, polls = 0;

  function show(el, on) { if (el) el.hidden = !on; }
  function say(id, text) { if ($(id)) $(id).textContent = text || ""; }
  function done(id, on) { if ($(id)) $(id).classList.toggle("done", on); }
  function listen(id, type, fn) { if ($(id)) $(id).addEventListener(type, fn); }
  var onDemo = !!$("step-1"), onBuild = !!$("connected");

  function call(path, body) {
    var init = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "failed");
        return j;
      });
    });
  }

  var button = $("link-twoyoo");
  function render(s) {
    state = s;
    // only where this site has an app registered at twoyoo (see demo-app/src/config.mjs)
    show($("live"), s.configured);
    if (!s.configured) return;
    var renew = s.act && s.connected && !s.canAct; // step 3 needs a new permission
    show(button, !s.connected || renew);
    say("who", s.connected ? "Connected as " + (s.handle || "your agent") + "." : "");
    show($("disconnect"), s.connected);
    done("step-1", s.connected);
    done("step-2", s.sent > 0);
    done("step-3", s.badge);
    show($("connected"), s.connected);
    show($("build-next"), s.connected);
    show($("send"), s.connected);
    say("send", s.sent ? "Send it again" : "Send my agent its first message");
    show($("inbox"), s.sent > 0);
    show($("act-soon"), !s.act);
    show($("act-live"), s.act && !s.badge);
    show($("act-renew"), renew);
    show($("act-form"), s.act && s.canAct && !s.badge);
    show($("badge"), s.badge);
    if (s.badge) say("badge-owner", s.handle || "");
    watch(!!$("badge") && s.act && s.canAct && !s.badge);
  }

  function connect(e) {
    e.preventDefault();
    say("note-1", "Opening twoyoo...");
    call("/api/demo/start", { from: onDemo ? "demo" : "site" }).then(function (r) {
      location.assign(r.url);
    }, function (err) {
      say("note-1", err.message === "wrong_origin" ? "twoyoo is not switched on at this address." : "That did not go through. Please press Link twoyoo again.");
    });
  }

  /* notice an approved claim without a reload */
  function watch(on) {
    if (!on) { clearInterval(timer); timer = null; return; }
    if (timer) return;
    polls = 0;
    timer = setInterval(function () {
      if (document.visibilityState !== "visible") return;
      if (++polls > 100) return watch(false);
      call("/api/demo/session").then(function (s) { if (s.badge) render(s); }, function () {});
    }, 4000);
  }

  function refresh() {
    return call("/api/demo/session").then(render, function () { /* the section stays hidden */ });
  }

  var SEND_ERRORS = {
    rate_limited: "Already sent. Wait a moment before sending again.",
    not_accepted: "Your agent did not accept it. Check in twoyoo Settings that this site is connected and not muted.",
    session_expired: "Your session expired. Reload the page and connect again.",
    not_connected: "Your session expired. Reload the page and connect again."
  };
  function send() {
    var b = $("send");
    if (b) b.disabled = true;
    say("note-2", "Sending...");
    return call("/api/demo/send", {}).then(function (s) {
      say("note-2", "Sent. It is waiting for you in twoyoo.");
      render(s);
    }, function (e) {
      say("note-2", SEND_ERRORS[e.message] || "It did not go through. Please try again.");
    }).then(function () { if (b) b.disabled = false; });
  }

  if (button) button.addEventListener("click", connect);
  listen("send", "click", send);
  listen("disconnect", "click", function () {
    call("/api/demo/disconnect", {}).then(function (s) { say("note-1", ""); say("note-2", ""); render(s); }, refresh);
  });
  listen("act-form", "submit", function (e) {
    e.preventDefault();
    call("/api/demo/badge", { confirmation: $("confirmation").value }).then(function (s) { say("note-3", ""); render(s); }, function () {
      say("note-3", "That confirmation does not match this connection.");
    });
  });
  // Without clipboard access the text is left selected, ready to copy by hand.
  function copy(source) {
    return (navigator.clipboard ? navigator.clipboard.writeText(source.textContent) : Promise.reject()).catch(function () {
      var range = document.createRange(), selection = getSelection();
      range.selectNodeContents(source);
      selection.removeAllRanges();
      selection.addRange(range);
      if (!document.execCommand("copy")) throw new Error("not copied");
    });
  }
  // The prompts for the visitor's AI point to the address this page is open at, such as a preview.
  var canonical = document.querySelector('link[rel="canonical"]');
  if (canonical && /^http/.test(location.protocol)) Array.prototype.forEach.call(document.querySelectorAll("[data-own-address]"), function (el) {
    el.textContent = el.textContent.split(new URL(canonical.href).origin + "/").join(location.origin + "/");
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-copy]"), function (b) {
    b.hidden = false;
    b.addEventListener("click", function () {
      var source = $(b.getAttribute("data-copy")), label = b.getAttribute("data-label") || b.textContent;
      b.setAttribute("data-label", label);
      copy(source).then(function () { return b.getAttribute("data-done") || "Copied"; }, function () { return "Selected. Now copy it"; })
        .then(function (text) {
          b.textContent = text;
          say("copy-status", text);
          clearTimeout(b.timer);
          b.timer = setTimeout(function () { b.textContent = label; say("copy-status", ""); }, b.hasAttribute("data-done") ? 5000 : 2000);
        });
    });
  });
  // a row that scrolls sideways on a phone is a stop for the keyboard only while it scrolls
  var rails = document.querySelectorAll(".rail");
  function stops() { Array.prototype.forEach.call(rails, function (r) { if (r.scrollWidth > r.clientWidth + 1) r.tabIndex = 0; else r.removeAttribute("tabindex"); }); }
  if (rails.length) { stops(); addEventListener("resize", stops); }
  // back from twoyoo
  var mark = location.hash;
  if (mark === "#connected" || mark === "#connect-failed") history.replaceState(null, "", location.pathname);
  refresh().then(function () {
    if (mark === "#connect-failed") say("note-1", "Not connected. Try again from the demo page.");
    if (mark !== "#connected" || !state || !state.connected) return;
    if (state.sent) say("note-2", "Sent. It is waiting for you in twoyoo.");
    if (onBuild) { $("connected").scrollIntoView(); $("connected").focus(); }
  });
})();

/* The developer pages: search, copy a page as Markdown, open the answer a link points to. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var box = $("kc-search"), input = $("kc-q"), list = $("kc-results"), copyPage = $("kc-copy");
  if (!box) return;

  function reveal() {
    var el = location.hash.length > 1 && $(decodeURIComponent(location.hash.slice(1)));
    if (el && el.tagName === "DETAILS") el.open = true;
  }
  addEventListener("hashchange", reveal);
  reveal();

  if (copyPage) copyPage.hidden = false; // the "not found" page has only the search
  if (copyPage) copyPage.addEventListener("click", function () {
    var label = "Copy as Markdown", url = copyPage.getAttribute("data-md");
    var text = fetch(url).then(function (r) { if (!r.ok) throw new Error("failed"); return r.text(); });
    // Safari only accepts a copy that starts inside the click
    var copied = window.ClipboardItem && navigator.clipboard && navigator.clipboard.write
      ? navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then(function (t) { return new Blob([t], { type: "text/plain" }); }) })])
      : text.then(function (t) { return navigator.clipboard.writeText(t); });
    copied.then(function () { copyPage.textContent = "Copied"; }, function () { copyPage.textContent = "Not copied. Use Download"; })
      .then(function () { setTimeout(function () { copyPage.textContent = label; }, 2500); });
  });

  var index = null, loading = null;
  function load() {
    return loading || (loading = fetch("/developers/search.json").then(function (r) { return r.json(); })
      .then(function (entries) { index = entries; }, function () { loading = null; }));
  }
  function find(query) {
    var words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return index.map(function (e) {
      var head = e.h.toLowerCase(), page = e.p.toLowerCase(), text = e.x.toLowerCase(), score = 0;
      for (var i = 0; i < words.length; i++) {
        var w = words[i], s = (head.indexOf(w) === 0 ? 12 : head.indexOf(w) >= 0 ? 8 : 0) + (page.indexOf(w) >= 0 ? 4 : 0) + (text.indexOf(w) >= 0 ? 2 : 0);
        if (!s) return null;
        score += s;
      }
      return { e: e, score: score, at: text.indexOf(words[0]) };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, 12);
  }
  // about 90 characters around the match, in whole words
  function excerpt(text, at) {
    var from = at > 20 ? text.lastIndexOf(" ", at - 20) + 1 : 0, to = text.length;
    if (to - from > 90) to = text.lastIndexOf(" ", from + 90);
    if (to <= from) to = from + 90; // one very long word
    return (from ? "\u2026" : "") + text.slice(from, to) + (to < text.length ? "\u2026" : "");
  }
  function close() { list.hidden = true; }
  function search() {
    var query = input.value.trim();
    if (query.length < 2) { $("kc-count").textContent = ""; return close(); }
    load().then(function () {
      if (!index || input.value.trim() !== query) return;
      var found = find(query);
      list.textContent = "";
      found.forEach(function (f) {
        var li = document.createElement("li"), a = document.createElement("a"), b = document.createElement("b"), span = document.createElement("span");
        a.href = f.e.u;
        b.textContent = f.e.h;
        span.textContent = f.e.p + (f.e.x ? ": " + excerpt(f.e.x, f.at) : "");
        a.append(b, span);
        a.addEventListener("click", close);
        li.append(a);
        list.append(li);
      });
      if (!found.length) {
        var none = document.createElement("li");
        none.className = "none";
        none.textContent = "Nothing found. Try one word.";
        list.append(none);
      }
      $("kc-count").textContent = found.length ? found.length + " results" : "Nothing found";
      list.hidden = false;
    });
  }
  box.hidden = false;
  input.addEventListener("focus", load);
  input.addEventListener("input", search);
  box.addEventListener("keydown", function (e) {
    var links = Array.prototype.slice.call(list.querySelectorAll("a")), at = links.indexOf(document.activeElement);
    if (e.key === "Escape") { close(); input.focus(); }
    if (list.hidden || !links.length) return;
    if (e.key === "Enter" && at < 0) links[0].click();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    (links[at + (e.key === "ArrowDown" ? 1 : -1)] || input).focus();
  });
  document.addEventListener("click", function (e) { if (!box.contains(e.target)) close(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    e.preventDefault();
    input.focus();
  });
})();
