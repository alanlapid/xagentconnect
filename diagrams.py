"""Static SVG diagrams, built at build time. No style attributes (CSP): everything is styled by
classes in site/style.css, in light and dark. One vocabulary in every diagram:
person = circle, agent = rounded box, service or website = rectangle, trust boundary = dashed line,
approval = the "You approve" seal, solid arrow = request, dashed arrow = answer, red = attack."""
import html

# The headline of the home page and the line under it: also the page title and the social image (brand/make_social.py).
HEADLINE = "A door where there was none. You hold the key."
SUBLINE = "The open protocol between people, agents and machines."

_count = 0

def _svg(cls, w, h, title, desc, body):
    global _count
    _count += 1
    t, d = f"d{_count}t", f"d{_count}d"
    return (f'<svg class="{cls}" viewBox="0 0 {w} {h}" role="img" aria-labelledby="{t} {d}">'
            f'<title id="{t}">{html.escape(title)}</title><desc id="{d}">{html.escape(desc)}</desc>{body}</svg>')

def figure(caption, svgs, cls=""):
    return f'<figure class="diagram{" " + cls if cls else ""}">{svgs}<figcaption>{caption}</figcaption></figure>'

def text(x, y, s, cls="t", anchor="middle"):
    return f'<text class="{cls}" x="{x}" y="{y}" text-anchor="{anchor}">{html.escape(s)}</text>'

def box(x, y, w, h, kind, title, sub=""):
    """kind: svc (rectangle), agent (rounded), hub, bad, stop."""
    rx = {"agent": 18, "hub": 14}.get(kind, 3)
    cx = x + w / 2
    out = f'<rect class="b {kind}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"/>'
    if sub:
        return out + text(cx, y + h / 2 - 3, title, f"t {kind}") + text(cx, y + h / 2 + 17, sub, f"u {kind}")
    return out + text(cx, y + h / 2 + 5.5, title, f"t {kind}")

def seal(cx, cy):
    """The fixed approval symbol."""
    x = cx - 74
    return (f'<g class="seal"><rect x="{x}" y="{cy - 18}" width="148" height="36" rx="18"/>'
            f'<circle cx="{x + 21}" cy="{cy}" r="10"/><path d="M{x + 16} {cy}l3.5 3.5 6-7"/>'
            f'<text x="{x + 86}" y="{cy + 5.5}" text-anchor="middle">You approve</text></g>')

# The same symbol inline, next to HTML text.
SEAL_ICON = ('<svg class="sealicon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/>'
             '<path d="M7 12.4l3.4 3.4 6.4-7.4"/></svg>')

def person(cx, cy, label="You"):
    return (f'<g class="person"><circle class="ring" cx="{cx}" cy="{cy}" r="30"/><circle cx="{cx}" cy="{cy - 10}" r="7"/>'
            f'<path d="M{cx - 13} {cy + 9}a13 11 0 0 1 26 0z"/>{text(cx, cy + 49, label, "t")}</g>')

def arrow(pts, dashed=False, cls=""):
    """A polyline with a head on its last point. Segments are horizontal or vertical."""
    (px, py), (x, y) = pts[-2], pts[-1]
    if x == px:
        s = 1 if y > py else -1
        head = f"{x},{y} {x - 5},{y - 9 * s} {x + 5},{y - 9 * s}"
    else:
        s = 1 if x > px else -1
        head = f"{x},{y} {x - 9 * s},{y - 5} {x - 9 * s},{y + 5}"
    d = "M" + " L".join(f"{a} {b}" for a, b in pts)
    return (f'<path class="a{" dash" if dashed else ""} {cls}" d="{d}"/>'
            f'<polygon class="h {cls}" points="{head}"/>')

def hub_diagram():
    title = "A handle connects websites to your agent"
    desc = ("Websites, such as a shop or a booking page, find your agent from your @handle through xAgentConnect "
            "and send it messages. Your agent, at your handle provider, drafts replies and prepares actions. "
            "Each one reaches you first. Only what you approve goes back to the website.")
    w = [text(110, 26, "Websites", "l"), text(810, 26, "Your handle provider", "l")]
    for i, name in enumerate(("A shop", "A workshop", "Your app")):
        w.append(box(20, 44 + i * 62, 180, 46, "svc", name))
    w += [box(355, 44, 210, 170, "hub", "xAgentConnect", "your @handle"),
          box(710, 44, 200, 170, "svc", ""), box(730, 90, 160, 78, "agent", "Your agent", "drafts, proposes"),
          arrow([(200, 129), (355, 129)]), text(277, 118, "messages", "u"),
          arrow([(565, 129), (710, 129)]), text(637, 118, "delivered", "u"),
          arrow([(810, 214), (810, 300), (672, 300)], True), text(822, 265, "asks you", "u", "start"),
          person(640, 300),
          arrow([(610, 300), (528, 300)], True), seal(460, 300),
          arrow([(392, 300), (110, 300), (110, 216)], True), text(245, 288, "only what you approve", "u")]
    wide = _svg("wide", 920, 364, title, desc, "".join(w))
    n = [box(14, 6, 260, 58, "svc", "Websites", "a shop, a workshop, your app"),
         arrow([(144, 64), (144, 104)]), text(154, 89, "messages", "u", "start"),
         box(14, 104, 260, 58, "hub", "xAgentConnect", "your @handle"),
         arrow([(144, 162), (144, 202)]), text(154, 187, "delivered", "u", "start"),
         box(14, 202, 260, 58, "agent", "Your agent", "at your handle provider"),
         arrow([(144, 260), (144, 298)], True), text(154, 284, "asks you", "u", "start"),
         person(144, 328, ""), text(186, 334, "You", "t", "start"),
         arrow([(144, 358), (144, 388)], True), seal(144, 406),
         arrow([(144, 424), (144, 484)], True), text(154, 458, "only this", "u", "start"),
         box(14, 484, 260, 58, "svc", "Back to the website", "replies and approved calls")]
    narrow = _svg("narrow", 288, 548, title, desc, "".join(n))
    return figure("Your handle is the meeting point. Nothing goes back without your approval.", wide + narrow, "hubd")

