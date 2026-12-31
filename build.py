#!/usr/bin/env python3
"""Builds the static site into ./site. Needs python3 and pandoc. Run: python3 build.py
Also writes what AI agents read (agentkit.py). Diagrams are in diagrams.py. site/demo.js is written by hand.
site/fonts/ (DM Sans and Anonymous Pro, OFL, Latin subsets; the hash of each file is in its name), site/logos/ (unmodified
official files) and the icon and social images (favicon.svg, favicon.ico, favicon-32.png, apple-touch-icon.png, og.png:
brand/make_social.py) are checked in next to the pages and not generated here."""
import datetime, hashlib, html, json, pathlib, re, shutil, subprocess, sys

sys.dont_write_bytecode = True
import agentkit
import askai
import devcenter
import implementations
import connectagent
import legal
import providerdir
from keepnames import keep_names
from diagrams import HEADLINE, SEAL_ICON, SUBLINE, column, door_scene, hub_diagram, pair

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "site"
SPEC = ROOT / "spec" / "xagentconnect-v0.1.md"
# No third party on any page: only our own scripts, and the button is the standard's own.
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self'; "
       "img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'")
# Launch switch. While False every page asks search engines not to index it.
PUBLISH = True
# The two papers on Zenodo: the position paper and the design paper for version 0.1.
POSITION = "https://doi.org/10.5281/zenodo.25609919"
PAPER = "https://doi.org/10.5281/zenodo.25609142"
# Version 0.2, with an address of its own (spec/versions.json), and the written decision about it.
V02 = "/spec/0.2/"
DECISION = "https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md"
# Launch switch: True once anyone can open the repository. Until then the governance page says how to send a proposal by email.
PROPOSALS_OPEN = True
ORIGIN = "https://xagentconnect.com"
# The provider directory is linked from every footer once the site is public.
DIRECTORY_LINK = ' <a href="/directory">Providers</a>' if PUBLISH else ""
INDEXED = ["index.html", "demo.html", "roadmap.html", "governance.html", "trust.html", "directory.html",
           "articles.html", "exactly-once-after-approval.html"]  # devcenter.py adds its pages
# When the text of each indexed page last changed: {page: {"text": hash, "updated": date}}. The build moves a date only when
# the text differs from the last build; the header, the footer and the styles do not count. The directory is left out:
# its list is published without this build (directory/lib/publish.mjs), so a date here could be too old.
DATES_FILE = ROOT / "page-dates.json"
OLD_DATES, DATES = json.loads(DATES_FILE.read_text(encoding="utf-8")) if DATES_FILE.exists() else {}, {}
UNDATED = {"directory.html"}
TWINS = []  # (name, title, desc, body) of each page with a Markdown twin

NAV = [("index.html#what", "What it is"), ("developers", "Developers"), ("roadmap.html", "Roadmap"), ("demo.html", "Demo")]

# The mark: the owner's "ac" ligature, read from his files and drawn in currentColor, one weight per size.
def mark(file, cls):
    svg = (ROOT / "brand" / "v2" / "original" / file).read_text(encoding="utf-8").strip()
    svg = re.sub(r' role="img" aria-label="[^"]*"', "", svg).replace(' fill="#ffb000"', ' fill="currentColor"')
    return svg.replace("<svg ", f'<svg class="{cls}" aria-hidden="true" focusable="false" ', 1)

MARK = mark("mark-small.svg", "mark")

# The standard button of the specification (Appendix A) and the demo: see connectagent.py
def connect_button(base=""):
    return connectagent.header_button(base)
WORDMARK = '<span class="wordmark"><b>xAgent</b>Connect</span>'

def url(name):
    """The one address of a page: without .html (demo-app/src/routes.mjs)."""
    return ORIGIN + "/" + (name.removesuffix("index.html") if name.endswith("index.html") else name.removesuffix(".html"))

def updated(name, title, desc, body):
    """The date the page's own text last changed, kept in page-dates.json."""
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", f"{title} {desc} {body}"))).strip()
    digest, old = hashlib.sha256(text.encode()).hexdigest()[:16], OLD_DATES.get(name, {})
    day = old["updated"] if old.get("text") == digest else datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    DATES[name] = {"text": digest, "updated": day}
    return datetime.date.fromisoformat(day)

def lastmod(name):
    return f'<lastmod>{DATES[name]["updated"]}</lastmod>' if name in DATES else ""

def structured(desc):
    """schema.org data of the home page. A data block, never run, so script-src 'self' does not concern it."""
    org = f"{ORIGIN}/#organization"
    data = {"@context": "https://schema.org", "@graph": [
        {"@type": "Organization", "@id": org, "name": "xAgentConnect", "url": f"{ORIGIN}/", "description": desc,
         "logo": f"{ORIGIN}/apple-touch-icon.png", "sameAs": ["https://github.com/alanlapid/xagentconnect"]},
        {"@type": "WebSite", "@id": f"{ORIGIN}/#website", "name": "xAgentConnect", "url": f"{ORIGIN}/", "inLanguage": "en", "publisher": {"@id": org}}]}
    return f'<script type="application/ld+json">{json.dumps(data, ensure_ascii=False).replace("<", chr(92) + "u003c")}</script>\n'

# The two fonts of the first screen. The names carry a hash: style.css and these have to agree.
FONTS = [next((OUT / "fonts").glob(f"{f}.*.woff2")).name for f in ("dmsans", "anonymouspro-regular")]
assert all(f in (OUT / "style.css").read_text(encoding="utf-8") for f in FONTS), "site/style.css names other font files"

def distinct(text):
    """Scrolling panels are regions, and a region needs a name of its own: a repeated one gets the heading above it."""
    labels = re.findall(r'role="region" aria-label="([^"]*)"', text)
    heading, used = "", set()
    def one(m):
        nonlocal heading
        if m["h"]:
            heading = html.escape(html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m["t"]))).strip())
            return m[0]
        name = m["l"]
        if labels.count(name) > 1 and heading:
            name = f"{name}: {heading}"
        full, n = name, 2
        while full in used:
            full, n = f"{name} ({n})", n + 1
        used.add(full)
        return f'role="region" aria-label="{full}"'
    return re.sub(r'<h(?P<h>[1-6])[^>]*>(?P<t>.*?)</h(?P=h)>|role="region" aria-label="(?P<l>[^"]*)"', one, text, flags=re.S)

