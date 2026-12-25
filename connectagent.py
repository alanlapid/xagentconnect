"""The Connect Agent button of the specification (Appendix A): its files, its page and the demo that uses it.
Sources: brand/button/. site/try.js (the demo) is written by hand."""
import base64, hashlib, io, json, pathlib, re, shutil, zipfile

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "brand" / "button"
def _read(name):
    return (SRC / name).read_text(encoding="utf-8").strip()

def _min(css):
    return re.sub(r"\s*\n\s*", "", css)

BUTTON, PANEL, PANEL_DARK = (_min(_read(n)) for n in ("button.css", "panel.css", "panel-dark.css"))
TABLE = json.loads(_read("colors.json"))
COLORS = [c for c in TABLE if not c.endswith("-on-dark")]
SHAPES = ["rounded", "pill", "square"]
SCHEME = "@media (prefers-color-scheme:dark)"
# Versions of connect-agent.js, newest first: {"version", "released", "notes"}. While "released" is null the build
# keeps /button/v<version>/ in step with the source, and it is served without the long cache (demo-app/src/routes.mjs). With a date (YYYY-MM-DD) the file is frozen: the build stores it in
# brand/button/releases/ once and stops if the source no longer gives the same bytes. Then add a new version.
RELEASES = json.loads(_read("releases.json"))
VERSION = RELEASES[0]["version"]

def _styles(sel, dark, auto):
    """The button's CSS for a selector; dark and auto turn it into the one for a dark page, or for the visitor's scheme."""
    def paint(c):
        return ";".join(f"--{k}:{TABLE[c][k]}" for k in ("bg", "ink", "line", "over"))
    plain = "".join(f":not(.{c})" for c in COLORS)
    def on_dark(s):
        return f"{s}{{--ring:#fff;--halo:#111}}{s}{plain}{{{paint('white')}}}{s}.black{{{paint('black-on-dark')}}}{s}.outline{{{paint('outline-on-dark')}}}"
    return (f"{sel}{{{paint('black')}}}" + "".join(f"{sel}.{c}{{{paint(c)}}}" for c in COLORS) + BUTTON.replace(".ca", sel)
            + on_dark(dark) + f"{SCHEME}{{{on_dark(auto)}}}")

def script():
    """One file, nothing else to load: the styles travel inside it."""
    css = (_styles(".ca", ":host([theme=dark]) .ca", ":host([theme=auto]) .ca")
           + PANEL + f":host([theme=dark]) dialog{{{PANEL_DARK}}}{SCHEME}{{:host([theme=auto]) dialog{{{PANEL_DARK}}}}}")
    js = (SRC / "connect-agent.src.js").read_text(encoding="utf-8")
    assert js.startswith("/*! Connect Agent,")
    js = js.replace("/*! Connect Agent,", f"/*! Connect Agent v{VERSION},", 1)
    for key, value in (("__CSS__", css), ("__COLORS__", COLORS)):
        js = js.replace(f'"{key}"', json.dumps(value))
    return js

def integrity(js):
    return "sha384-" + base64.b64encode(hashlib.sha384(js.encode("utf-8")).digest()).decode()

def versions():
    """(release, its script) for each version, newest first."""
    out = []
    for r in RELEASES:
        frozen = SRC / "releases" / f"connect-agent-{r['version']}.js"
        current = script() if r is RELEASES[0] else None
        if not r["released"]:
            if current is None:
                raise SystemExit(f"brand/button/releases.json: {r['version']} is not the newest version and has no release date")
            out.append((r, current))
            continue
        if not frozen.exists() and current is not None:
            frozen.parent.mkdir(exist_ok=True)
            frozen.write_text(current, encoding="utf-8")
        js = frozen.read_text(encoding="utf-8")
        if current not in (None, js):
            raise SystemExit(f"connect-agent.js changed after v{r['version']} was released: add a new version to brand/button/releases.json")
        out.append((r, js))
    return out