def column(title, desc, steps, caption):
    """A vertical flow. steps: (kind, line 1, line 2), or ("seal",), or ("gate", label) for a trust
    boundary. kind: svc, agent, you, bad, stop."""
    out, y, first = [], 4, True
    for step in steps:
        if step[0] == "gate":
            out.append(f'<path class="gate" d="M4 {y + 14}H284"/>' + text(282, y + 34, step[1], "u gatel", "end"))
            out.append(arrow([(40, y), (40, y + 44)]))
            y += 44
            first = True
            continue
        if not first:
            out.append(arrow([(144, y), (144, y + 28)], cls="bad" if step[0] == "stop" else ""))
            y += 28
        first = False
        if step[0] == "seal":
            out.append(seal(144, y + 20))
            y += 40
            continue
        kind, a, b = step
        if kind == "you":
            out.append(box(8, y, 272, 60, "you", "", "") + f'<g class="person"><circle cx="36" cy="{y + 22}" r="7"/>'
                       f'<path d="M23 {y + 43}a13 11 0 0 1 26 0z"/></g>' + text(156, y + 27, a) + text(156, y + 47, b, "u"))
        else:
            out.append(box(8, y, 272, 60, kind, a, b))
        y += 60
    return figure(caption, _svg("col", 288, y + 4, title, desc, "".join(out)), "cold")

def pair(normal, attack):
    return ('<div class="pair"><div><h3 class="ok">Normal</h3>' + normal + '</div>'
            '<div><h3 class="no">Attack</h3>' + attack + '</div></div>')

def door_scene():
    """The hero: agents arrive on one side, websites stand on the other, one door between them.
    Drawn in its final state (door open, one connection made); site/style.css animates it only when
    the visitor has not asked for reduced motion."""
    title = "One door between AI agents and the web"
    desc = ("AI agents of different makers stand on one side of a door and websites of every kind on the other: "
            "a shop, a public institution, a person's page. An agent arrives, the door opens, and the agent and the website exchange messages.")
    ys = (82, 212, 342)
    out = ['<g class="globe"><circle cx="280" cy="212" r="200"/><ellipse cx="280" cy="212" rx="146" ry="200"/>'
           '<ellipse cx="280" cy="212" rx="80" ry="200"/><path d="M80 212H480M107 112H453M107 312H453"/></g>']
    left = [f"M114 {y}C166 {y} 160 226 212 226" for y in ys]
    right = [f"C400 226 394 {y} 440 {y}" for y in ys]
    out += [f'<path class="track" d="{d}"/>' for d in left + ["M348 226" + r for r in right]]
    arch = "M220 322V166a60 60 0 0 1 120 0V322Z"
    out.append(f'<path class="light" d="{arch}"/><path class="spill" d="M220 322H340L384 372H176Z"/>')
    out.append(f'<g class="leaf"><path d="{arch}"/><circle cx="322" cy="244" r="5"/></g>')
    out.append('<path class="frame" d="M213 324V166a67 67 0 0 1 134 0V324M192 324H368"/>')
    # any agent to any website: the pairs are crossed on purpose
    for i, (a, b) in enumerate(((0, 1), (1, 2), (2, 0)), 1):
        line = f"{left[a]}H348{right[b]}"
        out.append(f'<path class="live r{i}" pathLength="1" d="{line}"/><path class="talk r{i}" pathLength="1" d="{line}"/>')
    shape = ('<circle r="36"/>', '<rect x="-34" y="-34" width="68" height="68" rx="20"/>', '<path d="M0 -39 34 -19.5V19.5L0 39-34 19.5V-19.5Z"/>')
    for i, y in enumerate(ys):
        out.append(f'<g class="node agent r{i + 1}" transform="translate(74 {y})">{shape[i]}'
                   '<path class="eyes" d="M-10 -6v8M10 -6v8"/></g>')
    glyph = ('<path d="M-13 -5h26l-3 19h-20ZM-7 -5a7 7 0 0 1 14 0"/>',                       # a shop
             '<path d="M-15 -5 0 -14 15 -5ZM-10 -1v11M0 -1v11M10 -1v11M-15 14h30"/>',       # an institution
             '<path d="M-6 -6a6 6 0 1 0 12 0a6 6 0 1 0-12 0M-13 14a13 11 0 0 1 26 0"/>')     # a person's page
    for i, y in enumerate(ys):
        turn = (3, 1, 2)[i]
        out.append(f'<g class="node site r{turn}" transform="translate(486 {y})"><rect x="-46" y="-36" width="92" height="72" rx="6"/>'
                   f'<path class="bar" d="M-46 -21H46"/><circle class="dot" cx="-37" cy="-28.5" r="2.4"/><circle class="dot" cx="-29" cy="-28.5" r="2.4"/>'
                   f'<g class="glyph" transform="translate(0 7)">{glyph[i]}</g></g>')
    out += [text(74, 414, "any agent", "cap"), text(486, 414, "any website", "cap")]
    return ('<figure class="diagram doorart">' + _svg("scene", 560, 426, title, desc, "".join(out))
            + '<figcaption><span class="c1">An agent arrives.</span> <span class="c2">The door opens.</span> <span class="c3">They understand each other.</span></figcaption></figure>')