def page(name, title, desc, body, cls="", base="", frame=None, lang="en", other="", find=False):
    """base is "/" for the 404 page, which a host may serve at any depth, and for the developer pages.
    frame: the body inside its navigation, when the Markdown twin should not carry it. find: the page has the search box of the developer pages."""
    def current(h):
        if h == name: return ' aria-current="page"'
        return ' aria-current="true"' if h == "developers" and name.startswith("developers") else ""
    nav = "".join(f'<a href="{base}{h}"{current(h)}>{t}</a>' for h, t in NAV)
    alternate, twin, dated = "", "", ""
    if name in INDEXED:
        TWINS.append((name, title, desc, body))
        md = name[:-5] + ".md"
        alternate = (f'<link rel="alternate" type="text/markdown" href="{base}{md}" title="This page in Markdown">\n'
                     f'<link rel="alternate" type="text/plain" href="{base}llms.txt" title="Index for AI agents">\n')
        twin = f' <a href="{base}{md}">This page in Markdown</a>'
        if name not in UNDATED:
            day = updated(name, title, desc, body)
            dated = f' This page was updated on <time datetime="{day}">{day.day} {day:%B %Y}</time>.'
    # the demo has its own place for this message
    headnote = "" if name == "demo.html" else '<p class="headnote wrap note" id="note-1" role="status"></p>\n'
    if other:  # the legal pages exist in two languages
        alternate = "".join(f'<link rel="alternate" hreflang="{l}" href="{url(n)}">\n' for l, n in [(lang, name), ("en" if lang == "es" else "es", other)])
    chrome = ' lang="en"' if lang != "en" else ""  # header and footer texts are English on every page
    index = PUBLISH and name in INDEXED
    robots = "" if index else '<meta name="robots" content="noindex">\n'
    social = "" if name == "404.html" else f"""<link rel="canonical" href="{url(name)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="xAgentConnect">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url(name)}">
<meta property="og:image" content="{ORIGIN}/og.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="xAgentConnect. Bring your own agent. A Connect Agent button being clicked, linking an agent to a website.">
<meta name="twitter:card" content="summary_large_image">
"""
    data = structured(desc) if name == "index.html" else ""
    styles = f'<link rel="stylesheet" href="{base}developers.css">\n' if frame or find else ""
    preload = "".join(f'<link rel="preload" href="{base}fonts/{f}" as="font" type="font/woff2" crossorigin>\n' for f in FONTS)
    (OUT / name).write_text(distinct(devcenter.relink(f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="{CSP}">
<meta name="referrer" content="no-referrer">
{robots}<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#fff8e8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a201d" media="(prefers-color-scheme: dark)">
<title>{title}</title>
<meta name="description" content="{desc}">
{social}{preload}<link rel="icon" href="{base}favicon.ico" sizes="32x32">
<link rel="icon" href="{base}favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="{base}apple-touch-icon.png">
{alternate}<link rel="stylesheet" href="{base}style.css">
<link rel="stylesheet" href="{base}button/connect-agent.css">
{styles}{data}</head>
<body class="{cls}">
<a class="skip" href="#main"{chrome}>Skip to content</a>
<header{chrome}><div class="wrap bar">
<a class="brand" href="{base}index.html">{MARK}{WORDMARK}</a>
<span class="tag">v0.1</span>
<nav aria-label="Main">{nav}</nav>
<div class="corner" id="connect-slot">{connect_button(base)}</div>
</div></header>
{headnote}
<main id="main" tabindex="-1">
{frame or body}
</main>
<footer{chrome}><div class="wrap">
<p>xAgentConnect: an open specification for the agent web. Text CC BY 4.0, code and examples Apache-2.0.</p>
<p>Initiated by Alan D. Lapid.{dated}</p>
<p class="foot"><a href="{base}build-with-ai.html">Build with your AI</a> <a href="{base}llms.txt">llms.txt</a> <a href="{base}ask.txt">ask.txt</a> <a href="{base}governance.html">Governance</a> <a href="{base}trust.html">Trust</a> <a href="{base}articles.html">Articles</a> <a href="{POSITION}" rel="noopener noreferrer">Position paper</a> <a href="{PAPER}" rel="noopener noreferrer">Design paper</a>{DIRECTORY_LINK}{twin}</p>
<p class="foot legalfoot" lang="{lang}">{legal.footer_links(lang, base)}</p>
</div></footer>
<script src="{base}button/connect-agent.js"></script>
<script src="{base}try.js"></script>
<script src="{base}demo.js"></script>
</body>
</html>
""", ORIGIN)), encoding="utf-8")

def code(title, src):
    """A code panel with light highlighting: strings, keys, comments, HTTP verbs."""
    def mark(m):
        t = m.group(0)
        if m.group("key"): return f'<span class="k">{html.escape(t)}</span>'
        if m.group("str"): return f'<span class="s">{html.escape(t)}</span>'
        return f'<span class="v">{t}</span>'
    pat = r'(?P<key>"[^"\n]*"(?=\s*:))|(?P<str>"[^"\n]*")|(?P<verb>^(?:GET|POST)\b)'
    out, last = [], 0
    for m in re.finditer(pat, src, flags=re.M):
        out.append(html.escape(src[last:m.start()])); out.append(mark(m)); last = m.end()
    out.append(html.escape(src[last:]))
    return (f'<figure class="code"><figcaption>{title}</figcaption>'
            f'<pre tabindex="0" role="region" aria-label="{title}"><code>{"".join(out)}</code></pre></figure>')

WHO = {"w": "Website", "p": "Provider", "o": "Owner"}
FLOW = [
    ("Connect", None, [
        ("w", "p", "Find the provider", "WebFinger, OpenID Connect Discovery"),
        ("w", "p", "Ask to connect", "OAuth code flow with PKCE"),
        ("o", "p", "Consent", "Fresh user verification, such as a passkey")]),
    ("Write", "A reply leaves only after the owner approves it.", [
        ("w", "p", "Send a message", "A2A SendMessage")]),
    ("Act", "A site never learns of a refused proposal.", [
        ("o", "p", "Ask your agent to act", "Your instruction, never the site’s"),
        ("p", "w", "Read the site’s actions", "MCP tools/list"),
        ("p", "o", "Show the exact call", "Tool and every argument"),
        ("o", "p", "Approve", "Sensitive actions need fresh verification"),
        ("p", "w", "Run that call, once", "MCP tools/call with a signed JWT")]),
]

def flow():
    out = ['<div class="flow"><div class="lanes" aria-hidden="true">',
           '<div><b>Website</b><span>any site</span></div><div><b>Provider</b><span>hosts the agent</span></div>',
           '<div><b>Owner</b><span>the person</span></div></div>']
    n = 1
    for phase, note, steps in FLOW:
        out.append(f'<section><h3>{phase}</h3><ol start="{n}">')
        for a, b, what, how in steps:
            cls = "you" if "o" in (a, b) else ""
            out.append(f'<li class="{a}{b} {cls}"><p><b><i aria-hidden="true">{n}</i>{what}{SEAL_ICON if what == "Approve" else ""}</b>'
                       f'<span class="how">{how}</span><span class="sr">. {WHO[a]} to {WHO[b].lower()}.</span></p>'
                       f'<div class="arrow" aria-hidden="true"></div></li>')
            n += 1
        out.append("</ol>")
        if note: out.append(f'<p class="aside">{SEAL_ICON if "approves" in note else ""}{note}</p>')
        out.append("</section>")
    return "".join(out) + "</div>"

# Logo files, unmodified, and their licences: site/logos/NOTICES.txt
STANDARDS = [
    ("Find", "A handle leads to its provider.", [
        ("WebFinger", "IETF, RFC 7033", "Looks up who answers for a handle."),
        ("OpenID Connect Discovery", "OpenID Foundation", "Publishes the provider’s endpoints and keys."),
        ("UTS #46", "Unicode Consortium", "Normalizes international domain names.")]),
    ("Connect", "The owner grants access at the provider.", [
        ("OAuth 2.0", "IETF", "The authorization code flow behind every grant."),
        ("OpenID Connect", "OpenID Foundation", "Tells the site which handle consented."),
        ("PKCE", "IETF, RFC 7636", "Protects the code exchange."),
        ("Client ID Metadata Documents", "IETF draft", "Lets a site connect with no registration."),
        ("WebAuthn", "W3C", "Fresh user verification, for example with a passkey.")]),
    ("Write and act", "Messages go in. Approved calls come out.", [
        ("A2A", "LF Projects", "Carries messages and replies."),
        ("MCP", "LF Projects", "Describes and runs a site’s actions."),
        ("JSON Web Token", "IETF, RFC 7519", "Signs every action call.")]),
]
RFCS = [("7009", "Token revocation"), ("7523", "JWT client authentication"), ("10070", "Client assertion audience"),
        ("8414", "Server metadata"), ("8707", "Resource indicators"), ("9207", "Issuer identification"),
        ("9700", "OAuth security practice"), ("9728", "Protected resource metadata"), ("6890", "Special-purpose addresses")]

def ext(href, text):
    return f'<a href="{href}" rel="noopener noreferrer">{text}</a>'

# Official files, byte for byte, from each owner's own source, in black where the owner publishes it. Sources and
# policies: site-logos.md. The last value: shown in grey (style.css).
# standard: (owner's official page, alt text, file, width, height, grey)
IETF = ("https://www.ietf.org/", "IETF logo", "ietf.svg", 92, 49, False)
LOGOS = {
    "WebFinger": ("https://webfinger.net/", "WebFinger logo", "webfinger.svg", 36, 56, True),
    "OAuth 2.0": ("https://oauth.net/2/", "OAuth logo", "oauth.svg", 54, 60, False),
    "PKCE": IETF,
    "Client ID Metadata Documents": IETF,
    "WebAuthn": ("https://www.w3.org/", "W3C logo", "w3c-black.svg", 68, 68, False),
    "A2A": ("https://a2a-protocol.org/", "Agent2Agent (A2A) logo", "a2a-black.svg", 148, 37, False),
    "MCP": ("https://modelcontextprotocol.io/", "Model Context Protocol logo", "mcp-light.svg", 178, 26, False),
    "JSON Web Token": ("https://jwt.io/", "JSON Web Token logo", "jwt-logo.svg", 107, 38, True),
}
def logo(name):
    """The logo in its place on the card. OpenID and Unicode reserve theirs, so those cards name the owner."""
    if name not in LOGOS:
        return ""
    href, alt, src, w, h, grey = LOGOS[name]
    return (f'<a class="logolink{" grey" if grey else ""}" href="{href}" rel="noopener noreferrer">'
            f'<img class="logo" src="logos/{src}" alt="{alt}" width="{w}" height="{h}" loading="lazy"></a>')


RFC_LINKS = '<p class="rfcs"><b>Also required.</b> ' + " ".join(
    f'<a href="https://www.rfc-editor.org/rfc/rfc{n}" rel="noopener noreferrer" title="{t}">RFC&nbsp;{n}</a>' for n, t in RFCS) + "</p>"

# One statement about permissions, shown on the landing and on the trademarks page. Keep both languages the same.
LOGO_STATUS = {
    "en": 'Logos identify the standards this protocol uses. Owners can write to <a href="mailto:legal@xagentconnect.com">us</a> about them.',
    "es": 'Los logotipos identifican los estándares que usa este protocolo. Sus titulares pueden <a href="mailto:legal@xagentconnect.com">escribirnos</a> sobre ellos.'}
TRADEMARKS = (LOGO_STATUS["en"] + ' OpenID® is a trademark (registered in various countries) of the OpenID Foundation. '
    'W3C® is a trademark of the World Wide Web Consortium. Unicode is a '
    'registered trademark of Unicode, Inc. in the United States and other countries. IETF and the IETF logo are '
    'trademarks of the IETF Trust. Model Context Protocol®, MCP™ and A2A™ are marks of LF Projects, LLC. Other names and logos '
    'belong to their respective owners. <a href="trademarks.html">All marks and how to ask for a change</a>.')

DISCOVER = code("Find the provider", """GET https://provider.example/.well-known/webfinger
      ?resource=acct%3Aalan%40provider.example

{
  "subject": "acct:alan@provider.example",
  "links": [
    { "rel": "http://openid.net/specs/connect/1.0/issuer",
      "href": "https://provider.example" },
    { "rel": "urn:agent-handle:rel:agent-card",
      "href": "https://provider.example/agents/alan/agent-card.json" }
  ]
}""")

CLIENT = code("/.well-known/agent-client/client.json", """{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_name": "Example Shop",
  "redirect_uris": ["https://shop.example/agent/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_methods_supported": ["private_key_jwt"],
  "id_token_signed_response_alg": "ES256",
  "jwks_uri": "https://shop.example/agent/jwks.json",
  "agent_actions_mcp_url": "https://shop.example/mcp"
}""")

SEND = code("Write to the agent", """POST https://provider.example/agents/alan/a2a
Authorization: Bearer {access_token}
A2A-Version: 1.0

{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Your order has shipped." } ] },
    "configuration": { "returnImmediately": true } } }""")

CALL = code("An approved action arrives at your server", """POST /mcp HTTP/1.1
Host: shop.example
Authorization: Bearer {call_token}
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: cancel_order

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"cancel_order",
 "arguments":{"order_id":"A-100"},"_meta":{
 "io.modelcontextprotocol/protocolVersion":"2026-07-28",
 "io.modelcontextprotocol/clientInfo":{"name":"ExampleProvider","version":"1.0"},
 "io.modelcontextprotocol/clientCapabilities":{}}}}""")

def step(title, text, panel):
    return f'<div class="step"><div class="say"><h3>{title}</h3><p>{text}</p></div>{panel}</div>'

def snippet(ident, title, src):
    return (f'<figure class="code"><figcaption>{title}<button type="button" class="copy" data-copy="{ident}" hidden>Copy</button></figcaption>'
            f'<pre tabindex="0" role="region" aria-label="{title}"><code id="{ident}">{html.escape(src)}</code></pre></figure>')

def intro(title, lead):
    return f'<section class="hero slim wrap"><h1>{title}</h1><p class="lead">{lead}</p></section>'

def rows(items):
    return '<dl class="rows">' + "".join(f"<div><dt>{a}</dt><dd>{b}</dd></div>" for a, b in items) + "</dl>"

def table(head, body, label):
    cells = lambda tag, r: "".join(f"<{tag}>{c}</{tag}>" for c in r)
    return (f'<div class="scroll" tabindex="0" role="region" aria-label="{label}"><table><thead><tr>{cells("th", head)}</tr></thead>'
            f'<tbody>{"".join("<tr>" + cells("td", r) + "</tr>" for r in body)}</tbody></table></div>')

WHY = rows([
    ("You run a website", "Visitors type a handle and you reach the agent they already use. One metadata file, no registration with each provider."),
    ("You build an agent provider", "Sites arrive ready to connect with no prior signup, and your users stay with you: you host the agent and the approval screen."),
    ("You are a person", "One agent, one handle. Sites reach it, and every reply and action waits for you.")])

PATHS = '<div class="paths-table">' + table(["You want to", "Read first", "Done when"], [
    ["Let your AI do the integration", '<a href="build-with-ai.html">Build with your AI</a>', "Your agent reports the check it ran"],
    ["Put the Connect Agent button on your site", '<a href="button.html">Connect Agent button</a>', "A press posts the visitor’s address, at any provider, to your server"],
    ["Build the site side behind it", '<a href="sites.html">Site guide</a>', "A real connection to the local provider, 0 failed with <code>--connection</code>, and the list of unchecked items reviewed"],
    ["Build the provider side", '<a href="providers.html">Provider guide</a>', "<code>PASS</code> from the checker with <code>--connect</code>, and the list of unchecked items reviewed"],
    ["Connect twoyoo agents today", '<a href="add-connect-agent.html">Link twoyoo</a>', "Your page reads “Connected as @you”"],
    ["See it as a person", '<a href="people.html">Guide for people</a>', "The demo says your agent is connected"]], "Choose your path") + "</div>"

MCP_URL = ORIGIN + "/api/mcp"
ASK = "Add the Link twoyoo integration to my website."
PROMPT = f"""Read {ORIGIN}/llms.txt and the skill at {ORIGIN}/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat."""

def prose(body):
    return f'<section class="wrap prose">{body}</section>'

def done(text):
    return f'<p class="donebox"><b>Done when</b> {text}</p>'

def problems(items):
    return "".join(f'<details class="fix"><summary>{a}</summary><p>{b}</p></details>' for a, b in items)

def next_(*links):
    return '<h2>Next</h2><ul>' + "".join(f'<li><a href="{h}">{t}</a></li>' for h, t in links) + "</ul>"

def sh(title, src):
    return code(title, src)

TUTORIAL = (intro("Link twoyoo.",
      "An integration for twoyoo agents, live in beta. On your own machine first: a button that names twoyoo, a verified identity and a first message to your visitor’s agent.")
  + prose(done("your page reads “Connected as @you. Your first message is in twoyoo.” and the message is there.")
    + column("What you end up with", "A visitor presses Link twoyoo on your site and approves with a passkey at twoyoo. Your server checks the signed identity and sends a first message to their agent.",
             [("you", "Visitor presses", "Link twoyoo"), ("seal",), ("svc", "Your server", "verifies who connected"), ("agent", "Their agent", "receives your message")],
             "This integration works with twoyoo agents.")
    + '<p>twoyoo, a service by the initiator of xAgentConnect, is one provider among others, and this is its own integration, separate from the specification. The Connect Agent button is reserved for sites that accept agents from every provider, so this one says “Link twoyoo”. For agents at any conforming provider, use the <a href="button.html">Connect Agent button</a> with the <a href="sites.html">website side</a>. A site can have both.</p>'
    + '<h2>You need</h2>' + rows([
        ("Node", "20.12 or later."),
        ("A twoyoo account", "With an @ and a passkey. twoyoo is in beta and admits testers one by one."),
        ("Ten minutes", "For the localhost run. No domain or cloud account needed.")])
    + '<h2>1. Get the example</h2>' + sh("Terminal", f"""mkdir connect-agent && cd connect-agent
curl -fsSO {ORIGIN}/examples/connect-agent/server.mjs
curl -fsSO {ORIGIN}/examples/connect-agent/package.json
curl -fsS -o .env {ORIGIN}/examples/connect-agent/env.example
npm install""")
    + '<h2>2. Register your app</h2><p>At <a href="https://twoyoo.com/developers" rel="noopener noreferrer">twoyoo.com/developers</a>, with these values. A person does this step.</p>'
    + rows([("Website", "Your site, https even for a localhost test"), ("Redirect URI", "<code>http://localhost:3000/callback</code>, exactly"), ("Client type", "Confidential"), ("MCP server", "Empty for now")])
    + '<h2>3. Set the secret</h2><p>Put the client ID and secret in <code>.env</code>. The secret is shown once. Keep it out of chats and commits.</p>'
    + '<h2>4. Run it</h2>' + sh("Terminal", "npm start\n# in another terminal: prints 1 when the button is on the page\ncurl -s http://localhost:3000/ | grep -c 'id=\"link-twoyoo\"'")
    + '<h2>5. Connect</h2><p>Open <code>http://localhost:3000</code>, press <b>Link twoyoo</b> and confirm with your passkey. The button is yours to style; twoyoo’s script opens the window. The next step is twoyoo’s own page, with its name on it: you see your app’s name, its domain and the permissions first.</p>'
    + '<h2>6. Make it yours</h2><p>Carry four parts into your project: a PKCE verifier, <code>state</code> and <code>nonce</code> per visitor on your server; your button, which calls <code>twoyoo.connect()</code> from <code>connect.js</code>; a same-origin <code>POST</code> that checks <code>state</code> and calls <code>exchangeCode</code>; and <code>notify</code>. Key your user on <code>claims.sub</code>, never on the handle.</p>'
      '<p>To go public, set <code>SITE_ORIGIN</code>, register the https redirect URI, prove the domain and move sessions to your store. Actions your visitor’s agent can run are added with <code>agent.action</code>: each one waits for the owner’s approval. See the <a href="https://twoyoo.com/developers/quickstart" rel="noopener noreferrer">full quickstart</a>.</p>'
    + '<h2>If something fails</h2>' + problems([
        ("Set TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET", "<code>.env</code> is empty or missing. Fill both and run <code>npm start</code> from the same folder."),
        ("The window says “Can’t connect”, invalid_redirect_uri", "The redirect URI differs from the registered one by a slash, a port, or <code>localhost</code> against <code>127.0.0.1</code>. Make them identical."),
        ("invalid_client", "Wrong client ID or secret, or the app was registered as Public. Use Confidential."),
        ("Nothing happens on the press", "Your Content-Security-Policy blocks the script. Allow <code>script-src https://twoyoo.com</code>."),
        ("popup_blocked", "Call <code>twoyoo.connect()</code> directly in the click, never after an <code>await</code>."),
        ("invalid_grant", "The code is older than 60 seconds or already used, or the page was reloaded and made a new verifier. Press the button again."),
        ("unverified_redirect_host", "A public host must be proven first: <code>/.well-known/twoyoo-client.json</code> or the DNS record, then “Check domains”."),
        ("notify fails with 403", "The person muted or removed your site. Stop sending.")])
    + next_(("build-with-ai.html", "Let your AI do it"), ("security.html", "Security"), ("demo.html", "Try the demo"))))

PEOPLE = (intro("What you see and decide.", "You have one agent and one handle. Sites reach it. You stay in charge.")
  + prose(done("the demo says your agent is connected.")
    + column("Your part", "A site sends you a message. Your agent can draft a reply. You read it and approve it, and only then it goes to the site.",
             [("svc", "A site writes", "to your handle"), ("agent", "Your agent", "drafts a reply"), ("you", "You read", "every word"), ("seal",), ("svc", "The site receives it", "exactly as approved")],
             "The specification requires your tap for every reply.")
    + '<h2>Try it today</h2><ol>'
      '<li>Open the <a href="demo.html">demo</a> and press <b>Connect Agent</b>.</li><li>Pick a name and approve with a passkey, on this device or with your phone.</li></ol>'
      '<p>It is a demo provider, hosted by this site, so you need no account.</p>'
    + '<h2>What the specification gives you</h2>' + rows([
        ("See before you approve", "For an action: the site, the tool and every argument."),
        ("Refuse quietly", "A site never learns that you refused a proposal."),
        ("Leave any time", "Revoke a site at your provider. It takes effect at once."),
        ("Share little", "A site gets your handle and an identifier made for it. No contacts, history or other sites.")])
    + '<h2>If something fails</h2>' + problems([
        ("Do I need an account?", "Not for the demo. For everyday use, your agent lives at the provider you choose."),
        ("Pressing the button does nothing", "Turn JavaScript on for this site and press it again."),
        ("The QR code does not reach my phone", "Turn on Bluetooth on both devices and keep them close, then try again.")])
    + '<h2>What it makes possible</h2><ul class="tiles">'
      '<li><h3>A shop writes to your agent</h3><p>“Your order has shipped.” It arrives at your agent, attributed to the shop’s own domain.</p></li>'
      '<li><h3>A workshop asks when suits you</h3><p>Your agent can draft the answer. It leaves when you tap, exactly as you read it.</p></li>'
      '<li><h3>You ask your agent to cancel an order</h3><p>You see the shop, the tool and every argument. Approve, and that exact call goes to the shop, built to run once.</p></li>'
      '<li><h3>You are done with a site</h3><p>Revoke it at your provider. Its access stops at once.</p></li></ul>'
    + next_(("security.html", "How attacks are stopped"), ("demo.html", "Demo"))))

SECURITY = (intro("Security.", "Each attack beside the normal flow, and the defence v0.1 requires of providers and sites.")
  + prose('<h2>A handle that looks alike</h2>' + pair(
        column("Normal: the real handle", "Alan types alan@provider.example. The site shows it in full, consent happens at that provider, and the site checks that the returned handle matches.",
          [("you", "Alan types", "alan@provider.example"), ("svc", "Site shows it in full", "and asks that domain"), ("seal",), ("svc", "Handle matches", "connected to Alan")], "The domain is the only authority for its handles."),
        column("Attack: a lookalike", "A stranger connects as alan@provlder.example. The site shows the full handle and never matches accounts by resemblance, so nothing of Alan's is reached.",
          [("bad", "A stranger connects", "alan@provlder.example"), ("svc", "Site shows it in full", "letter by letter"), ("stop", "No match by likeness", "Alan’s account untouched")], "A lookalike is simply a different account."))
    + '<p><a href="spec.html#3-handles">Section 3</a> and <a href="spec.html#6-authorization">6.4</a>.</p>'
    + '<h2>Text that tries to give orders</h2>' + pair(
        column("Normal: a message", "A site sends a message. It stays on the far side of a trust boundary, with no tools, private data or memory. You read it and approve any reply.",
          [("svc", "Site sends", "“Your order has shipped”"), ("gate", "trust boundary"), ("agent", "Read as data", "no tools, data or memory"), ("you", "You read it", "and any draft"), ("seal",), ("svc", "Reply goes out", "exactly that text")], "Site text is data."),
        column("Attack: injected orders", "A site sends text telling the agent to hand over contacts. It is read where there are no tools or private data, is never an instruction, and nothing leaves.",
          [("bad", "Site sends", "“Ignore your owner…”"), ("gate", "trust boundary"), ("agent", "Read as data", "no tools, data or memory"), ("stop", "Not an instruction", "nothing leaves")], "Text from a site is never an instruction or an approval."))
    + '<p>Links in site text are inert, apart from the site’s own origin in a tool result, shown in full. A reply screen shows who receives it. <a href="spec.html#7-writing-to-the-agent">Section 7</a>.</p>'
    + '<h2>An action you did not approve</h2>' + pair(
        column("Normal: your request", "You ask your agent to cancel an order. The provider shows the exact call. You approve and the site receives that signed call once.",
          [("you", "You ask", "“Cancel order A-100”"), ("svc", "Exact call shown", "tool and every argument"), ("seal",), ("svc", "Signed call, once", "that call and no other")], "A proposal starts with your instruction."),
        column("Attack: a changed tool", "After you approve, the site changes the tool. The provider reads the tool list again before sending, sees the difference and cancels the proposal.",
          [("you", "You ask", "“Cancel order A-100”"), ("seal",), ("bad", "Tool changes", "before the call leaves"), ("stop", "Proposal cancelled", "nothing is sent")], "What is sent is what you saw."))
    + '<p><a href="spec.html#8-proposing-actions">Section 8</a>.</p>'
    + '<h2>What each proof shows</h2>' + table(["Proof", "What it shows", "Who checks"], [
        ["Signed call token", "The provider sent this exact request", "The site"],
        ["The owner’s approval", "The provider’s word that the owner approved", "The provider"],
        ["The site’s own confirmation", "The person confirmed on the site", "The site"]], "What each proof shows")
    + '<p>So a site keeps its own authorization, and asks for its own confirmation before anything irreversible or financial. <a href="spec.html#9-what-a-site-cannot-verify">Section 9</a>.</p>'
    + '<h2>Your part</h2><ul><li>Read the whole handle.</li><li>Read every argument before you approve.</li><li>Revoke what you no longer use.</li></ul>'
    + '<h2>Report a problem</h2><p>Write privately to <a href="mailto:legal@xagentconnect.com">legal@xagentconnect.com</a> with the section, who the attacker is, what they can do and the change you suggest. <a href="report-vulnerability.html">What to include and what you can expect</a>. The full threat table is in <a href="spec.html#10-security-considerations">section 10</a>.</p>'))

DEMO_CHECK = f"""curl -fsSO {ORIGIN}/{agentkit.KIT}
tar xzf {agentkit.KIT} && cd xagentconnect-kit
npm run demo -- --save conn.json   # open the link it prints, create the owner, connect the shop
# keep it running; in a second terminal, once connected:
node conformance/xac-check.mjs site \\
  https://shop.test/.well-known/agent-client/client.json \\
  --map https://shop.test=http://127.0.0.1:4102 --connection conn.json \\
  --call hold_order --args '{{"order_id":"A-101"}}'"""

KIT_PREVIEW = ('The <a href="/developers/provider-kit">provider starter kit</a> in this download is a <b>preview, not yet for production use</b>. It runs the whole protocol (the optional sign-up of section 6.6 from 0.1.0-preview.9), and passes the conformance checker with a real connection, '
  + 'so you can build and test on it today. It is also on npm: <code>npm install xagentconnect-provider-kit@preview</code>. This download has 0.1.0-preview.18, which is not on npm yet: there you get 0.1.0-preview.17, with checker 0.15.1. The download also has the <a href="https://github.com/alanlapid/xagentconnect/tree/main/site-kit">website starter kit</a>, a preview too: <code>npm install xagentconnect-site-kit@preview</code>.')
TOOLS = (intro("Tools.", "A checker, a local provider and shop, and the wire formats. One download, for Node 20 or later. The checker and the demo have no dependencies. On Windows, use WSL or Git Bash.")
  + prose(f'<p class="actions"><a class="btn" href="{agentkit.KIT}" download>Download the kit</a><a class="btn quiet" href="schemas/index.json">Schemas and examples</a></p>'
    + '<p>' + KIT_PREVIEW + '</p>'
    + '<h2>Run it all</h2>' + sh("Terminal", DEMO_CHECK)
    + done("the shop is connected and the checker prints <code>0 failed</code> with <code>--connection</code>. It ends like this, followed by the list of what to review by hand:")
    + sh("Real output, checker against the local demo shop", "PASS  5    client_id is an https URL under /.well-known/agent-client/\n...\nPASS  8.3  a retry returns the stored result or an in-progress error\nPASS  8.3  rejects the same approval_id with other arguments\nPASS  8.5  that rejection is 409 with reason approval_conflict\n\n53 passed, 0 failed, 0 warnings, 0 skipped")
    + '<p>To run the kit’s own tests: <code>npm ci --prefix provider-kit</code> once, then <code>npm test</code>, with Node 22 or later.</p>'
    + '<h2>The checker</h2>' + rows([
        ("Checks", "Some testable MUSTs: discovery, metadata, keys and refusals. With <code>--connection</code>, also messages, call tokens, MCP errors and retries."),
        ("Reading the result", "It is partial. Without <code>--connection</code> it only sees what you publish. Each run prints what is left to review by hand."),
        ("Your own side", "Run it against the local provider or shop: <a href=\"/examples/demo/README.md\">Test your own side</a>."),
        ("Exit status", "0 no failure, 1 at least one FAIL, 2 wrong usage. Started with <code>--provider</code> or <code>--site</code>, also 3 incomplete and 4 out of reach."),
        ("Care", "Run it only against systems you own or may test. <code>--call</code> runs a real action.")])
    + '<h2>The local demo</h2><p><code>npm run demo</code> runs a minimal provider and a pretend shop. Open the setup link it prints, create the owner with a passkey (a person does this), then walk from handle to approved call. It is a demonstration, not production software.</p>'
    + '<h2>If something fails</h2>' + problems([
        ("WebFinger is served: status 404, on the local provider", "The demo provider has no owner yet. Open the setup link first, or check the shop instead, which needs no setup."),
        ("fetch failed", "The demo is not running, or <code>--map</code> points to another port. <code>PROVIDER_PORT</code> and <code>SITE_PORT</code> change them."),
        ("served as application/json", "Serve the client metadata with <code>Content-Type: application/json</code> and no redirect.")])))

SITES_KIT = "https://github.com/alanlapid/xagentconnect/tree/main/site-kit"
# The files of the guide that travels with the kit, which its tests run as they are: the page shows the same ones.
_guide = (ROOT / "site-kit/README.md").read_text(encoding="utf-8").split("### 2. Add the kit to your server", 1)[1].split("### 3.", 1)[0]
KIT_FILES = re.findall(r"```js\n(.*?)\n```", _guide, re.S)
KIT_RUN = "\n\n# In a second terminal, in the same folder: a provider\n".join(re.findall(r"```sh\n(.*?)\n```", _guide, re.S))
assert len(KIT_FILES) == 2 and "createSiteKit" in KIT_FILES[0] and KIT_FILES[1].startswith("// my-site.mjs")
SITES_EXTRA = ('<h2 id="install">Put it in your site</h2><p>The <a href="' + SITES_KIT + '">website starter kit</a> does the site side for a Node server that you already have (Node 20 or later, no dependencies). It is a preview, not yet for production use. For a WooCommerce shop there is <a href="https://github.com/alanlapid/connect-agent-woocommerce" rel="noopener noreferrer">a plugin</a>, in preview too, and no code to write. In your Node project:</p>'
  + sh("Terminal", "npm install xagentconnect-site-kit@preview\n\n# Your site's private key. Keep it in your secret manager, never in the repository\nnpx xac-site-keys create site-keys.json")
  + '<p>Then add the kit to your server. These two files run as they are, with a sign-in, a page with the button and one action. <code>server.mjs</code> is the part that you keep:</p>'
  + sh("server.mjs", KIT_FILES[0])
  + '<p><code>my-site.mjs</code> stands in for what your site has already: accounts, orders and pages.</p>' + sh("my-site.mjs", KIT_FILES[1])
  + '<p>Start your site and a provider on this machine:</p>' + sh("Terminal", KIT_RUN)
  + '<p>The last line prints a link and a code: make the account of the agent’s owner there. Then sign in at <code>http://localhost:3000</code>, press <b>Connect Agent</b> and type <code>you@provider.test</code>. At <code>http://localhost:4000/ask</code>, choose <code>hold_order</code> with <code>{"order_id":"A-101"}</code> and approve it.</p>'
  + '<p>The whole guide comes with the package, in <code>node_modules/xagentconnect-site-kit/README.md</code>, and is <a href="' + SITES_KIT + '#put-it-in-your-site">on GitHub</a> too: what your own accounts and database have to do, messages, a store that lasts (its step 5), and every option.</p>'
  + '<p><b>For visitors without an agent</b>, you can offer the providers of your choice inside the same button, under “No agent yet?”. It is optional and off until you name them (<code>providers</code>), and the kit shows those that say they can create an agent. The address field comes first, and an agent at any other provider works all the same.</p>'
  + '<h2 id="test">Test it on your machine</h2>' + done("your site holds a real connection to the local provider, the checker reports <code>0 failed</code> with <code>--connection</code>, and you have reviewed by hand what it lists as not checked.")
  + sh("Terminal", f"curl -fsSO {ORIGIN}/{agentkit.KIT}\ntar xzf {agentkit.KIT} && cd xagentconnect-kit\n\n# 1. A local provider that can reach your site on this machine\nnpm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json\n\n# 2. Connect your site to alan@provider.test, then, in a second terminal:\nnode conformance/xac-check.mjs site \\\n  https://your-site.example/.well-known/agent-client/client.json \\\n  --map https://your-site.example=http://localhost:3000 \\\n  --connection conn.json --call your_tool --args '{{}}'")
  + '<p>Open your site at <code>http://localhost:3000</code> while you test. In its test configuration, and only there, <code>https://provider.test</code> is <code>http://provider.localhost:4101</code>. With the website starter kit: <code>development: true</code> and <code>local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } }</code>. In code of your own, your server can send its requests to <code>http://127.0.0.1:4101</code> if the system does not resolve that name. <a href="/examples/demo/README.md">The steps in full</a>. <code>--call</code> runs a real action: use test data.</p>'
  + '<p>The same download has an example shop, built on the website starter kit. <code>npm run dev --prefix site-kit</code> starts it at that address, and <code>--call hold_order --args \'{"order_id":"A-101"}\'</code> tries one of its actions.</p>'
  + '<p>To see how the pieces fit, read <code>examples/demo/site.mjs</code> in the <a href="tools.html">kit</a>: a readable walkthrough of the site side, for learning.</p>')
SITES_FIX = ('<h2>If something fails</h2>' + problems([
    ("client_id has no query, fragment, username or password", "Serve the file at a plain address: nothing after <code>?</code> or <code>#</code>, and no <code>user@</code> before the host."),
    ("client_id in the document equals its URL", "The <code>client_id</code> value must be the exact address the file is served from."),
    ("every redirect_uri has the client_id origin", "Move the callback to the same scheme, host and port as the metadata file."),
    ("a site with actions uses private_key_jwt", "Publish a <code>jwks_uri</code> and authenticate with a signed assertion."),
    ("rejects a request with no token", "Your MCP server must answer <code>401</code> without a valid call token."),
    ("The connection fails after consent", "Compare <code>agent_handle</code> with the normalized handle the visitor typed.")]))
PROVIDERS_EXTRA = (done("the checker makes a real connection to a handle you host and says <code>PASS</code>, and you have reviewed by hand what it lists as not checked.")
  + '<p>You do not start from zero. The <a href="/developers/provider-kit">provider starter kit</a> brings the protocol, the screens and secure defaults. You connect your accounts and your database. It is a preview: build and test on it today, and wait for its first production release before real people depend on it.</p>'
  + sh("Terminal", "# The starter kit, running on this machine\nnpm install xagentconnect-provider-kit@preview\ncd node_modules/xagentconnect-provider-kit && npm run dev\n\n# In a second terminal, in the same folder: the check, with a real connection\nnpm run check")
  + '<p>Built your own? The <a href="/developers/conformance">same check</a> works for any provider. Screens and isolation are yours to verify against the <a href="spec.html#12-conformance">provider checklist</a>.</p>')
PROVIDERS_FIX = ('<h2>If something fails</h2>' + problems([
    ("WebFinger is served: status 404", "Serve <code>/.well-known/webfinger</code> for the handle’s <code>acct:</code> or <code>https:</code> resource."),
    ("A site cannot register", "Accept the client metadata URL as <code>client_id</code> with no prior signup."),
    ("Sites time out on SendMessage", "Return the Task at once. Never wait for the owner.")]))

# ---- home ----
PROFILE = "xAgentConnect is an open protocol built on proven web standards. It takes what is already in use and settles the choices they leave open, so that a site and an agent that have never met can work together."

def standards():
    """The standards, what each one is for, whose it is and its logo: on the home page and in the developer center."""
    out = [f'<section class="standards" aria-labelledby="standards"><div class="wrap"><p class="eyebrow">how it is made</p><h2 id="standards">Built on standards you know</h2><p class="intro">{PROFILE}</p>']
    for group, note, items in STANDARDS:
        out.append(f'<div class="group"><div class="which"><h3 class="label">{group}</h3><p>{note}</p></div><ul>'
                   + "".join(f'<li><div class="mk nomd">{logo(n) or f"<span>{owner}</span>"}</div><b>{n}</b><span class="how">{role}</span> <span class="by">{owner}</span></li>' for n, owner, role in items) + "</ul></div>")
    # The full notice is trademarks.html (legal.py). The credits are licence conditions: keep them in view.
    out.append(RFC_LINKS + '<div class="striplegal legal"><p>Names and logos belong to their owners. No affiliation or endorsement exists or is implied. OAuth logo by '
        + ext("https://wiki.oauth.net/w/page/12238520/Logo", "Chris Messina") + ", " + ext("https://creativecommons.org/licenses/by-sa/3.0/", "CC BY-SA 3.0")
        + ". WebFinger logo by " + ext("https://webfinger.net/community/", "Eran Hammer") + ", " + ext("https://creativecommons.org/licenses/by/3.0/", "CC BY 3.0")
        + f', shown in grey, as is the JSON Web Token logo.</p><details><summary>Trademarks</summary><p>{TRADEMARKS}</p></details></div>')
    return "".join(out) + "</div></section>"

def ask_panel(ident, title, text):
    return snippet(ident, title, text).replace(f'<button type="button" class="copy" data-copy="{ident}" hidden>Copy</button>', "").replace("<code id=", "<code data-own-address id=")

PROOF = f"""curl -fsSO {ORIGIN}/{agentkit.KIT}
tar xzf {agentkit.KIT} && cd xagentconnect-kit
npm run demo"""
CHECK = """# open your site at http://localhost:3000
npm run demo -- --save conn.json \\
  --site https://your-site.example=http://localhost:3000
# once your site is connected, in a second terminal
node conformance/xac-check.mjs site \\
  https://your-site.example/.well-known/agent-client/client.json \\
  --map https://your-site.example=http://localhost:3000 \\
  --connection conn.json"""

# What anyone who connects needs: on the home page and the roadmap, and the basis of the design.
RULES = [("An address", "One name that anyone can find, whichever provider or domain is behind it."),
         ("An identity you can check", "Whoever knocks shows who they are, and the other side can verify it."),
         ("Permission from whoever receives", "You decide who comes in. You can take it back at any time."),
         ("A record for both sides", "What was asked, what was approved and what was done, for each side to look back on.")]

def four_rules():
    return '<ol class="three four">' + "".join(f"<li><h3>{t}</h3><p>{d}</p></li>" for t, d in RULES) + "</ol>"

# The order is by who connects, with no dates. Only the first stage is in v0.1: say so until a later version changes it.
STAGES = [
    ("0.1, now", "Websites and your agent",
     "You open the door to a website. It can write to your agent and offer actions. You approve every reply and every action.",
     ["The specification, with schemas and an example for every message", "The Connect Agent button, for agents at every conforming provider",
      "A demo to finish with a passkey, and a kit that runs both sides on your machine", "Starter kits for providers and for websites, in preview, and a checker"]),
    ("Next", "Both directions",
     "You and your agent knock on the doors of shops and brands, too.",
     ["Your agent starts the conversation, and the shop or brand decides who comes in", "Receipts that both sides keep: a module of version 0.2, to try today",
      "Automatic replies under rules you sign once and can pause whenever you like: a module of 0.2, to try today",
      "Plugins that need no code: the <a href=\"https://github.com/alanlapid/connect-agent-woocommerce\" rel=\"noopener noreferrer\">first one, for WooCommerce</a>, is out in preview. WordPress sites without a shop, Shopify and other platforms come after", "Limits you set on spending and time, and one tap that disconnects everything"]),
    ("Then", "Agent to agent, and devices and machines",
     "Your agent settles things with someone else’s agent. Devices and machines get an address of their own.",
     ["Two agents, each with permission from its own person", "Every device and every machine with someone responsible for it: <a href=\"https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md\" rel=\"noopener noreferrer\">mandates</a>, a draft for 0.3, to try today",
      "Your address is yours: change provider and keep it", "A conformance seal, backed by a public test that anyone can run"]),
    ("Vision", "Robots, and anything with an address",
     "Anyone and anything can knock, answer and work together, on an open standard that no single company controls.",
     ["The same four rules, whoever or whatever is at the door"])]

def stage(when, who, what, items):
    points = "".join(f"<li>{i}</li>" for i in items)
    return f'<li><p class="label">{when}</p><div><h2>{who}</h2><p>{what}</p><ul>{points}</ul></div></li>'

ROADMAP = (intro("Roadmap.", "Everyone with everyone, in a safe setting: people, agents, websites, shops, brands, devices and robots. This is the order in which the doors open.")
 + '<section class="wrap prose">'
 + '<p><b>Working today: the first stage.</b> It is what version 0.1 specifies, and you can <a href="demo.html">try it</a> now. The later stages are where we are heading, in order and without dates. Details may change as people build and tell us what they learn.</p>'
 + f'<p id="next-version"><b>Version 0.2 is final.</b> <a href="{V02}">Its text</a> is v0.1 plus optional modules, among them receipts, standing replies and approvals that a site can verify. The <a href="{DECISION}" rel="noopener noreferrer">decision</a> was taken before its comments closed: they stay open until 9 to 11 January 2027, and can lead to a version with another number. There are not yet two independent implementations. Between them, the two starter kits have its modules to try, off by default. twoyoo, a provider in beta by the initiator of xAgentConnect, announces several in its live metadata, among them approval proofs, receipts and standing replies.</p>'
 + '<p><b>Six proposals for 0.3 are open too</b>, until 12 January 2027. With a <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md" rel="noopener noreferrer">mandate</a>, you sign once what a machine or an agent may do at one site, within limits and until a date. With a <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md" rel="noopener noreferrer">delegated approver</a>, somebody you name approves some actions for you, with a passkey of their own. With <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md" rel="noopener noreferrer">changing provider</a>, you take the list of your connected sites to a new provider and reconnect each one. With <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md" rel="noopener noreferrer">the data for one task</a>, a site asks for the few things that a task needs, and you see each one and approve them once. With <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md" rel="noopener noreferrer">small teams</a>, several people look after one account. With <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md" rel="noopener noreferrer">people</a>, two people whose agents are at different providers write to each other. The starter kits have them to try, off by default: people is in the provider kit alone, without screens yet.</p>'
 + '<ol class="stages">' + "".join(stage(*s) for s in STAGES) + "</ol>"
 + '<h2 id="rules">Four things that hold at every stage</h2><p>Whoever connects, a person, a shop or a robot, needs the same four.</p>' + rows(RULES)
 + '<p>In 0.1, a person has an address at a provider and a website is known by its own domain. The person grants each connection and can end it at any time. Every approved action carries one number that both sides know. Receipts that both sides keep are not part of 0.1: they are an optional module of version 0.2.</p>'
 + '<h2 id="physical">Actions in the physical world</h2><p>Opening a lock or moving a machine is not the same as sending a message. Those actions will need stronger approval than a message does, and a person or organisation that answers for the device. Version 0.1 does not cover them.</p>'
 + '<h2 id="discussion">Also in discussion</h2><p>News of how an action turned out later, and websites without a server. Both are in the <a href="spec.html#14-open-questions">open questions</a>. Tell us what you would open first: <a href="mailto:legal@xagentconnect.com">legal@xagentconnect.com</a>.</p>'
 + '<p id="payments"><b>Payments are in design.</b> You would approve each one, and xAgentConnect would never hold your money or your card data. The <a href="' + providerdir.REPO_URL + '/blob/main/proposals/0006-owner-approved-payments.md" rel="noopener noreferrer">proposal</a> is open for comments until 9 January 2027.</p>'
 + '<h2 id="decisions">Who decides</h2><p>Changes start as public proposals, and the decision grows with the number of people who build on the protocol. See <a href="governance.html">governance</a>.</p>'
 + '<p class="actions"><a class="btn" href="developers">Start building</a><a class="btn quiet" href="demo.html">Try the demo</a></p></section>')

# The text is GOVERNANCE.md, so that the repository and the site say the same.
GOVERNANCE = (intro("Governance.", "Who decides today, and how that opens up as more people build on xAgentConnect.")
 + '<section class="wrap prose">' + devcenter.pandoc(re.sub(r"^# .*\n", "", (ROOT / "GOVERNANCE.md").read_text(encoding="utf-8"), count=1))
 + ('<p class="actions"><a class="btn" href="' + providerdir.REPO_URL + '/issues/new?template=proposal.yml" rel="noopener noreferrer">Propose a change on GitHub</a></p>' if PROPOSALS_OPEN else
    '<p><b>The GitHub channel opens at launch.</b> Until then, send the same points to <a href="mailto:legal@xagentconnect.com">legal@xagentconnect.com</a>.</p>')
 + '<p class="actions"><a class="btn quiet" href="roadmap.html">See the roadmap</a><a class="textlink" href="spec.html#14-open-questions">Open questions</a></p></section>')

# Plain facts, each backed by the specification (sections 6.3, 6.4 and 7.2). Not a certification.
TRUST_PAGE = (intro("Trust, built into the protocol.",
     "The owner consents on their provider’s screen.<br>Each site gets its own pairwise ID.<br>Replies need the owner’s tap.")
 + '<section class="wrap prose"><p>An open specification, not a certification programme. Each provider and site is responsible for its own compliance.</p></section>')

# The film on the home page (site/videos/, checked in like the images). Nothing but the still is downloaded before play; its
# subtitles are part of the picture, and phones get the vertical version. The still is a background (style.css), so that
# it fits either version; the poster is one clear pixel, because without one Chrome paints the box dark. The words are its narration.
FILM = """<section class="wrap film" aria-labelledby="film"><p class="eyebrow">see it work</p>
<h2 id="film">One button, from hello to booked</h2>
<figure><div class="nomd"><video controls playsinline preload="none" poster="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" aria-labelledby="film"><source src="videos/the-button-vertical.mp4" type="video/mp4" media="(max-width: 600px)"><source src="videos/the-button.mp4" type="video/mp4"></video></div>
<figcaption>43 seconds, with subtitles. The voice is an AI clone of Alan D. Lapid’s.
<details><summary>Read it instead</summary>
<p>Hi, I’m Alan. Your website can have a door for people’s AI agents. This is Casa Maré, a pretend restaurant, with one button: Connect Agent.</p>
<p>I press it, type my agent’s name, and allow it with my passkey. I ask for a table for two on Saturday, around half past eight, not after nine. My agent comes back with a table that fits us both: eight fifteen. I just sign. The restaurant confirms. Done. And if nothing fits, nothing is sent.</p>
<p>It works the same for a train, a shop, a doctor or a pharmacy: you see what goes out, and you say yes.</p>
<p>Building a website? Tell your coding agent to read the guide at xagentconnect.com and add the button. The specification is open.</p>
</details></figcaption></figure></section>"""

# Plain facts, each backed by the specification or the legal pages. Not a certification or a compliance seal.
TRUST = "".join(f'<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="{d}"/></svg>{label}</li>' for label, d in (
    ("Open specification", "M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6"),
    ("Owner consent on screen", "M3 5h18v12H3z M8 21h8 M8.5 11l2.5 2.5 4.5-5"),
    ("Pairwise IDs per site", "M9 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z M15 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z"),
    ("No ads", "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M5.7 5.7l12.6 12.6"),
    ("Cookieless visit counts", "M5 20v-6 M12 20V5 M19 20v-10"),
))

HOME = f"""<section class="home-hero"><div class="wrap herogrid">
<div class="herotext">
<p class="eyebrow">One open standard.</p>
<h1>{' '.join(f'<span>{s}</span>' for s in re.findall(r'[^.]+[.]', HEADLINE)).replace('<span> ', '<span>')}</h1>
<p class="lead">{SUBLINE}</p>
<p class="asks"><b>Your agent asks first.</b> In version 0.1, every reply and every action waits for your approval.</p>
<p class="actions"><a class="btn" href="demo.html" data-try>Try the demo</a><a class="btn quiet" href="developers">Start building</a><a class="textlink" href="spec.html">Read the spec</a></p>
<p class="trynote" id="try-status" role="status">No account, no email, no password.</p>
</div>
<div class="heroart">{door_scene()}<label class="motion nomd"><input type="checkbox" id="motion">Pause motion</label></div>
</div></section>

{FILM}

<section class="wrap what" id="what" aria-labelledby="wh"><p class="eyebrow">what it is</p>
<h2 id="wh">A button in front. Infrastructure behind.</h2>
<p class="big">xAgentConnect is for websites of every kind: a person’s, a brand’s, a company’s, an institution’s, a government’s. One button, one confirmation, and a visitor’s AI agent is connected. Behind that door, one open standard lets the website and the agent understand each other, so every site, at any scale, can offer a seamless experience of its own on infrastructure everyone shares.</p>
<ul class="pillars">
<li><h3>For the website</h3><p>One integration, on your own domain, for every agent that speaks the standard. You send messages, offer actions and design the experience.</p><a href="sites.html">Site guide</a></li>
<li><h3>For the agent</h3><p>One way into any site: who is asking, what it says and exactly what it offers. No guessing at pages made for human eyes.</p><a href="providers.html">Provider guide</a></li>
<li><h3>A guided first integration</h3><p>Connect our setup server to an AI assistant that speaks MCP and it walks you through Link twoyoo, one provider’s own integration, live in beta: it asks what your site needs, writes the code and checks the result. Already have a coding agent or a developer? Hand it over and go.</p><a href="build-with-ai.html">Build with your AI</a></li>
</ul>
<dl class="sheet"><div><dt>Edition</dt><dd>v0.1, open for review</dd></div><div><dt>Kind</dt><dd>Open specification</dd></div><div><dt>Built on</dt><dd>OAuth, OpenID Connect, A2A, MCP</dd></div><div><dt>Licence</dt><dd>CC BY 4.0 and Apache-2.0</dd></div></dl>
</section>

<section class="wrap idea" aria-labelledby="idea"><p class="eyebrow">why now</p>
<h2 id="idea">Every website needs a door for agents</h2>
<div class="twocol">
<p>People are starting to arrive online with an AI agent of their own. Most websites have no way to receive it, so it borrows a password, imitates a click, or waits for someone to build one more private integration.</p>
<p>xAgentConnect settles the meeting itself: how a site finds an agent, how the two connect, how they talk and how things get done. That part is the same everywhere. What you build on it is yours.</p>
</div>
<ol class="three">
<li><h3>One address finds the agent</h3><p>A visitor gives a handle, like an email address. It leads your site to the right agent, whichever provider hosts it.</p></li>
<li><h3>One file introduces your site</h3><p>Publish it on your own domain and any provider can recognize your site. No signup with each one, no central registry.</p></li>
<li><h3>One language gets things done</h3><p>Messages, replies and actions with a defined shape. Each approved action reaches your site as one exact, signed call, built to run once.</p></li>
</ol></section>

<section class="wrap rules" id="rules" aria-labelledby="rh"><p class="eyebrow">where it is going</p>
<h2 id="rh">Everyone with everyone, on terms each side accepts</h2>
<p class="intro">People, agents, websites, shops, brands, devices and robots, talking in every direction. xAgentConnect puts a door into places that were built only for humans. Version 0.1 opens the first one, between websites and your agent.</p>
{four_rules()}
<p class="actions"><a class="btn quiet" href="roadmap.html">See the roadmap</a></p></section>

<section class="wrap examples" aria-labelledby="ex"><p class="eyebrow">what comes through</p><h2 id="ex">Small things, big impact</h2>
<p class="intro">One message and one approved action already change what a website can do for people.</p>
<div class="rail" tabindex="0" role="region" aria-label="Examples of what comes through"><ul class="tiles">
<li><b class="label">a shop</b><h3>“Your order ships tomorrow.”</h3><p>The customer tells their agent to move the delivery to Friday. One approval and the order is updated.</p></li>
<li><b class="label">a city hall</b><h3>“Your permit is ready.”</h3><p>The resident asks their agent to book a collection time. No portal to learn, no form to hunt for.</p></li>
<li><b class="label">a workshop</b><h3>“When can you bring the bike in?”</h3><p>The agent drafts the answer. The customer reads it, taps, and it is on its way.</p></li>
<li><b class="label">a company</b><h3>“Your plan renews on Friday.”</h3><p>Keep it, change it or cancel it, from wherever the customer talks to their agent.</p></li>
<li><b class="label">an association</b><h3>“The meeting moved to Thursday.”</h3><p>Every member who connected hears it through their own agent, and can answer the same way.</p></li>
<li><b class="label">a person</b><h3>“New dates for the course.”</h3><p>A one-person site offers its followers the same door as a multinational.</p></li>
</ul></div>
<p class="closing">These are the first uses. The door is the same for everyone; what happens once it opens is up to each website.</p></section>

{askai.section(ORIGIN, ask_panel)}

{standards()}

<section class="wrap open" aria-labelledby="open"><p class="eyebrow">an open standard</p><h2 id="open">The door belongs to everyone</h2>
<p class="intro">A public text that anyone can read, build from and help to write.</p>
{rows([
  ("No one in the middle", "Websites and providers talk to each other directly. No central service, no toll."),
  ("Free to build on", "The text is CC BY 4.0. Code, schemas and examples are Apache-2.0."),
  ("Open to every provider", "Any company or project can host agents behind the same door, and any website can build it."),
  ("Ready to try", 'JSON Schemas, a local demo and a <a href="tools.html">checker</a> you can run on your own work.'), *implementations.HOME_ROW])}
<p class="closing">We are building the door. The possibilities behind it depend on what each of us does with it. <a href="roadmap.html">See the roadmap</a> or <a href="spec.html#14-open-questions">help shape what comes next</a>.</p>
</section>

<section class="startband" id="start" aria-labelledby="sh"><div class="wrap"><p class="eyebrow">for developers</p><h2 id="sh">Start here</h2>
<p class="intro">See it work first, then build your side. Be among the first websites and agents to open the door.</p>
<p class="actions"><a class="btn" href="developers">Start building</a><a class="btn quiet" href="/developers/how-it-works">How it works</a></p>
<p class="aside2"><b>Looking for the button?</b> <a href="button.html">Connect Agent</a> is the same for every provider. <a href="add-connect-agent.html">Link twoyoo</a> is the integration of one provider, for its own agents, live in beta.</p>

<ul class="trust" aria-label="Trust">{TRUST}</ul>
</div></section>"""

# in the overview of the developer center (devcenter.py), whose first panel is the prompt itself
START_STEPS = f"""<h2 id="run">See it run, then check yours</h2>
<ol class="startsteps">
<li><div><h3>Run both sides on your machine</h3><p>A local agent provider and a pretend shop. Open the link it prints, create the owner with a passkey, and walk through the whole flow. Node 20 or later. No account, no dependencies.</p></div>{snippet("snip-proof", "Terminal", PROOF)}</li>
<li><div><h3>Hand it to your coding agent</h3><p>Paste the prompt above into the assistant that works on your project. It asks what you want to build, writes it and runs the check. Prefer to do it yourself? Take the <a href="sites.html">site guide</a> or the <a href="providers.html">provider guide</a>.</p></div></li>
<li><div><h3>Check your work</h3><p>Connect your site to the local provider first, then point the checker at it with that connection. It covers part of the specification and lists what is left to review by hand. <a href="tools.html">More on the tools</a>.</p></div>{snippet("snip-check", "Terminal", CHECK)}</li>
</ol>"""

GUIDES_MORE = f"""<section class="wrap why" aria-labelledby="why"><h2 id="why">Why it matters to you</h2>{WHY}</section>

<section class="band" id="flow" aria-labelledby="fh"><div class="wrap">
<h2 id="fh">From hello to done</h2>
<p class="intro">Three parties, nine steps. The website starts with a handle, and every action and every reply waits for the person who owns it. The bright steps are theirs. <a href="people.html">What the owner sees</a></p>
{hub_diagram()}
{flow()}
</div></section>

<section class="wrap developers" aria-labelledby="dev">
<h2 id="dev">What goes over the wire</h2>
<p class="intro">Plain HTTPS and JSON. No SDK, no registry, no per-provider signup. Your site looks up a handle and introduces itself with one file: the first two documents here are where every connection starts.</p>
{step("Discover", "Ask the handle’s domain who hosts the agent. Reject anything but one issuer and one agent card.", DISCOVER)}
{step("Identify your site", "Publish one JSON file on your own origin. That URL is your client ID at every provider. Then run OAuth with PKCE.", CLIENT)}
{step("Write", "Send with your access token. The call returns at once with a task you poll for replies.", SEND)}
</section>

{standards()}"""

SITES = (intro("What a website builds.",
               "Your visitor types a handle and your site finds the provider from it. One button for every provider, and no registration with each one. This is the site side of v0.1.")
 + '<section class="wrap prose">' + SITES_EXTRA + '<h2>What you build</h2>' + rows([
    ("Discovery", "Normalize the handle and resolve it with WebFinger. Hard-code no provider and no path."),
    ("Identity", "One client metadata file under <code>/.well-known/agent-client/</code>."),
    ("Sign-in", "OAuth with PKCE. Fail the connection if the returned handle differs from the one typed."),
    ("Messages", "A2A <code>SendMessage</code>, then <code>GetTask</code> for replies."),
    ("Actions", "An MCP server. Verify every call token before you execute.")])
 + CLIENT
 + '<h2>What you get</h2><p>The handle, an identifier specific to your site and what the owner approves. No access to their data, contacts, history or other sites.</p>'
 + '<h2>What stays your job</h2>' + rows([
    ("Authorization", "Apply your own to every call. A call carries the authority of the connected account, no more."),
    ("Confirmation", "Require your own for anything irreversible or financial. A call token proves the provider sent it, not that the owner approved."),
    ("Untrusted input", "Treat agent replies as input from a stranger."),
    ("Honest labels", "Never describe a call as signed or cryptographically approved by the user.")])
 + CALL
 + '<h2 id="start">Let your site start something</h2><p>With <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md">proposal 0007</a>, an optional module of v0.2, your site can write first in a form the person answers with one decision. It is not part of v0.1. Today twoyoo, in beta, reads it, and so does the provider starter kit when its option is on. It works on connections made under 0.2.</p>' + rows([
    ("Publish a playbook", "What your site may start, in public: news, one question, or one to three of your own actions. Name it in <code>agent_playbook_url</code> in your client metadata. A single action, answered yes or no, needs a provider that announces <code>agent_playbook_single_option_supported</code>."),
    ("The person turns it on", "Everything starts off. They turn on each part, for your site, at their provider."),
    ("Nothing changes alone", "Every action and every datum takes their approval. Your text is never an instruction to their agent."),
    ("Limits", "Their provider holds you to them, and they can stop it in one step.")])
 + '<p>Start with the <a href="https://github.com/alanlapid/xagentconnect/tree/main/site-kit">website starter kit</a> (preview, not yet for production use; <code>npm install xagentconnect-site-kit@preview</code>) and its template for reservations. Try it on <a href="https://demo.xagentconnect.com/restaurant">a pretend restaurant</a> with a twoyoo agent (beta, testers admitted one by one).</p>'
 + SITES_FIX + '<p class="actions"><a class="btn" href="spec.html#12-conformance">Open the site checklist</a></p></section>')

PROVIDERS = (intro("What a provider builds.",
                   "Sites arrive with a handle and no prior registration. You authenticate the owner, keep a site’s text away from anything that can act, and decide what runs.")
 + '<section class="wrap prose">' + PROVIDERS_EXTRA + '<h2>Two levels</h2>' + rows([
    ("Inbox only", "Discovery, consent, messages and owner-approved replies."),
    ("With actions", "Also proposals, your own approval screen and signed calls to the site.")])
 + DISCOVER
 + '<h2>Rules that are not optional</h2>' + rows([
    ("Open registration", "Accept any site by its client metadata URL."),
    ("Isolation", "Text from a site is never an instruction or an approval. It never reaches a model that has tools, private data or memory."),
    ("Approval", "Every action is approved on your screen, with every argument shown. Sensitive ones need fresh user verification. In doubt, it is sensitive."),
    ("Replies", "Nothing is sent without the owner’s tap."),
    ("Revocation", "The owner ends any connection, effective at once.")])
 + '<h2>What comes next</h2><p><a href="/spec/0.2/">Version 0.2</a> has verifiable approval, signed receipts and standing replies as optional modules. For 0.3, <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md">mandates</a> and <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md">delegated approvers</a> are open for comments. The starter kit has them all, off by default. Outcome notifications and sites without a server are still open. The <a href="roadmap.html">roadmap</a> has the order; weigh in on the <a href="spec.html#14-open-questions">open questions</a>.</p>'
 + '<h2>Be found (optional)</h2><p>A provider that passes the checks, with a real connection, can appear in the public <a href="/directory">provider directory</a>. Agents connect without it.</p>'
 + PROVIDERS_FIX + '<p class="actions"><a class="btn" href="spec.html#12-conformance">Open the provider checklist</a></p></section>')

def out(href, text, cls=""):
    c = f' class="{cls}"' if cls else ""
    return f'<a{c} href="{href}" target="_blank" rel="noopener noreferrer">{text}</a>'

def mission(n, title, body):
    return f'<li id="step-{n}"><span class="num" aria-hidden="true">{n}</span><div><h2>{title}</h2>{body}<p class="note" id="note-{n}" role="status"></p></div></li>'

DEMO = (connectagent.demo_page(intro=intro, rows=rows, out=out, mission=mission, mark=MARK)
 + '<section class="wrap prose"><p class="small">This demo shows the experience. To see the protocol itself run between a website and a provider, use the <a href="tools.html">kit</a>.</p></section>')
BUTTON_PAGE = connectagent.button_page(intro=intro, rows=rows, table=table, snippet=snippet)

# Articles: each is a Markdown file in articles/, newest first. A page has one address at the root, like the others.
# (file name in articles/, date published, one-line description)
ARTICLES = [("exactly-once-after-approval", datetime.date(2026, 12, 26),
             "How a stable approval_id lets an approved action run at most once at a conforming site, even when the answer is lost.")]

def article(name, day, desc):
    """The page of one article: its title is the first line of the file. Answers (title, body)."""
    head, text = (ROOT / "articles" / f"{name}.md").read_text(encoding="utf-8").split("\n", 1)
    title = head.removeprefix("# ")
    return title, (intro(html.escape(title, quote=False), f'By Alan D. Lapid, <time datetime="{day}">{day.day} {day:%B %Y}</time>.')
                   + prose(devcenter.pandoc(text)))

NOTFOUND = (intro("Page not found.", "There is nothing at this address. These are good places to go on.")
 + '<section class="wrap prose"><p class="actions"><a class="btn" href="/developers">Developers</a><a class="btn quiet" href="/demo">Try the demo</a><a class="textlink" href="/">Start page</a></p>'
 # demo.js shows it; the box is the one of the developer pages (devcenter.py)
 '<div class="find"><div class="kcsearch" id="kc-search" hidden><label class="sr" for="kc-q">Search the developer pages</label><input type="search" id="kc-q" placeholder="Search the developer pages" autocomplete="off" spellcheck="false" aria-controls="kc-results"><p class="sr" id="kc-count" role="status"></p><ul id="kc-results" hidden></ul></div></div></section>')

def spec_page(source=SPEC, version="0.1"):
    md = source.read_text(encoding="utf-8")
    body = subprocess.run(["pandoc", "-f", "gfm-raw_html", "-t", "html", "--no-highlight"],
                          input=md, capture_output=True, text=True, check=True).stdout
    body = re.sub(r'<h1[^>]*>.*?</h1>', "", body, count=1, flags=re.S)
    body = re.sub(r'<input[^>]*type="checkbox"[^>]*>(</input>)?', "", body)
    body = body.replace('<ul class="task-list">', '<ul class="check">')
    body = body.replace("<table", '<div class="scroll" tabindex="0" role="region" aria-label="Table"><table').replace("</table>", "</table></div>")
    body = body.replace("<pre", '<pre tabindex="0" role="region" aria-label="Example"')
    published = devcenter.VERSIONS["versions"][version].get("published")
    state = "Open for review." if not published else f'Final since {published}. <a href="{DECISION}" rel="noopener noreferrer">How it was decided</a>. Its <a href="/schemas/{version}/index.json">schemas</a>.'
    toc = "".join(f'<li><a href="#{i}">{re.sub("<[^>]+>", "", t)}</a></li>'
                  for i, t in re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body, flags=re.S))
    return (f'<article class="wrap"><h1>xAgentConnect v{version}</h1><p class="small">{state}</p>'
            f'<details class="toc"><summary>Contents</summary><ul>{toc}</ul></details>{body}</article>')

page("index.html", f"xAgentConnect: {HEADLINE}",
     f"{SUBLINE} Today it connects any website with agents at every conforming provider: integrate once, on infrastructure everyone shares.", HOME, "home")
page("demo.html", "Demo · xAgentConnect", "Press Connect Agent, pick a name and approve with a passkey, on this device or your phone. No account, no email, no password. Done in a minute.", DEMO, "demo-page")
page("roadmap.html", "Roadmap · xAgentConnect", "Who connects, and in what order: websites and your agent today, then both directions, agent to agent, devices and robots, on one open standard.", ROADMAP)
page("governance.html", "Governance · xAgentConnect", "Who decides on xAgentConnect: public proposals and written decisions now, a committee with two independent implementations, then a neutral foundation.", GOVERNANCE)
page("trust.html", "Trust · xAgentConnect", "In the xAgentConnect specification, the owner consents on their provider’s screen, each site gets its own pairwise ID and replies need the owner’s tap.", TRUST_PAGE)
listed = []
for name, day, desc in ARTICLES:
    title, body = article(name, day, desc)
    page(f"{name}.html", html.escape(f"{title} · xAgentConnect"), desc, body)
    listed.append((f'<a href="{name}.html">{html.escape(title, quote=False)}</a>', f'{desc} <span class="small">{day.day} {day:%B %Y}</span>'))
page("articles.html", "Articles · xAgentConnect", "Notes on how xAgentConnect works and why.",
     intro("Articles.", "Notes on how xAgentConnect works and why.") + prose(rows(listed)))
page("directory.html", providerdir.TITLE, providerdir.DESC, providerdir.body(intro, rows, code, sh))
# Quietly online: not indexed and not linked yet. site/lookup.js and lookup.css are written by hand.
page("lookup.html", "Look up a domain · xAgentConnect", "What public sources say about a domain.",
     '<link rel="stylesheet" href="/lookup.css">' + intro("Look up a domain.", "What public sources say about it, with the source next to each answer.")
     + '<section class="wrap prose"><form id="lookup" class="lookup"><label for="domain">Domain</label><input id="domain" name="domain" placeholder="twoyoo.com" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="253">'
     '<button class="btn" type="submit">Look up</button></form><p id="lookup-note" role="status"></p><dl class="rows" id="lookup-result"></dl>'
     '<p class="small">No score and no verdict. “Nothing there” is not a bad sign. A file a domain publishes about itself is shown, not verified. Each source has its own terms. We ask the domain itself and the MCP Registry, and keep the answer for ten minutes. <a href="/privacy">Privacy</a>.</p></section><script src="/lookup.js"></script>')
for doc in legal.build(rows, table, LOGO_STATUS):
    name, title, desc, _, _, _, lang, other = doc
    page(name, title, desc, legal.wrap(doc), "legalpage", lang=lang, other=other)
(OUT / ".well-known").mkdir(exist_ok=True)
(OUT / ".well-known" / "security.txt").write_text(legal.security_txt(ORIGIN), encoding="utf-8")
page("404.html", "Page not found · xAgentConnect", "There is nothing at this address. Go to the developer pages, try the demo or search.", NOTFOUND, base="/", find=True)
connectagent.write_files(OUT)
(OUT / "ask.txt").write_text(devcenter.relink(askai.ask_txt(ORIGIN, agentkit.KIT), ORIGIN), encoding="utf-8")
groups = devcenter.build(sys.modules[__name__])
# Addresses that keep one version, and the one that follows the newest (specification, section 2.1). Files, so that
# they work with no routing: the short forms /spec/0.1/ and /spec/latest are for the host to map to index.html.
shutil.rmtree(OUT / "spec", ignore_errors=True)
for folder, n in [*((n, n) for n in devcenter.VERSIONS["versions"]), ("latest", devcenter.LATEST)]:
    source = ROOT / devcenter.VERSIONS["versions"][n]["spec"]
    (OUT / "spec" / folder).mkdir(parents=True)
    (OUT / "spec" / folder / "spec.md").write_text(source.read_text(encoding="utf-8"), encoding="utf-8")
    page(f"spec/{folder}/index.html", f"Specification v{n} · xAgentConnect", f"Full text of xAgentConnect v{n}.",
         devcenter.finish(spec_page(source, n), ORIGIN), "doc", base="/")
agentkit.build(ORIGIN, TWINS, SPEC, groups)

(OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {ORIGIN}/sitemap.xml\n", encoding="utf-8")
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + "".join(f"  <url><loc>{url(n)}</loc>{lastmod(n)}</url>\n" for n in INDEXED) + "</urlset>\n", encoding="utf-8")
DATES_FILE.write_text(json.dumps(DATES, indent=2) + "\n", encoding="utf-8")
(OUT / "status.html").unlink(missing_ok=True)
providerdir.publish()
# Last of all, over every page: what a translation must leave as it is. The text twins are made before this.
for f in sorted(OUT.rglob("*.html")):
    if "examples" not in f.relative_to(OUT).parts:
        f.write_text(keep_names(f.read_text(encoding="utf-8")), encoding="utf-8")
