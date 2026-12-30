"""What a developer's AI reads: a Markdown twin of every guide, the specification, llms.txt,
llms-full.txt, the skill file, the working example, the JSON Schemas with examples, and the kit
(checker, local demo, tests). All plain static files, generated from the same sources as the pages."""
import gzip, html, io, json, os, pathlib, re, shutil, subprocess, tarfile, zipfile
import implementations

import devcenter

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "site"
# the repository keeps these files at its root; a workspace may keep them in repo/
REPO = ROOT / "repo" if (ROOT / "repo").is_dir() else ROOT
EXAMPLE = ROOT / "demo-app" / "examples" / "connect-agent"
SKILL = "skills/connect-agent/SKILL.md"
KIT = "xagentconnect-kit.tar.gz"
SPEC_PAGE = "developers/specification.html"
# What the download holds. Everything listed is public once the site is deployed.
KIT_PARTS = ["LICENSE", "LICENSE-APACHE-2.0", "LICENSE-CC-BY-4.0", "PATENTS.md", "SCHEMAS.md", "package.json",
             "conformance", "provider-kit", "site-kit", "brand/button/releases.json", "brand/button/releases", "schemas", "schemas-0.2", "examples", "proposals", "spec", "drafts", "evidence", "docs/mandates-guide.md"]

def _language(src):
    """So that code arrives fenced and labelled."""
    first = src.lstrip()
    if first[:1] in "{[" and not first.startswith("[mcp"): return "json"
    if re.match(r"(GET|POST) ", first): return "http"
    if re.match(r"(curl|npm|node|mkdir|claude|codex|#) ?", first): return "sh"
    if re.match(r"(import|//|/\*\*)", first): return "js"
    return "html" if first.startswith("<") else "text"

def markdown(body, origin, md_pages):
    """The page body as GitHub-flavoured Markdown. Diagrams become their text alternative."""
    def diagram(m):
        seen = []
        for t, d in re.findall(r"<title[^>]*>(.*?)</title><desc[^>]*>(.*?)</desc>", m.group(0), re.S):
            if (t, d) not in seen:
                seen.append((t, d))
        return "".join(f"<p><strong>Diagram: {t}.</strong> {d}</p>" for t, d in seen)
    body = re.sub(r'<figure class="diagram[^"]*">.*?</figure>', diagram, body, flags=re.S)
    body = re.sub(r'<a class="logolink"[^>]*>.*?</a>|<img [^>]*>|<picture>.*?</picture>', "", body, flags=re.S)
    body = body.replace('<span class="how">', ': <span>').replace('</a><a ', '</a> <a ')
    # decoration and controls that mean nothing in text
    body = re.sub(r'<div class="lanes".*?<span>the person</span></div></div>', "", body, flags=re.S)
    body = re.sub(r'<(div|p|section|fieldset)[^>]*class="[^"]*nomd[^"]*"[^>]*>.*?</\1>', "", body, flags=re.S)
    body = re.sub(r'<i aria-hidden="true">\d+</i>|<span class="num"[^>]*>\d+</span>|<div class="arrow"[^>]*></div>|<button[^>]*>.*?</button>|<svg.*?</svg>|<noscript>.*?</noscript>|<form.*?</form>', "", body, flags=re.S)
    body = re.sub(r"<(p|section)\b[^>]*\shidden(?=[\s>])[^>]*>.*?</\1>", "", body, flags=re.S)
    def codeblock(m):
        src = html.unescape(re.sub(r"<[^>]+>", "", m.group(2)))
        return f'<p><strong>{m.group(1)}</strong></p><pre class="{_language(src)}"><code>{html.escape(src)}</code></pre>'
    body = re.sub(r'<figure class="code"><figcaption>(.*?)</figcaption><pre[^>]*><code[^>]*>(.*?)</code></pre></figure>', codeblock, body, flags=re.S)
    body = re.sub(r"<summary>(.*?)</summary>", r"<h3>\1</h3>", body, flags=re.S)
    body = re.sub(r"<dt>(.*?)</dt><dd>(.*?)</dd>", r"<p><strong>\1.</strong> \2</p>", body, flags=re.S)
    def link(m):
        href = m.group(1)
        if href.startswith(("https://", "mailto:", "#")):
            return m.group(0)
        path, _, frag = href.lstrip("/").partition("#")
        path = path if path in md_pages or f"{path}.html" not in md_pages else f"{path}.html"
        if path in md_pages:
            return f'href="{origin}/{path[:-5]}.md"'
        return f'href="{origin}/{path}{"#" + frag if frag else ""}"'
    body = re.sub(r'href="([^"]*)"', link, body)
    md = subprocess.run(["pandoc", "-f", "html", "-t", "gfm-raw_html", "--wrap=none"],
                        input=body, capture_output=True, text=True, check=True).stdout
    return re.sub(r"\n{3,}", "\n\n", md).strip() + "\n"