def version_section(snippet, table):
    """For a developer page: the version, its fixed address and hash, and what changed."""
    (newest, js), hash_ = versions()[0], integrity(versions()[0][1])
    address = lambda v: f"/button/v{v}/connect-agent.js"
    return ('<h2 id="button-versions">The button, by version</h2>'
        f'<p>Each version of <code>connect-agent.js</code> has its own address, and its number in the first line of the file. Once released, that file never changes. The current one is <a href="{address(VERSION)}" download>v{VERSION}</a>. '
        'Serve it from your own site, and let the browser check it: with <code>integrity</code>, a file that differs in one byte does not run.</p>'
        + snippet("btn-sri", f"Your page, v{VERSION}", f'<script src="/connect-agent.js" integrity="{hash_}" crossorigin="anonymous" defer></script>')
        + table(["Version", "Date", "What changed"], [[f'<a href="{address(r["version"])}" download>v{r["version"]}</a>', r["released"] or "Open for review", " ".join(r["notes"])] for r, _ in versions()], "Versions of the button")
        + "<p>When you update the file, update its hash too. It is the same file as in the downloads.</p>")

def stylesheet():
    """The same button as a plain link, for pages without scripts and until the script has loaded."""
    return ("/* Connect Agent, the standard button of xAgentConnect. Generated from brand/button. Apache-2.0. */\n"
            + _styles(".connect-agent", ".connect-agent.dark", ".connect-agent.auto") + "\n")

def link(href, classes=""):
    return f'<a class="connect-agent{" " + classes if classes else ""}" href="{href}" translate="no"><span class="t">Connect Agent</span></a>'

def header_button(base=""):
    return f'<connect-agent id="connect" data-demo size="small" theme="auto">{link(base + "demo.html", "small auto")}</connect-agent>'

