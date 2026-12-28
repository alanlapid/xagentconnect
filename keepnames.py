"""Names a machine translation must leave as they are: brands, our terms and @addresses.

A browser's translation turned "handle" into a tool part and "twoyoo" into "two years". The pass marks them
translate="no", on the element when the name is all it holds, and otherwise around the word, with an element of
our own name so that no style rule for a span can touch it.
"""
import re

NAMES = re.compile(r"(?<![\w@./-])(Connect Agent|Link twoyoo|xAgentConnect|twoyoo(?:\.com)?|xAC|@[A-Za-z0-9][\w-]*(?:\.[\w-]+)*(?:@[A-Za-z0-9][\w-]*(?:\.[\w-]+)*)?)(?![\w@-])"
                   r"|(?<![\w-])([Hh]andles?)(?![\w-])")
# "handle" is our term as a noun. After these words it is a verb, and a translation may have it.
VERB = re.compile(r"\b(?:to|can|cannot|could|will|would|must|should|may|might|not|we|they|you)\s+$", re.I)
TOKEN = re.compile(r"""(<!--.*?-->|<script\b.*?</script>|<style\b.*?</style>|<svg\b.*?</svg>|<textarea\b.*?</textarea>|<title\b.*?</title>|<[A-Za-z/!](?:"[^"]*"|'[^']*'|[^'">])*>)""", re.S)
CODE = {"code", "pre", "kbd", "samp"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
WRAP = "x-n"
# Around a whole run of text that holds a name: in a flex box the run stays one item, so no space is lost.
RUN = "x-t"


def _term(m):
    if m[2] and VERB.search(m.string[: m.start()]):
        return m[0]
    return f'<{WRAP} translate="no">{m[0]}</{WRAP}>'


def _mark(tag):
    return tag if re.search(r"\stranslate\s*=", tag) else re.sub(r"^<([\w-]+)", r'<\1 translate="no"', tag)


def _drawing(svg):
    """A label of a drawing takes a tspan: an element of our own name would not be drawn there."""
    def label(m):
        return m[1] + NAMES.sub(lambda n: n[0] if n[2] and VERB.search(n.string[: n.start()]) else f'<tspan translate="no">{n[0]}</tspan>', m[2]) + m[3]
    return re.sub(r"(<text\b[^>]*>)([^<]+)(</text>)", label, svg)


def keep_names(page: str) -> str:
    out = TOKEN.split(page)
    stack = []  # (name, index of its opening tag, whether translation is already off)
    for i, part in enumerate(out):
        if i % 2:
            m = re.match(r"<(/?)([\w-]+)", part)
            if part.startswith("<svg") and 'translate="no"' not in part:
                out[i] = _drawing(part)
            if not m or part.startswith(("<script", "<style", "<svg", "<textarea", "<title")):
                continue
            closing, name = m[1], m[2].lower()
            if closing:
                for j in range(len(stack) - 1, -1, -1):
                    if stack[j][0] == name:
                        del stack[j:]
                        break
                continue
            if name in CODE or name == "connect-agent":
                out[i] = part = _mark(part)
            if name not in VOID and not part.endswith("/>"):
                stack.append((name, i, 'translate="no"' in part))
            continue
        if not part.strip() or any(off for _, _, off in stack) or not NAMES.search(part) or (stack and stack[-1][0] == RUN):
            continue
        parent = stack[-1] if stack else None
        if parent and NAMES.fullmatch(part.strip()) and out[parent[1] + 1:i] == [] and i + 1 < len(out) and out[i + 1].startswith(f"</{parent[0]}"):
            out[parent[1]] = _mark(out[parent[1]])
        elif parent and parent[0] != "option":
            marked = NAMES.sub(_term, part)
            if marked != part:
                out[i] = f"<{RUN}>{marked}</{RUN}>"
    return "".join(out)