def _copy(src, rel):
    dst = OUT / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)

DRAFT = "drafts/v0.2"  # where 0.2 was a draft: those addresses go on working
VECTORS = "conformance/vectors/0.2"
PROPOSED = {"drafts/v0.3": "drafts of the proposals for 0.3, not a version", "drafts/later": "drafts of proposals for a version after 0.2, not a version"}
HANDLES = "conformance/vectors/handles.json"  # where the specification says that they are (3.2)

def _draft(origin):
    """The vectors of 0.2, its table of cases, and the addresses that its draft had: the schemas and vectors stay there, and
    its text says where the final one is. The text and schemas of 0.2 itself are made like those of every version (build).
    And the schemas and vectors of the proposals after it, which are not a version.
    Answers the files, for the zip."""
    shutil.rmtree(OUT / "drafts", ignore_errors=True)
    shutil.rmtree(OUT / "conformance", ignore_errors=True)
    place = {"spec/xagentconnect-v0.2-candidate.md": f"{DRAFT}/spec.md", HANDLES: HANDLES}
    for p in sorted([*(p for d in (DRAFT, *PROPOSED) for p in (REPO / d).rglob("*")), *(REPO / VECTORS).iterdir()]):
        if p.suffix in (".json", ".md") and p.name != "coverage.json":
            rel = p.relative_to(REPO).as_posix()
            place[rel] = rel
    def moved(source, target, text):
        def swap(m):
            path, frag = m[1].partition("#")[::2]
            if not path or re.match(r"[a-z]+:", path):
                return m[0]
            path, frag = os.path.normpath(os.path.join(os.path.dirname(source), path)), "#" + frag if frag else ""
            if path == "spec/xagentconnect-v0.1.md":
                return f"]({origin}/developers/specification.md{frag})"
            if path == "spec/xagentconnect-v0.2.md":
                return f"]({origin}/spec/0.2/spec.md{frag})"
            if path in place:
                return f"]({os.path.relpath(place[path], os.path.dirname(target))}{frag})"
            if not (REPO / path).exists():
                raise SystemExit(f"{source} links to {path}, which is not there")
            return f"](https://github.com/alanlapid/xagentconnect/blob/main/{path}{frag})"
        return re.sub(r"\]\(([^)\s]+)\)", swap, text)
    for source, target in place.items():
        _copy(REPO / source, target)
        if target.endswith(".md"):
            (OUT / target).write_text(moved(source, target, (REPO / source).read_text(encoding="utf-8")), encoding="utf-8")
    listed = lambda folder: [f"{origin}/{f}" for f in sorted(place.values()) if f.startswith(f"{folder}/") and f.endswith(".json")]
    (OUT / DRAFT / "index.json").write_text(json.dumps({"status": "a draft that became version 0.2: use that", "version": f"{origin}/spec/0.2/spec.md", "text": f"{origin}/{DRAFT}/spec.md", "cases": f"{origin}/{DRAFT}/COVERAGE.md",
        "schemas": listed(f"{DRAFT}/schemas"), "vectors": listed(f"{DRAFT}/vectors"), "handles": f"{origin}/{HANDLES}"}, indent=2) + "\n", encoding="utf-8")
    (OUT / VECTORS / "index.json").write_text(json.dumps({"version": "0.2", "spec": f"{origin}/spec/0.2/spec.md", "vectors": listed(VECTORS), "handles": f"{origin}/{HANDLES}"}, indent=2) + "\n", encoding="utf-8")
    for d, status in PROPOSED.items():
        (OUT / d / "index.json").write_text(json.dumps({"status": status, "about": f"{origin}/{d}/README.md",
            "schemas": listed(f"{d}/schemas"), "vectors": listed(f"{d}/vectors")}, indent=2) + "\n", encoding="utf-8")
    return sorted([*place.values(), *(f"{d}/index.json" for d in (DRAFT, *PROPOSED)), f"{VECTORS}/index.json", "spec/0.2/spec.md"])