def write_files(out):
    d = out / "button"
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    (d / "connect-agent.js").write_text(script(), encoding="utf-8")
    (d / "connect-agent.css").write_text(stylesheet(), encoding="utf-8")
    for f in sorted((SRC / "files").iterdir()):
        shutil.copyfile(f, d / f.name)
    (out / "connect-button.css").unlink(missing_ok=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(d.iterdir()) + [ROOT / "LICENSE-APACHE-2.0"]:
            info = zipfile.ZipInfo(f"connect-agent-button/{f.name}", (2026, 1, 1, 0, 0, 0))
            info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(info, f.read_bytes())
    (d / "connect-agent-button.zip").write_bytes(buf.getvalue())
    for r, js in versions():
        (d / f"v{r['version']}").mkdir()
        (d / f"v{r['version']}" / "connect-agent.js").write_text(js, encoding="utf-8")

# The other demos, on their own site: address, name and line as that site shows them, and a small drawing of each.
DEMOS_AT = "https://demo.xagentconnect.com"
DEMOS = [
    ("shop", "Glazeworks", "Ceramics shop. Buy two mugs, return one.",
     '<rect width="160" height="100" fill="#c8dc86"/>'
     '<path d="M41 36h36v32a12 12 0 0 1-12 12H53a12 12 0 0 1-12-12z" fill="#2f6f8f"/><path d="M41 45c-13-2-14 22 1 23" fill="none" stroke="#2f6f8f" stroke-width="6"/>'
     '<path d="M83 36h36v32a12 12 0 0 1-12 12H95a12 12 0 0 1-12-12z" fill="#e4532f"/><path d="M118 45c13-2 14 22-1 23" fill="none" stroke="#e4532f" stroke-width="6"/>'),
    ("restaurant", "Casa Maré", "Restaurant. Book a table.",
     '<rect width="160" height="100" fill="#1c3f8c"/><circle cx="80" cy="50" r="37" fill="#fbfcfd"/><circle cx="80" cy="50" r="28" fill="none" stroke="#7d9bd1" stroke-width="2"/>'
     '<path d="M55 50c10-13 30-14 40-3l12-8-3 11 3 11-12-8c-10 11-30 10-40-3z" fill="#3f566e"/><circle cx="64" cy="48" r="2" fill="#fbfcfd"/>'),
    ("transport", "Northline", "Trains. Book a trip, survive a delay.",
     '<rect width="160" height="100" fill="#1b1e22"/>'
     '<g fill="#f4f4f0" opacity=".3"><rect x="22" y="26" width="30" height="10" rx="2"/><rect x="58" y="26" width="80" height="10" rx="2"/><rect x="22" y="66" width="30" height="10" rx="2"/><rect x="58" y="66" width="64" height="10" rx="2"/></g>'
     '<g fill="#ffcf00"><rect x="22" y="44" width="30" height="14" rx="2"/><rect x="58" y="44" width="80" height="14" rx="2"/></g>'),
    ("doctor", "Harbour Street Practice", "Doctor. Book a visit, get a sample prescription.",
     '<rect width="160" height="100" fill="#cfe2ea"/><path d="M48 92V42a32 32 0 0 1 64 0v50z" fill="#f8fbfc"/><circle cx="94" cy="36" r="8" fill="#f6d98b"/>'
     '<path d="M54 66c14-7 24 2 36-2s12-5 16-3v31H54z" fill="#2c8a91"/><path d="M80 10v82M48 48h64" stroke="#f8fbfc" stroke-width="4"/><path d="M0 92h160v8H0z" fill="#12344d"/>'),
    ("pharmacy", "Juniper Pharmacy", "Pharmacy. Forward a sample prescription.",
     '<rect width="160" height="100" fill="#2b5c4c"/><path d="M0 78h160v6H0z" fill="#c99a5b"/>'
     '<g fill="#1b1f1d"><path d="M36 24h14v9H36zM74 36h12v8H74zM110 18h14v9h-14z"/></g>'
     '<g fill="#b8761d"><rect x="28" y="32" width="30" height="46" rx="7"/><rect x="68" y="43" width="24" height="35" rx="6"/><rect x="102" y="26" width="30" height="52" rx="7"/></g>'
     '<g fill="#f6efdf"><path d="M31 48h24v17H31zM71 55h18v13H71zM105 44h24v19h-24z"/></g>'),
]

def _demos():
    card = lambda slug, name, line, art: (f'<li><svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">{art}</svg>'
                                          f'<div><h3><a href="{DEMOS_AT}/{slug}">{name}</a></h3><p>{line}</p></div></li>')
    return ('<section class="wrap demos" aria-labelledby="more-demos"><h2 id="more-demos">Five more demos</h2>'
            '<p class="intro">Pretend businesses, your own agent. Nothing real is bought or booked. Open to any agent that speaks xAgentConnect. No agent yet? <a href="https://twoyoo.com/#claim">Reserve your @ at twoyoo.com</a>.</p>'
            '<ul>' + "".join(card(*d) for d in DEMOS) + '</ul>'
            f'<p><a class="textlink" href="{DEMOS_AT}/">All demos on one page</a></p></section>')

def demo_page(intro, rows, out, mission, mark):
    return (intro("Connect your agent.", "Press the button, pick a name, approve with a passkey. That is the whole thing.")
 + '<section class="wrap demo"><noscript><p class="draft">This demo needs JavaScript. The rest of the site does not.</p></noscript>'
   f'<div class="trybox"><connect-agent data-demo size="large" theme="auto">{link("#how", "large auto")}</connect-agent>'
   '<p id="try-status" role="status">No account, no email, no password.</p></div>'
   '<h2 class="sr">Three steps</h2><ol class="three trysteps" id="how">'
   '<li><h3>Pick a name</h3><p>It becomes your demo agent’s address. The same panel shows what this site asks for.</p></li>'
   '<li><h3>Approve with a passkey</h3><p>Your fingerprint, face or PIN. On a computer you can use your phone instead: your browser shows a QR code, you point the camera at it and approve.</p></li>'
   '<li><h3>You are connected</h3><p>This site gets your agent’s address and nothing else. Disconnect whenever you like.</p></li></ol></section>'
 + _demos()
 + '<section class="wrap prose"><h2>What you are seeing</h2>'
 + rows([
    ("The passkey is real", "Your own device or phone makes it, for this site’s address only. The QR code is drawn by your browser, not by this page."),
    ("The provider is a demo", "On a real site, naming, passkey and approval happen at the provider that hosts your agent, on its own domain. Here this site plays that part, so that you can try it without an account."),
    ("It cleans up after itself", "The connection ends after one hour, or as soon as you disconnect. The name lives in one encrypted cookie and is not saved on the server. Your password manager may keep the demo passkey; you can delete it there."),
    ("Can a site register me?", "It can offer you the way, not do it for you. A passkey belongs to the domain that makes it, so your account is created at the provider you choose, in one visit, and you come back connected. <a href=\"spec.html#66-people-without-a-handle\">Section 6.6</a> says how. twoyoo is one option among others: any conforming provider can take part.")])
 + '<p class="actions"><a class="btn" href="/developers/button">Put this button on your site</a></p></section>'
 # shown by demo.js only where this site has an app registered at twoyoo
 + '<section class="wrap demo live" id="live" hidden><h2>Have a twoyoo agent? Link it</h2>'
   '<p class="intro">Link twoyoo is the integration of one provider, twoyoo, for its own agents: a live service, in beta, built separately from the button above.</p><ol class="mission">'
 + mission(1, "Link twoyoo",
     '<p>twoyoo opens, shows what this page asks for and brings you back after you confirm with your passkey.</p>'
     '<p class="actions"><button type="button" class="btn" id="link-twoyoo">Link twoyoo</button></p>'
     '<p class="small">No @ yet? ' + out("https://twoyoo.com/#claim", "Reserve yours on twoyoo") + '. twoyoo is in beta and admits testers one by one.</p>'
     '<p class="who"><span id="who"></span> <button type="button" class="link" id="disconnect" hidden>Disconnect</button></p>'
     '<p id="build-next" hidden><a class="btn" href="build-with-ai.html">Next: Build with your AI</a></p>')
 + mission(2, "Your agent hears from this page",
     '<p>As soon as you connect, this page sends your agent its first message. It arrives marked as coming from a third-party app, and you decide what happens next.</p>'
     '<p class="actions"><button type="button" class="btn" id="send" hidden>Send my agent its first message</button>'
     '<span id="inbox" hidden>' + out("https://twoyoo.com/chats", "Open twoyoo", "btn quiet") + '</span></p>')
 + mission(3, "Approve your first action",
     '<p id="act-soon" hidden>Coming next: your agent proposes claiming an early builder badge, and nothing runs until you approve it.</p>'
     '<div id="act-live" hidden><p>In twoyoo, tell your agent:</p>'
     '<p class="say-this"><code id="command">On xagentconnect.com, claim my early builder badge.</code> <button type="button" class="copy" data-copy="command" hidden>Copy</button></p>'
     '<p>Check the card and approve it. The badge appears here.</p>'
     '<p class="draft" id="act-renew" hidden>Press Link twoyoo once more to let your agent propose actions here.</p>'
     '<form id="act-form" hidden><label for="confirmation">Badge not showing yet? Paste the confirmation from the result in twoyoo.</label>'
     '<span class="field"><input id="confirmation" name="confirmation" autocomplete="off" spellcheck="false" maxlength="20" placeholder="EB-"><button class="btn quiet">Show my badge</button></span></form></div>'
     '<div class="badge" id="badge" hidden>' + mark + '<p><strong>Early builder</strong><span id="badge-owner"></span></p></div>')
 + '</ol><p class="small">twoyoo’s own terms and privacy notice apply on twoyoo.com.</p></section>')

DROP_IN = """<script src="/connect-agent.js" defer></script>

<connect-agent action="/agent/connect">
  <input type="hidden" name="csrf" value="{your token}">
</connect-agent>"""
PROVIDERS = """<connect-agent action="/agent/connect">
  <input type="hidden" name="csrf" value="{your token}">
  <data value="https://agents.example">Agents Example</data>
  <data value="https://provider.example">Provider Example</data>
</connect-agent>"""
RECEIVE = """POST /agent/connect
Content-Type: application/x-www-form-urlencoded

# the person typed an address
csrf=...&handle=alan.provider.example

# or wants to get an agent at a provider you list
csrf=...&provider=https://agents.example"""
STATES = """<connect-agent state="connected" handle="alan.provider.example"></connect-agent>"""

def _contrast(a, b):
    def light(h):
        c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        return sum(w * (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v, w in zip(c, (.2126, .7152, .0722)))
    hi, lo = sorted((light(a), light(b)), reverse=True)
    return (hi + .05) / (lo + .05)

def _swatch(c):
    bg = "none" if c["bg"] == "transparent" else c["bg"]
    line = "currentColor" if bg == "none" else "#8a8a8a"
    return f'<svg class="sw" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="1" y="1" width="18" height="18" rx="5" fill="{bg}" stroke="{line}"/></svg>'

def _drawn(x, y, color="black", scale=1.0):
    """The button as a picture, from the downloadable file."""
    svg = _read(f"files/connect-agent-{color}-rounded-medium.svg")
    w = int(re.search(r'width="(\d+)"', svg)[1])
    inner = re.sub(r"^<svg[^>]*>|</svg>$", "", svg)
    return f'<g transform="translate({x - w * scale / 2:g} {y - 22 * scale:g}) scale({scale:g})">{inner}</g>', w * scale

def _anatomy():
    pic, w = _drawn(200, 105, scale=1.5)
    l, r, t, b, m = 200 - w / 2, 200 + w / 2, 72, 138, 33
    return ('<figure class="diagram spec"><svg viewBox="0 0 400 232" role="img" aria-labelledby="an-t an-d"><title id="an-t">Measures of the medium button</title>'
        '<desc id="an-d">44 pixels high, text of 16 pixels in semibold, 20 pixels of padding at each side, corners of 10 pixels, and free space of half the height, 22 pixels, on every side.</desc>'
        f'<rect class="zone" x="{l - m:g}" y="{t - m}" width="{w + 2 * m:g}" height="{b - t + 2 * m}"/>{pic}'
        f'<path class="dim" d="M{l:g} {b + 6}v18M{l + 30:g} {b + 6}v18M{l:g} {b + 15}h30M200 {t}v-{m}M196 {t}h8M196 {t - m}h8M{r + 8:g} {t}h12M{r + 8:g} {b}h12M{r + 14:g} {t}V{b}"/>'
        f'<text x="200" y="26" text-anchor="middle">Free space: half the height</text>'
        f'<text x="{r + 40:g}" y="110">44 px</text>'
        f'<text x="{l - m:g}" y="194">20 px padding</text><text x="{r + m:g}" y="194" text-anchor="end">10 px corners</text>'
        '<text x="200" y="220" text-anchor="middle">Text: 16 px, semibold</text></svg></figure>')

def _fake(w, h, text, fill="#111111", ink="#ffffff", r=10, size=16, dx=0, y=70, extra=""):
    """A wrong button, drawn for the page of rules."""
    return (f'<rect x="{160 - w / 2:g}" y="{y - h / 2:g}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>{extra}'
            f'<text x="{160 + dx:g}" y="{y + size * .35:g}" text-anchor="middle" fill="{ink}" font-size="{size}" font-weight="600">{text}</text>')

def _rules():
    def lines(y, *widths, x=30):
        return "".join(f'<rect class="ln" x="{x}" y="{y + 14 * i}" width="{w}" height="6" rx="3"/>' for i, w in enumerate(widths))
    good = lambda y=70, c="black": _drawn(160, y, c)[0]
    logo = '<circle cx="83" cy="70" r="9" fill="none" stroke="#fff" stroke-width="2.5"/><circle cx="83" cy="70" r="3" fill="#fff"/>'
    card = lambda inside: f'<rect class="cd" x="60" y="8" width="200" height="124" rx="12"/>{inside}'
    named = ('<circle class="av" cx="86" cy="36" r="11"/><text class="tx" x="104" y="41" font-size="14" font-weight="600">Provider Example</text>'
             + lines(60, 168, 120, x=76) + '<rect x="76" y="94" width="168" height="26" rx="7" fill="#17593f"/><text x="160" y="111" text-anchor="middle" fill="#fff" font-size="12" font-weight="600">Approve with a passkey</text>')
    def dark(i, j):
        for a, b in ((0, 0), (6, 0), (0, 6)):  # the three corners of a code
            if a <= i < a + 3 and b <= j < b + 3: return (i, j) != (a + 1, b + 1)
            if a - 1 <= i <= a + 3 and b - 1 <= j <= b + 3: return False
        return (i * 3 + j * 5 + i * j) % 4 < 2
    own = ('<text class="tx" x="160" y="32" text-anchor="middle" font-size="13" font-weight="600">Scan to sign in</text>'
           + "".join(f'<rect class="qr" x="{124 + 8 * i}" y="{46 + 8 * j}" width="8" height="8"/>' for j in range(9) for i in range(9) if dark(i, j)))
    pairs = [
        ("Keep the two words, alone.", good(), "Add a logo, an icon or a provider’s name.", _fake(196, 44, "Connect with Acme", dx=14, extra=logo)),
        ("Pick the colour that stands out on your page.", good(c="amber"), "Recolour it, or let it fade into the page.", _fake(149, 44, "Connect Agent", fill="#d9d9d9", ink="#a6a6a6")),
        ("Leave half its height free around it.", lines(12, 260, 200) + good(72) + lines(118, 230), "Crowd, stretch or shrink it.", lines(32, 260, 200) + _fake(262, 24, "Connect Agent", size=12, r=6, y=68) + lines(84, 230, 160)),
        ("Name the provider in the step that follows.", card(named), "Ask for the passkey, or draw a sign-in code, yourself.", card(own)),
    ]
    def one(kind, word, text, art):
        return f'<li class="{kind}"><svg viewBox="0 0 320 140" aria-hidden="true" focusable="false">{art}</svg><p><b>{word}</b> {text}</p></li>'
    return '<ul class="dos">' + "".join(one("do", "Do.", a, x) + one("dont", "Don’t.", c, y) for a, x, c, y in pairs) + "</ul>"

def _configurator(snippet):
    def group(name, legend, options):
        return (f'<fieldset class="cfg-{name}"><legend>{legend}</legend><div>' + "".join(
            f'<label><input type="radio" name="{name}" value="{v}"{" checked" if v in ("black", "rounded", "medium", "light") else ""}>{art}<span>{v.capitalize()}</span></label>' for v, art in options) + "</div></fieldset>")
    plain = lambda *values: [(v, "") for v in values]
    form = (group("color", "Colour", [(c, _swatch(TABLE[c])) for c in COLORS]) + group("shape", "Shape", plain(*SHAPES))
            + group("size", "Size", plain("small", "medium", "large")) + group("page", "Page background", plain("light", "dark")))
    return ('<div class="forge"><div class="stage light nomd" id="cfg-stage">'
        f'<connect-agent id="cfg-button">{link("#add")}<data value="https://agents.example">Agents Example</data><data value="https://provider.example">Provider Example</data></connect-agent></div>'
        '<div class="cfg-bar nomd"><p id="cfg-note" role="status">Live. Press it to see its panel; nothing is sent.</p><p id="cfg-files">Image <a id="cfg-svg" href="/button/connect-agent-black-rounded-medium.svg" download>SVG</a> <a id="cfg-png" href="/button/connect-agent-black-rounded-medium@2x.png" download>PNG</a></p></div>'
        f'<form class="cfg" id="cfg" aria-label="Build your button" hidden>{form}</form>' + snippet("btn-code", "HTML", DROP_IN) + "</div>")

def button_page(intro, rows, table, snippet):
    plain = table
    def table(head, body, label):
        """On a phone each row reads as a card, so every cell carries its column's name."""
        heads = iter(head * len(body))
        return '<div class="cardtable">' + re.sub(r"<td>", lambda _: f'<td data-l="{next(heads)}">', plain(head, body, label)) + "</div>"
    def state(name, attrs, text):
        # pictures of a state: out of the way of the keyboard and of screen readers, which get the text
        twin = "".join(f'<span class="stage {bg}"><connect-agent data-sample size="small" theme="{bg}" {attrs}></connect-agent></span>' for bg in ("light", "dark"))
        return f'<li><div class="twin nomd" inert>{twin}</div><p><b>{name}.</b> {text}</p></li>'
    def colour(c):
        v = TABLE[c]
        clear = v["bg"] == "transparent"
        return [f'{_swatch(v)}{c.capitalize()}', "None" if clear else f'<code>{v["bg"]}</code>', f'<code>{v["ink"]}</code>',
                "Your page’s" if clear else f'{_contrast(v["ink"], v["bg"]):.1f}:1', v["say"]]
    least = min(_contrast(c["ink"], c["bg"]) for c in TABLE.values() if c["bg"] != "transparent")
    return (intro("Connect Agent button.", "Two words, the same on every site and for every provider. Make it fit your page, then copy the code.")
 + '<section class="wrap prose">' + _configurator(snippet)
 + '<h2 id="colours">Colours</h2>' + table(["Colour", "Background", "Text", "Contrast", "Use it"], [colour(c) for c in COLORS], "Colours")
 + '<p>On dark pages, set <code>theme="dark"</code>: black gets a light border, outline turns white and the focus ring adapts. White stands out most there. With <code>theme="auto"</code> the button follows the visitor’s light or dark setting; use it only if your page does too.</p>'
 + '<h2 id="shapes">Size and space</h2>' + _anatomy() + table(["Size", "Height", "Text", "Where"], [
    ["Small", "40 px", "14 px", "Headers and tight rows"], ["Medium", "44 px", "16 px", "Everywhere else. The default"], ["Large", "52 px", "18 px", "Where connecting is the main action"]], "Sizes")
 + '<p>Three shapes: rounded, pill (fully round ends) and square (straight corners). Match the other buttons on your page.</p>'
 + '<h2 id="states">States</h2><ul class="states">'
 + state("Ready", "", "Waiting for a press.")
 + state("Connecting", 'state="connecting"', "The words stay and the button fades. A second press does nothing.")
 + state("Connected", 'state="connected" handle="ana.example"', "The address that is connected, as plain text. A press leads to your settings.")
 + state("Off", "disabled", "Faded, and it cannot be pressed.") + '</ul>'
 + '<h2 id="rules">Do and don’t</h2>' + _rules()
 + '<p>The button is reserved for sites that accept a handle at any conforming provider. An integration with a single provider uses that provider’s own name instead, such as “Link twoyoo”. A demo says that it is one. Showing the button does not mean that a site or a provider was checked or approved by anyone.</p>'
 + '<h2 id="add">Add it to your site</h2><ol class="plain steps">'
   '<li><h3>Serve the script yourself</h3><p>Download <a href="/button/connect-agent.js" download>connect-agent.js</a> and paste the code above into your page. The script contacts nobody, stores nothing and works under a strict content security policy.</p></li>'
   '<li><h3>Receive the choice</h3><p>The button opens a panel, asks for the person’s agent address and posts it to your <code>action</code>, with your own hidden fields.</p>' + snippet("btn-post", "What your server receives", RECEIVE) + '</li>'
   '<li><h3>Send the person to their provider</h3><p>Check your token, find the provider from the address and send the person to its own page, where they approve with a passkey. The <a href="sites.html">website guide</a> has each step.</p></li>'
   '<li><h3>Show that it worked</h3>' + snippet("btn-state", "Connected", STATES) + '</li></ol>'
 + '<h2 id="new">People who have no agent yet</h2><p>List providers that let people sign up in the same visit. They appear below the address field, in your order and with equal weight.</p>'
 + snippet("btn-prov", "Offer providers", PROVIDERS)
 + '<p>The address field comes first and accepts any provider, listed or not. List more than one when you can, preselect none, and say so if someone pays to be there. twoyoo is one option among others. How the visit works: <a href="spec.html#66-people-without-a-handle">section 6.6</a>.</p>'
 + '<h2 id="reference">Reference</h2>' + table(["Attribute", "Values", "Default"], [
    ["<code>action</code>", "An address on your own site", "None"],
    ["<code>color</code>", ", ".join(f"<code>{c}</code>" for c in COLORS), "Black, or white on a dark page"],
    ["<code>shape</code>", ", ".join(f"<code>{c}</code>" for c in SHAPES), "<code>rounded</code>"],
    ["<code>size</code>", "<code>small</code>, <code>medium</code>, <code>large</code>", "<code>medium</code>"],
    ["<code>theme</code>", "<code>light</code>, <code>dark</code>, <code>auto</code>. It describes your page", "<code>light</code>"],
    ["<code>state</code>", "<code>connecting</code>, <code>connected</code>", "None"],
    ["<code>handle</code>", "The connected address", "None"],
    ["<code>disabled</code>", "Present or not", "Not present"]], "Attributes")
 + table(["Event", "When", "Use it to"], [
    ["<code>connect-agent:press</code>", "Pressed, before the panel opens", "Show your own panel, after <code>preventDefault()</code>"],
    ["<code>connect-agent:submit</code>", "An address or provider was chosen; it is in <code>event.detail</code>", "Send it yourself, after <code>preventDefault()</code>"],
    ["<code>connect-agent:manage</code>", "Pressed while connected", "Open your settings"]], "Events")
 + '<p>If your content security policy has <code>form-action</code>, some browsers also apply it to the redirect that follows the form. Then handle <code>connect-agent:submit</code>, post with <code>fetch</code> and go to the address your server answers.</p>'
 + '<h2 id="accessibility">Accessibility</h2>' + rows([
    ("Keyboard", "A real button: Tab reaches it, Enter and Space press it. The panel keeps the focus, and Escape closes it."),
    ("Focus", "A 3 px ring in two tones, visible on light and dark pages."),
    ("Contrast", f"At least {int(least)}:1 between text and background. With the outline, check it against your page."),
    ("Screen readers", "The name is the text you see. “Connecting” and “Agent connected” are announced."),
    ("Touch", "At least 40 px high. Use medium or large where fingers are likely."),
    ("Preferences", "Reduced motion and high contrast modes are respected.")])
 + version_section(snippet, table)
 + '<h2 id="downloads">Downloads</h2>' + table(["File", "What it is"], [
    ['<a href="/button/connect-agent-button.zip" download>connect-agent-button.zip</a>', "Everything below, with every image"],
    ['<a href="/button/connect-agent.js" download>connect-agent.js</a>', "The button and its panel, in one file"],
    ['<a href="/button/connect-agent.css" download>connect-agent.css</a>', "The button as a plain link, for pages without scripts"],
    ["Images, SVG and PNG", "Every colour, shape and size. Build one above and take its files, or find it in the zip by name: <code>connect-agent-green-pill-large.svg</code>"]], "Files")
 + '<p>An image is only a picture: put it inside a real link or button named “Connect Agent”. Code and images are Apache-2.0. The exact rules are in <a href="spec.html#appendix-a-the-connect-agent-button">Appendix A</a> of the specification.</p></section>')