def _bundle(origin, files, readme):
    """The whole center as files. Links between them are relative, so it reads offline."""
    names = set(files)
    def local(name, text):
        def swap(m):
            path, frag = m[1].partition("#")[::2]
            target = path if path in names else f"{path}.md"
            return f"]({os.path.relpath(target, os.path.dirname(name) or '.')}{'#' + frag if frag else ''})" if target in names else m[0]
        return re.sub(rf"\]\({re.escape(origin)}/([^)\s]+)\)", swap, text)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        def add(name, data):
            info = zipfile.ZipInfo(f"xagentconnect-docs/{name}", (1980, 1, 1, 0, 0, 0))
            info.compress_type, info.external_attr = zipfile.ZIP_DEFLATED, 0o644 << 16
            z.writestr(info, data)
        add("README.md", local("README.md", readme))
        for f in files:
            data = (OUT / f).read_bytes()
            add(f, local(f, data.decode("utf-8")) if f.endswith((".md", "llms.txt")) else data)
        for f in ("LICENSE", "LICENSE-APACHE-2.0", "LICENSE-CC-BY-4.0"):
            add(f, (REPO / f).read_bytes())
    (OUT / devcenter.BUNDLE).write_bytes(buf.getvalue())

def _kit():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        def add(path, data):
            info = tarfile.TarInfo(f"xagentconnect-kit/{path}")
            info.size, info.mode = len(data), 0o644
            tar.addfile(info, io.BytesIO(data))
        add("README.md", b"""# xAgentConnect kit

The specification: https://xagentconnect.com/spec.md

Node 20 or later, and 22 or later for npm test. The protocol, the website kit and the checker have no dependencies.
The provider kit has one, for its self-hosted program.

    npm ci --prefix provider-kit      # once
    npm test                          # the kit works on this machine
    npm run demo                      # provider and shop side by side
    cd provider-kit && npm run dev    # start building a provider: see provider-kit/README.md
    node conformance/xac-check.mjs    # usage of the checker (partial: see conformance/README.md)

To test your own side, see conformance/README.md.
The demo is a demonstration, not production-safe. To build a provider, use provider-kit/. For a website, site-kit/.
Both are previews to build and test on, not yet for production use. Code, schemas and examples: Apache-2.0.
""")
        for part in KIT_PARTS:
            p = REPO / part
            for f in ([p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file() and not {"node_modules", "dist"} & set(x.parts))):
                data = f.read_bytes()
                if part == "package.json":  # the directory, the site kit and the checks of the text of 0.2 need the whole repository: they are not the download's
                    data = data.replace(b" directory/test/*.test.mjs", b"").replace(b" site-kit/test/*.test.mjs", b"").replace(b" lookup/test/*.test.mjs", b"").replace(b" conformance/test/version-0.2.test.mjs", b"")
                add(f.relative_to(REPO).as_posix(), data)
    (OUT / KIT).write_bytes(gzip.compress(buf.getvalue(), mtime=0))

def build(origin, pages, spec, groups):
    """pages: (file name, title, one-line description, body) for every page with a Markdown twin.
    groups: (heading, [file names]) of the developer pages, in the order of their navigation."""
    md_pages = {p[0] for p in pages}
    twins = {}
    for name, title, desc, body in pages:
        md = spec.read_text(encoding="utf-8") if name == SPEC_PAGE else devcenter.relink(markdown(body, origin, md_pages), origin)
        twins[name] = md
        (OUT / (name[:-5] + ".md")).write_text(md, encoding="utf-8")

    for d in ("skills", "examples", "schemas"):
        shutil.rmtree(OUT / d, ignore_errors=True)
    _copy(ROOT / SKILL, SKILL)
    skill = devcenter.relink((ROOT / SKILL).read_text(encoding="utf-8"), origin)
    (OUT / SKILL).write_text(skill, encoding="utf-8")
    for f in ("provider.mjs", "site.mjs", "README.md"):
        _copy(REPO / "examples" / "demo" / f, f"examples/demo/{f}")
    for f in ("server.mjs", "package.json", "env.example"):
        _copy(EXAMPLE / f, f"examples/connect-agent/{f}")
    index = []
    for schema in sorted((REPO / "schemas").glob("*.schema.json")):
        name = schema.name.removesuffix(".schema.json")
        _copy(schema, f"schemas/{schema.name}")
        entry = {"name": name, "schema": f"{origin}/schemas/0.1/{schema.name}"}
        for ex in sorted((REPO / "examples" / "wire").glob(name + ".*")):
            _copy(ex, f"examples/wire/{ex.name}")
            entry.setdefault("examples", []).append(f"{origin}/examples/wire/{ex.name}")
        index.append(entry)
    (OUT / "schemas" / "index.json").write_text(json.dumps({"spec": f"{origin}/spec.md", "formats": index}, indent=2) + "\n", encoding="utf-8")
    # frozen addresses of each version (specification, section 2.1)
    for n, v in devcenter.VERSIONS["versions"].items():
        for schema in sorted((REPO / v["schemas"]).glob("*.schema.json")):
            _copy(schema, f"schemas/{n}/{schema.name}")
        listed = [f"{origin}/schemas/{n}/{f.name}" for f in sorted((OUT / "schemas" / n).glob("*.schema.json"))]
        (OUT / "schemas" / n / "index.json").write_text(json.dumps({"version": n, "spec": f"{origin}/spec/{n}/spec.md", "schemas": listed}, indent=2) + "\n", encoding="utf-8")
    draft = _draft(origin)
    _kit()

    by = {p[0]: p for p in pages}
    def line(name):
        _, title, desc, _ = by[name]
        return f"- [{title.split(' · ')[0]}]({origin}/{name[:-5]}.md): {desc}"
    llms = "\n".join([
        "# xAgentConnect", "",
        "> xAgentConnect is an open protocol built on proven web standards. Its specification (v0.1, open for review) lets any website connect to a person's own AI agent, at any conforming provider, found by the person's handle. The specification requires the owner's approval for every reply and action. An optional module of v0.2 (proposal 0007) also lets a connected site start something: news, one question, or a choice of its actions, each part turned on by the owner. Connect Agent is the specification's button, reserved for sites that accept a handle at any conforming provider: those two words only, in several colours and shapes (Appendix A, button.md); the demo on this site uses a demo provider. Link twoyoo is a separate integration for twoyoo agents only, under twoyoo's own name, live in beta, built separately and not claiming conformance to the specification.", "",
        "Start with the skill file. It asks which of the two the user wants and says how to verify the result.", "",
        "## Start here", "",
        f"- [Skill file]({origin}/{SKILL}): questions to ask, exact commands, done criteria",
        *[line(n) for n in groups[0][1]], "",
        *[l for group, names in groups[1:] for l in (f"## {group}", "", *map(line, names), "")],
        "## Answering a person's questions", "",
        f"- [Facts and conversation guide]({origin}/ask.txt): what it is, what exists today, what is planned, what it does not do, and the prompts visitors copy for site owners, agent builders and the curious", "",
        f"Status in short: v0.1 is open for review. {implementations.say('status')} the button, a provider starter kit and a website starter kit (previews, not yet for production use), a passkey demo on this site, a local demo of both sides and a partial checker exist. Link twoyoo is in beta and separate.", "",
        "## Setup server (MCP)", "",
        f"An assistant that speaks MCP can connect to {origin}/api/mcp (Streamable HTTP, no sign-in). It guides a Link twoyoo integration: the owner's decisions, a validated rules file, the code and a check. Never send it secrets or personal data.", "",
        "## Working code and data", "",
        f"- [Link twoyoo example, server]({origin}/examples/connect-agent/server.mjs): complete, one file",
        f"- [Link twoyoo example, package.json]({origin}/examples/connect-agent/package.json)",
        f"- [Link twoyoo example, env.example]({origin}/examples/connect-agent/env.example)",
        f"- [Schemas and example payloads]({origin}/schemas/index.json): one JSON Schema and example per wire format",
        "- [Website starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit): the website side for a Node server, on npm (`npm install xagentconnect-site-kit@preview`) and in the kit download (preview, not yet for production use)",
        "- [Sites that start something](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md): proposal 0007, optional, a module of v0.2; in both starter kits and in twoyoo (beta), on 0.2 connections only",
        "- [Hear at once](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md): proposal 0009, optional, a module of v0.2; the provider rings the site when a reply is ready; in both starter kits",
        "- [An agent finds your site](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md): proposal 0012, optional, a module of v0.2; a small public file that leads a person's agent to your page with the button; in the website starter kit",
        f"- [Version 0.2]({origin}/spec/0.2/spec.md): final. v0.1, unchanged, plus the optional modules in one text. Start with v0.1, and announce 0.2 when you turn on a module that needs it",
        f"- [Schemas]({origin}/schemas/0.2/index.json) and [test vectors]({origin}/{VECTORS}/index.json) of 0.2, and the [table of its cases]({origin}/{DRAFT}/COVERAGE.md)",
        f"- [Test vectors for handles]({origin}/{HANDLES}): input and expected result, for v0.1 (3.2) and 0.2",
        "- [What version 0.2 is](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md): proposal 0013; v0.1 plus optional modules, and which of them need a connection made under 0.2",
        "- [Mandates](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) and [delegated approvers](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md): proposals 0016 and 0014, optional, drafts for v0.3, open for comments; a machine or an agent acts within limits that the owner signed once, or another person approves; in both starter kits, off by default",
        "- [Small teams](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md): proposal 0019, optional, a draft for v0.3, open for comments; several people look after one account, on top of delegated approvers; in both starter kits, off by default",
        "- [Changing provider](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md): proposal 0017, optional, a draft for v0.3, open for comments; a person takes the list of their connected sites to a new provider and reconnects each one; in both starter kits, off by default",
        "- [The data for one task](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md): proposal 0008, optional, a draft for v0.3, open for comments; a site asks for the few things a task needs, and the person approves them once; in both starter kits, off by default",
        "- [People](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md): proposal 0015, optional, a draft for v0.3, open for comments; two people at different providers write to each other; in the provider starter kit, off by default and without screens",
        f"- [The files of the proposals for 0.3]({origin}/drafts/v0.3/index.json): JSON Schemas and test vectors, drafts that can change; those of changing provider are at {origin}/drafts/later/index.json",
        "- [Connect Agent for WooCommerce](https://github.com/alanlapid/connect-agent-woocommerce): a plugin in preview, the website side of v0.1 for a WooCommerce shop, without writing code",
        "- [Try it](https://demo.xagentconnect.com/restaurant): a pretend restaurant that sends news, asks one thing and offers other tables, to a twoyoo agent (beta, testers admitted one by one)",
        f"- [Kit]({origin}/{KIT}): provider and website starter kits (previews, not yet for production use), checker, local provider and shop, tests", "",
        "## Steps only a person can do", "",
        "- Get a twoyoo account with an @ and a passkey (beta, testers admitted one by one). Needed for Link twoyoo only, not for the specification or its button.",
        "- For Link twoyoo: register the app at https://twoyoo.com/developers and put the client ID and secret in the project's environment.",
        "- Approve the connection with a passkey, and each action at the provider. For Link twoyoo on a public host, prove the domain.",
        "- Complete the local demo's passkey setup in a browser.", "",
        "## Optional", "",
        "- [Position paper: The Front Door of the Agent Economy](https://doi.org/10.5281/zenodo.25609919): four requirements for communication between people, agents and machines (preprint, Zenodo)",
        "- [Design paper](https://doi.org/10.5281/zenodo.25609142): the problem, the design and its alternatives, the threat analysis and related work (preprint, Zenodo)",
        *[line(p[0]) for p in pages if p[0] not in {n for _, names in groups for n in names}],
        f"- [Everything in one text file]({origin}/llms-full.txt)",
        f"- [Everything as files, zip]({origin}/{devcenter.BUNDLE}): these pages in Markdown, skill, schemas, examples and kit", ""])
    (OUT / "llms.txt").write_text(llms, encoding="utf-8")

    def part(url, text):
        return f"\n\n---\n\nSource: {url}\n\n{text.strip()}\n"
    full = llms + part(f"{origin}/{SKILL}", skill)
    for n in [n for _, names in groups for n in names if n != "developers/downloads.html"]:
        full += part(f"{origin}/{n[:-5]}.md", twins[n])
    (OUT / "llms-full.txt").write_text(full, encoding="utf-8")

    files = [n[:-5] + ".md" for _, names in groups for n in names] + ["llms.txt", "llms-full.txt", "ask.txt", SKILL, KIT]
    files += sorted(f.relative_to(OUT).as_posix() for d in ("schemas", "examples") for f in (OUT / d).rglob("*") if f.is_file())
    files += draft
    _bundle(origin, files, f"""# xAgentConnect for developers

Everything at {origin}/developers as files. Start with [the overview]({origin}/developers.md), or give your coding agent this folder and ask it to read [the skill]({origin}/{SKILL}).

- [llms.txt]({origin}/llms.txt): the index. [llms-full.txt]({origin}/llms-full.txt): every page in one file.
- [Specification v0.1]({origin}/developers/specification.md)
- [Version 0.2]({origin}/spec/0.2/spec.md): v0.1 plus optional modules, final. Its [schemas]({origin}/schemas/0.2/index.json) and [test vectors]({origin}/{VECTORS}/README.md) are here too.
- [Drafts for 0.3]({origin}/drafts/v0.3/README.md) and [changing provider]({origin}/drafts/later/README.md): schemas and test vectors of proposals that are open for comments.
- [Test vectors for handles]({origin}/{HANDLES}).
- [Kit]({origin}/{KIT}): provider and website starter kits (previews, not yet for production use), checker, local provider and shop, tests.

Text: CC BY 4.0. Code, schemas and examples: Apache-2.0.
""")
