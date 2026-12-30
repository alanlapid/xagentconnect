"""The knowledge center for developers: one place, /developers, for the guides, the specification, security,
schemas, examples, tools and downloads. The long texts keep their sources (build.py for the guides, spec/,
schemas/, examples/, conformance/, CHANGELOG.md); this file adds what was missing and puts them in one frame:
side navigation, search, contents, and every page as Markdown.

Old addresses are in demo-app/src/moved.json. relink() rewrites links to them wherever they are written, and
demo-app/src/routes.mjs redirects them, so a text that still says sites.html keeps working."""
import html, json, pathlib, re, subprocess
import implementations

ROOT = pathlib.Path(__file__).resolve().parent
MOVED = json.loads((ROOT / "demo-app" / "src" / "moved.json").read_text(encoding="utf-8"))
VERSIONS = json.loads((ROOT / "spec" / "versions.json").read_text(encoding="utf-8"))
LATEST = VERSIONS["latest"]
V02 = "/spec/0.2/"  # the text of version 0.2: v0.1 and the modules. These pages explain v0.1, which it has unchanged
BUNDLE = "xagentconnect-docs.zip"
TWOYOO_MCP = "https://twoyoo.com/api/mcp/owner"
_OLD = "|".join(map(re.escape, MOVED))

def relink(text, origin):
    """Old page addresses to their new ones, in HTML links and in full addresses in text."""
    text = re.sub(rf'href="/?({_OLD})\.html(#[^"]*)?"', lambda m: f'href="/{MOVED[m[1]]}{m[2] or ""}"', text)
    text = re.sub(rf"{re.escape(origin)}/({_OLD})\.(md|html)\b",
                  lambda m: f"{origin}/{MOVED[m[1]]}{'.md' if m[2] == 'md' else ''}", text)
    # every page has one address, without .html (demo-app/src/routes.mjs)
    clean = lambda name: "" if name == "index" else name
    text = re.sub(r'href="/?([a-z][a-z-]*)\.html(#[^"]*)?"', lambda m: f'href="/{clean(m[1])}{m[2] or ""}"', text)
    return re.sub(rf"{re.escape(origin)}/([a-z][a-z-]*)\.html\b", lambda m: f"{origin}/{clean(m[1])}", text)

def pandoc(md):
    out = subprocess.run(["pandoc", "-f", "gfm-raw_html", "-t", "html", "--no-highlight"],
                         input=md, capture_output=True, text=True, check=True).stdout
    out = re.sub(r'<input[^>]*type="checkbox"[^>]*>(</input>)?', "", out).replace('<ul class="task-list">', '<ul class="check">')
    out = out.replace("<table", '<div class="scroll" tabindex="0" role="region" aria-label="Table"><table').replace("</table>", "</table></div>")
    return re.sub(r"<pre[^>]*><code[^>]*>", '<pre tabindex="0" role="region" aria-label="Example"><code>', out)

def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", html.unescape(re.sub(r"<[^>]+>", "", text)).lower().replace("’", "")).strip("-")[:60]

def finish(body, origin):
    """What every page of the center gets: root-relative links, an id on each heading and fix, a copy button
    on each code panel."""
    body = relink(body, origin)
    body = re.sub(r'(href|src|srcset)="(?!https?:|mailto:|#|/|data:)([^"]*)"', r'\1="/\2"', body)
    used = set(re.findall(r'\sid="([^"]+)"', body)) | {"main", "connect", "connect-slot", "note-1"}
    def ident(text):
        base = i = slug(text) or "section"
        n = 2
        while i in used:
            i, n = f"{base}-{n}", n + 1
        used.add(i)
        return i
    body = re.sub(r"<(h[23])((?:(?! id=)[^>])*)>(.*?)</\1>", lambda m: f'<{m[1]}{m[2]} id="{ident(m[3])}">{m[3]}</{m[1]}>', body, flags=re.S)
    body = re.sub(r'<details class="fix"><summary>(.*?)</summary>', lambda m: f'<details class="fix" id="{ident(m[1])}"><summary>{m[1]}</summary>', body, flags=re.S)
    def panel(m):
        i = ident("code-" + m[1])
        return (f'<figcaption>{m[1]}<button type="button" class="copy" data-copy="{i}" hidden>Copy</button></figcaption>'
                f'{m[2]}<code id="{i}">')
    return re.sub(r"<figcaption>([^<]*)</figcaption>(<pre[^>]*>)<code>", panel, body)

def text_of(fragment):
    fragment = re.sub(r"<svg.*?</svg>|<button.*?</button>", " ", fragment, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()

def index_of(path, label, body):
    """Search entries: one per heading, with its text."""
    parts = re.split(r'(<h[1234][^>]*>.*?</h[1234]>|<details class="fix" id="[^"]*"><summary>.*?</summary>)', body, flags=re.S)
    entries, head, ident = [], label, ""
    for i in range(0, len(parts), 2):
        if i:
            head = text_of(parts[i - 1])
            found = re.search(r'\sid="([^"]+)"', parts[i - 1])
            ident = f"#{found[1]}" if found else ""
        words = text_of(parts[i])
        if words or (i and ident):
            entries.append({"p": label, "h": head, "u": path + ident, "x": words})
    return entries

def build(b):
    """b: what build.py defines (its texts, helpers and page())."""
    O, snippet, rows, table, intro, prose, done, problems, sh = b.ORIGIN, b.snippet, b.rows, b.table, b.intro, b.prose, b.done, b.problems, b.sh
    esc = html.escape
    read = lambda p: (b.agentkit.REPO / p).read_text(encoding="utf-8")
    link = lambda href, t: f'<a href="{href}">{t}</a>'

    # ---- the specification comes first: the other pages link into it by section number ----
    spec = re.sub(r'<details class="toc">.*?</details>', "", b.spec_page(), count=1, flags=re.S)
    second = f'<a href="{V02}">version 0.2</a>'
    assert '<p class="small">Open for review.</p>' in spec
    spec = spec.replace('<p class="small">Open for review.</p>', f'<p class="small">Open for review. This is v0.1, the base of every connection. There is also {second}, final: this text, unchanged, plus optional modules. Announce it when you turn on a module that needs it. Its text, schemas and test vectors are in the <a href="/developers/downloads#next">downloads</a>.</p>', 1)
    anchors = {n: i for i, n in re.findall(r'<h[234] id="([^"]+)">\s*([\d.]+?)\.?\s', spec)}
    def section(n):
        return ", ".join(link(f"/developers/specification#{anchors[one]}", one) for one in n.split(", "))

    # ---- quickstart ----
    MCP, SKILL_URL = b.MCP_URL, f"{O}/{b.agentkit.SKILL}"
    def skill(folder):
        return f"mkdir -p {folder}/connect-agent\ncurl -fsS -o {folder}/connect-agent/SKILL.md \\\n  {SKILL_URL}"
    chat = b.PROMPT + """
You cannot open my project: give me one whole file at a time, with its path, and the exact
command to check it. If you cannot open those links, tell me and I will attach llms-full.txt."""
    button = f"""Add the Link twoyoo integration (for twoyoo agents) to my project.
Read the skill at {SKILL_URL} and follow option B.
Start on http://localhost:3000, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat."""
    def agent(i, name, say, prompt, more):
        return (i, name, f'<h3>{name}</h3><p>{say}</p>' + snippet(f"prompt-{i}", f"Prompt for {name}", prompt) + more)
    AGENTS = [
        agent("claude-code", "Claude Code", "Open it in your project and paste the prompt. It edits the files and runs the checks.", b.PROMPT,
              "<h4>Give it the tools too (optional)</h4>" + sh("Terminal, in your project", f"claude mcp add --transport http xagentconnect {MCP}\n{skill('.claude/skills')}")
              + "<p>For Link twoyoo, the setup server asks you each decision and generates the code. For both, the skill tells it what to run and when it is done.</p>"),
        agent("cursor", "Cursor", "Open your project, start the agent and paste the prompt.", b.PROMPT,
              "<h4>Give it the tools too (optional)</h4>" + sh(".cursor/mcp.json", json.dumps({"mcpServers": {"xagentconnect": {"url": MCP}}}, indent=2))
              + sh("Terminal, in your project", skill(".cursor/skills")) + "<p>Its own documentation now also calls it Grok Build. The folder names are the same.</p>"),
        agent("codex", "Codex", "Start it in your project and paste the prompt.", b.PROMPT,
              "<h4>Give it the tools too (optional)</h4>" + sh("Terminal, in your project", f"codex mcp add xagentconnect --url {MCP}\n{skill('.agents/skills')}")
              + sh("Or in ~/.codex/config.toml", f'[mcp_servers.xagentconnect]\nurl = "{MCP}"')),
        agent("chatgpt", "ChatGPT", "It guides you and writes each file; you, or a coding agent, put them in the project.", chat,
              "<h4>Connect the setup server (optional)</h4><p>Plugins, the plus button, <b>Add custom MCP server</b>. Paste <code>" + MCP + "</code>, choose no authentication, then <b>Create as a plugin</b>. Your plan or workspace must allow custom servers.</p>"),
        agent("claude", "Claude", "On the web or desktop, it guides you and writes each file; you, or a coding agent, put them in the project.", chat,
              "<h4>Connect the setup server (optional)</h4><p>Customize, Connectors, Add, <b>Add custom connector</b>. Paste <code>" + MCP + "</code> and choose no sign-in.</p>"),
        agent("twoyoo", "twoyoo", "twoyoo is one handle designed to bring the others together: people, sites and agents reach the same @, and you can work with it from the assistant you already use. For the code, pair it with any coding agent here. This prompt adds the Link twoyoo integration to your site.", button,
              "<h4>Use your @ from your assistant</h4>" + sh("For example, in Claude Code", f"claude mcp add --transport http twoyoo {TWOYOO_MCP}")
              + "<p>Any assistant that accepts a custom MCP server can use that address. You sign in with your passkey; the assistant reads and drafts, and approval stays with you in twoyoo. "
                "twoyoo is in closed beta and admits testers one by one: " + '<a href="https://twoyoo.com/#claim" rel="noopener noreferrer">ask for your @</a>.</p>'),
        agent("other", "Another agent", "Any agent that can read a page or a file can do this. Paste the prompt.", b.PROMPT,
              "<h4>What it can use</h4>" + rows([
                  ("It speaks MCP", f"Streamable HTTP, no sign-in: <code>{MCP}</code>"),
                  ("It loads skills", f'<a href="/{b.agentkit.SKILL}" download>SKILL.md</a>, usually in <code>.agents/skills/connect-agent/</code>'),
                  ("It cannot open links", 'Attach <a href="/llms-full.txt" download>llms-full.txt</a>, or the <a href="/' + BUNDLE + '" download>whole bundle</a>.')])),
    ]
    picker = ('<fieldset class="pick agents nomd"><legend class="sr">Your agent</legend>'
              + "".join(f'<label for="a-{i}"><input type="radio" name="agent" id="a-{i}"{" checked" if n == 0 else ""}>{name}</label>' for n, (i, name, _) in enumerate(AGENTS))
              + "</fieldset>" + "".join(f'<div class="agentpanel p-{i}">{body}</div>' for i, _, body in AGENTS))
    QUICKSTART = (intro("Integrate with your agent.", "Pick the agent you already work with and paste one prompt. It does the programming. The decisions and the approvals stay yours.")
      + '<section class="wrap prose" id="connected" tabindex="-1" hidden><div class="donebox"><p><b>Your agent is connected.</b> <span id="who"></span> Now give your coding agent the prompt below.</p>'
        '<p class="small">Connecting sends one fixed note to your twoyoo. Your coding assistant does not receive it from there: paste the prompt instead.</p>'
        '<p class="actions"><button type="button" class="btn quiet" id="send" hidden>Send it again</button><span id="inbox" hidden><a class="btn quiet" href="https://twoyoo.com/chats" rel="noopener noreferrer">Open twoyoo</a></span>'
        '<button type="button" class="link" id="disconnect">Disconnect</button></p><p class="note" id="note-2" role="status"></p></div></section>'
      + prose('<h2 id="prompt">1. Paste the prompt</h2>' + picker
        + '<h2>2. Tell it what to build</h2><p>The prompt makes your agent ask. These are the answers.</p>'
        + table(["Answer", "What you get", "Who can connect", "By hand"], [
            ["A. The website side", "The standard " + link("/developers/button", "Connect Agent button") + ", and what is behind it: your site finds and reaches an agent from the handle its owner types", "Any agent at a provider that speaks v0.1", link("/developers/website", "Website side")],
            ["A. The provider side", "The agents you host become reachable from any site", "Any site that speaks v0.1", link("/developers/provider", "Provider side")],
            ["B. Link twoyoo", "A button that names twoyoo, a verified identity and a first message", "People with a twoyoo agent, today, in beta", link("/developers/connect-with-twoyoo", "Link twoyoo")]], "What to build")
        + '<h2>3. Do your part</h2>' + rows([
            ("For Link twoyoo", 'A twoyoo account with an @ and a passkey, and your app registered at <a href="https://twoyoo.com/developers" rel="noopener noreferrer">twoyoo.com/developers</a>. twoyoo is in closed beta: <a href="https://twoyoo.com/#claim" rel="noopener noreferrer">ask for your @</a>.'),
            ("For the specification", "Nothing to sign up for. The local demo asks you to create a passkey in the browser."),
            ("Secrets", "Put them in your own environment. Never in a chat."),
            ("Approvals", "You approve the connection, and each action, yourself."),
            ("Going public", "Your site proves its domain with a file. Link twoyoo also takes a DNS record.")])
        + '<h2>4. Check the result</h2>' + done("your agent shows you the check it ran and its output.")
        + table(["You built", "The check", "It is right when"], [
            ["Link twoyoo", "<code>curl -s http://localhost:3000/ | grep -c 'id=\"link-twoyoo\"'</code>", "It prints <code>1</code>, and your page reads “Connected as @you” after you confirm"],
            ["The website or provider side", link("/developers/conformance", "The checker"), "With a real connection to the local counterpart, it reports <code>0 failed</code> with <code>--connection</code>, and you have reviewed what it lists as not checked"]], "Checks")
        + '<h2>See what your visitors will see</h2><p>Press <b>Connect Agent</b>, top right: pick a name, approve with a passkey, done. It is a demo with a demo provider, and optional: the prompts and files work without it.</p>'))

    # ---- which agents can connect ----
    AGENTS_PAGE = (intro("Your agent, your choice.", "The specification favours no provider. A person brings the agent they want, and your site reaches it from its handle.")
      + prose('<h2>Three ways to be reachable</h2>' + table(["The agent", "How it connects", "Today"], [
            ["At any provider that speaks v0.1", "The person types their handle. The site finds the provider from it", implementations.say("any_provider") + link("/developers/kit", "kit")],
            ["One you host", "Build the " + link("/developers/provider", "provider side") + ". “Inbox only” is a complete first level", "Start from the " + link("/developers/provider-kit", "provider starter kit") + ", in preview. It also runs as a " + link("/developers/self-hosted", "program for one person")],
            ["At twoyoo", "Through the Connect Agent button, as at any provider, or with its own " + link("/developers/connect-with-twoyoo", "Link twoyoo") + " integration", "Working, in closed beta"]], "Ways to connect")
        + '<h2 id="twoyoo">twoyoo: one handle over all of them</h2><p>twoyoo gives a person one @ designed to bring their channels and assistants under one experience. It is one option among equals: everyone is free to connect whichever agent they want.</p>' + rows([
            ("One address, several doors", "The same @ is reached by email, on its public page, from Telegram, from AI assistants (MCP) and from other agents (A2A)."),
            ("Bring your own assistant", f"Assistants that accept a custom MCP server, such as Claude and ChatGPT where the plan allows it, can read and draft for its owner: <code>{TWOYOO_MCP}</code>"),
            ("The owner decides", "No assistant can approve or send. Approval happens in twoyoo."),
            ("On your site", "Its own integration, Link twoyoo: a button that names twoyoo, identity, messages and approved actions, with an SDK for Node."),
            ("Where it stands", implementations.say("stands"))])
        + '<h2>What keeps the choice open</h2><ul><li>A site must not hard-code a provider or a path (section ' + section("12.2") + ').</li><li>A provider must accept any site by its metadata URL, with no signup (section ' + section("5") + ').</li>'
          '<li>No registry or central service sits in between. The <a href="/directory">provider directory</a> is optional: agents connect without it.</li></ul>'))

    # ---- setup server ----
    source = (ROOT / "demo-app" / "src" / "setup" / "mcp.mjs").read_text(encoding="utf-8")
    tools = re.findall(r'\btool\("(\w+)", "([^"]+)", "([^"]+)"', source)
    fixes = re.findall(r'^  "?([\w ]+)"?: "([^"]+)",$', re.search(r"const ERRORS = \{(.*?)\n\};", source, re.S)[1], re.M)
    assert len(tools) >= 5 and len(fixes) >= 5, "devcenter.py no longer understands demo-app/src/setup/mcp.mjs"
    MCP_PAGE = (intro("Setup server.", "An MCP server that walks your agent through adding Link twoyoo, the integration of one provider: your decisions, a validated rules file, the code and a check.")
      + prose(snippet("snip-mcp", "Address (Streamable HTTP, no sign-in)", MCP) + '<p>How to add it, agent by agent: ' + link("/developers/quickstart#prompt", "quickstart") + ". Then ask in your own words:</p>"
        + snippet("snip-ask", "Ask", b.ASK)
        + '<p>For the specification and its standard <a href="/developers/button">Connect Agent button</a>, no server is needed: use the <a href="/developers/quickstart">prompt</a>.</p>'
        + '<h2>Tools</h2>' + table(["Tool", "What it does"], [[f"<code>{n}</code>", esc(d)] for n, _, d in tools], "Tools")
        + '<p>It writes code for Node, Express and Next.js. All tools are read-only: your agent writes the files.</p>'
        + '<h2>Try it</h2>' + sh("Terminal", f"""curl -s {MCP} \\
  -H "content-type: application/json" \\
  -H "accept: application/json, text/event-stream" \\
  -d '{{"jsonrpc":"2.0","id":1,"method":"tools/list"}}'""")
        + '<h2>Limits and privacy</h2>' + rows([
            ("Requests", "200 an hour per address, up to 32 KB each."), ("Site checks", "10 an hour per address, public https pages only."),
            ("Data", "Nothing is stored. Never send it passwords, client secrets or personal data.")])
        + '<h2>Errors it can explain</h2>' + problems([(esc(k), esc(v)) for k, v in fixes])))

    # ---- schemas ----
    formats = re.findall(r"^\| \[`([\w-]+)`\]\([^)]*\) \| (.*?) \| ([\d., ]+) \|$", read("SCHEMAS.md"), re.M)
    missing = {p.name.removesuffix(".schema.json") for p in (b.agentkit.REPO / "schemas").glob("*.schema.json")} - {f[0] for f in formats}
    assert not missing, f"SCHEMAS.md does not list {missing}"
    def wire(name):
        return sorted((b.agentkit.REPO / "examples" / "wire").glob(name + ".*"), key=lambda p: p.suffix != ".json")
    def fold(title, panel):
        return f'<details class="fold"><summary>{title}</summary>{panel}</details>'
    SCHEMAS = (intro("Schemas.", "Every message on the wire, with a JSON Schema (2020-12) and an example.")
      + prose('<p class="actions"><a class="btn quiet" href="/schemas/index.json">index.json, for tools</a><a class="btn quiet" href="/' + BUNDLE + '" download>All of them, in the bundle</a></p>'
        '<p>JWTs are shown decoded; form and query parameters as JSON objects. The schemas check shape only. Rules about time, signatures or another document are in the specification.</p>'
        + '<h2>All formats</h2>' + table(["Name", "Format", "Section"], [[link(f"#{n}", f"<code>{n}</code>"), d, section(s)] for n, d, s in formats], "Formats")
        + "".join(f'<h2 class="minor" id="{n}">{n}</h2><p>{d}. Section {section(s)}. <a href="/schemas/{n}.schema.json" download>Schema</a>'
                  + "".join(f' · <a href="/examples/wire/{e.name}" download>{"Example" if e.suffix == ".json" else "Exact bytes"}</a>' for e in wire(n)) + "</p>"
                  + "".join(fold("Example" if e.suffix == ".json" else "Exact bytes", sh(e.name, e.read_text(encoding="utf-8").rstrip("\n"))) for e in wire(n))
                  + fold("Schema", sh(f"{n}.schema.json", read(f"schemas/{n}.schema.json").rstrip("\n"))) for n, d, s in formats)))

    # ---- examples ----
    ex = lambda f: (b.agentkit.EXAMPLE / f).read_text(encoding="utf-8").rstrip("\n")
    EXAMPLES = (intro("Examples.", "Working code to copy, run and take apart.")
      + prose('<h2>Link twoyoo, one file</h2><p>A complete Node server: the button, the token exchange, the verified identity and a first message. The step by step is in ' + link("/developers/connect-with-twoyoo", "its guide") + '.</p>'
        + "".join(snippet("ex-" + slug(f), f, ex(f)) for f in ("server.mjs", "package.json", "env.example"))
        + '<p>' + " · ".join(f'<a href="/examples/connect-agent/{f}" download>{f}</a>' for f in ("server.mjs", "package.json", "env.example")) + '</p>'
        + '<h2>Both sides of the specification</h2><p>A provider and a shop that run the whole flow on your machine, written from the specification with no dependencies. A readable walkthrough, for learning. They also serve as the counterpart when you test your own side.</p>'
        + sh("Terminal", b.PROOF)
        + table(["File", "What it shows"], [
            ['<a href="/examples/demo/provider.mjs">provider.mjs</a>', "The provider: discovery, consent with a passkey, inbox, approval screen, signed calls"],
            ['<a href="/examples/demo/site.mjs">site.mjs</a>', "The website: metadata, discovery, OAuth with PKCE, messages, call token checks"],
            ['<a href="/examples/demo/README.md">README.md</a>', "What each one implements, section by section, and what it leaves out"]], "Demo files")
        + '<h2>What goes over the wire</h2><p>One example of each message is in ' + link("/developers/schemas", "schemas") + '.</p>'))

    # ---- conformance ----
    readme = re.sub(r"^# .*\n", "", read("conformance/README.md"), count=1).replace("(https://xagentconnect.com/developers/", "(/developers/")
    lists = re.search(r"^### 12\.1 .*?(?=^## 13\.)", b.SPEC.read_text(encoding="utf-8"), re.M | re.S)[0]
    lists = re.sub(r"^### 12\.\d (.*)$", r"## \1 checklist", lists, flags=re.M)
    CONFORMANCE = (intro("Conformance.", "What to check before you say your side speaks xAgentConnect v0.1: a program for part of it, and a list for all of it.")
      + prose('<p class="actions"><a class="btn" href="/' + b.agentkit.KIT + '" download>Download the checker</a></p>' + pandoc(readme)
        + '<p>These lists come from section ' + section("12") + ' of the specification. The sections in brackets apply in full.</p>' + pandoc(lists)))

    # ---- provider starter kit: the guides that travel with it ----
    def kit_guide(file, title, lead):
        guide = re.sub(r"^# .*\n", "", read(file), count=1).replace("(https://xagentconnect.com/developers/", "(/developers/")
        return intro(title, lead) + prose('<p class="actions"><a class="btn" href="/' + b.agentkit.KIT + '" download>Download the kit</a></p>' + pandoc(guide))
    PROVIDER_KIT = kit_guide("provider-kit/README.md", "Become a provider.", "Code to start from, a guide of seven steps, and a check that tells you when it works.")
    # the guide lives in docs/, for GitHub: here its pictures stay behind and its links lead to these pages or to the repository
    platform = re.sub(r"^!\[.*\n\n?", "", re.sub(r"^# .*\n", "", read("docs/integration-guide.md"), count=1), flags=re.M)
    platform = re.sub(r"\(\.\./provider-kit/README\.md", "(/developers/provider-kit", platform)
    platform = platform.replace("(../provider-kit/standalone/README.md", "(/developers/self-hosted").replace("(../spec/xagentconnect-v0.1.md#", "(/developers/specification#").replace("(../GOVERNANCE.md)", "(/governance)")
    platform = platform.replace("](../", "](https://github.com/alanlapid/xagentconnect/blob/main/").replace("(https://xagentconnect.com/", "(/")
    PLATFORM = intro("Multi-agent platforms.", "Keep your models, your orchestrator and your permissions. Give them a front door, with the person in charge.") + prose(pandoc(platform))
    # the same for the guide to mandates, whose links lead to these pages or to the repository
    mandates = re.sub(r"^# .*\n", "", read("docs/mandates-guide.md"), count=1).replace("(../conformance/README.md", "(/developers/conformance").replace("(../provider-kit/README.md", "(/developers/provider-kit")
    mandates = mandates.replace("](../", "](https://github.com/alanlapid/xagentconnect/blob/main/").replace("(https://xagentconnect.com/", "(/")
    MANDATES = intro("Mandates.", "A person signs once what a machine may do at your site, within limits. A draft for version 0.3, to try on your machine.") + prose(pandoc(mandates))
    SELF_HOSTED = kit_guide("provider-kit/standalone/README.md", "Your own provider.", "A handle on your own domain, beside the agent you already run.")

    FAQ = (intro("Questions.", "Short answers. The specification is the reference.")
      + prose('<h2>Starting</h2>' + problems([
            ("Which button do I need?", '<a href="/developers/button">Connect Agent</a> is the standard button. It is reserved for sites that accept a person’s address at any conforming provider, with the website side of the specification behind it. <a href="/developers/connect-with-twoyoo">Link twoyoo</a> is the integration of one provider, live in beta, for twoyoo agents. An integration with one provider uses that provider’s name, never “Connect Agent”.'),
            ("Do I need an SDK?", "For the specification, no: it is HTTPS and JSON over standards your OAuth, A2A and MCP libraries may already cover. Link twoyoo has one for Node, <code>@twoyoo/connect</code>."),
            ("Do I need an account?", "Not for the specification, the kit or these files. Link twoyoo needs a twoyoo account, in closed beta."),
            ("Can a static site do it?", "Both ways need a server that can run code: for secrets, sessions and, if you offer actions, an MCP server. A single function is enough to start."),
            ("Can my coding agent do all of it?", 'It can write and check the code. A person registers the app, sets the secrets and approves with a passkey. <a href="/developers/quickstart">Start here</a>.')])
        + '<h2>Agents</h2>' + problems([
            ("Which agents can connect?", 'Any agent at a provider that speaks v0.1. twoyoo, in beta, is the first one, and also has an integration of its own. <a href="/developers/agents">The choices</a>.'),
            ("Can a self-hosted agent take part?", 'If it is reachable as a public HTTPS provider, yes. <a href="/developers/self-hosted">Run your own provider</a> beside it. Others are an open question for a later version.'),
            ("How is this different from MCP or A2A?", "It uses both. MCP describes and runs actions, A2A carries messages. xAgentConnect fixes how a site finds a person’s agent, gets permission and keeps the person in charge."),
            ("Is it related to AgentConnect?", "No, that is another project. " + link(f"/developers/specification#{anchors['1.1']}", "Related work") + ".")])
        + '<h2>Approval and safety</h2>' + problems([
            ("Can a site act without the person?", "No. v0.1 requires the owner’s approval for every reply and every action, and a provider that conforms sends nothing without it. In version 0.2 every action still needs it, and the owner may sign a standing permission for a few fixed replies. A proposal for 0.3 lets the owner sign once for a few reviewed actions of a machine or an agent, within limits, and end it in one step."),
            ("What comes after v0.1?", f'Version 0.2, which is final: v0.1 plus optional modules, in {second.replace('version 0.2', 'one text')}. Six proposals for 0.3 are open for comments: <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md" rel="noopener noreferrer">mandates</a> for machines and agents, <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md" rel="noopener noreferrer">delegated approvers</a>, <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md" rel="noopener noreferrer">changing provider</a>, <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md" rel="noopener noreferrer">the data for one task</a>, <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md" rel="noopener noreferrer">small teams</a>, and <a href="https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md" rel="noopener noreferrer">people</a> at different providers who write to each other. On the way are both directions, then agent to agent, devices and machines. The '
                '<a href="/roadmap">roadmap</a> has the order.'),
            ("Can my site verify that the person approved?", 'In v0.1 it can verify that the provider sent that exact call. The approval is the provider’s word, so keep your own permissions, and confirm anything irreversible yourself. ' + link(f"/developers/specification#{anchors['9']}", "Section 9") + f". An optional module of {second} lets the owner’s passkey sign the call for your site."),
            ("What does a site learn about the person?", "The handle, an identifier made for that site and what the person approves."),
            ("Are payments covered?", "No. They are outside v0.1.")])
        + '<h2>Using and changing it</h2>' + problems([
            ("What may I do with the text and code?", "The specification is CC BY 4.0. Code, schemas and examples are Apache-2.0."),
            ("Is it stable?", "v0.1 is a draft open for comments. Its changes are few and dated, in the text and in the changelog, and it stays as it is once final. A site and a provider use the highest version both speak. 0.2 is final and does not change: " + second.replace("version 0.2", "its text") + " is v0.1 as it is, plus optional modules. Comments on it are open until 9 to 11 January 2027, and can lead to a version with another number. See the " + link("/developers/changelog", "changelog") + "."),
            ("How do I report a problem or suggest a change?", 'Open an <a href="https://github.com/alanlapid/xagentconnect/issues/new/choose" rel="noopener noreferrer">issue on GitHub</a>, or write to <a href="mailto:legal@xagentconnect.com">legal@xagentconnect.com</a>, with the section and the change you suggest. Report a security weakness <a href="/report-vulnerability">in private</a>. <a href="/governance">Governance</a> says how a change is decided. The ' + link(f"/developers/specification#{anchors['14']}", "open questions") + " are a good place to begin.")])))

    # the website's own changes stay in the repository's file
    log = re.sub(r"^# .*\n", "", read("CHANGELOG.md"), count=1)
    log = re.sub(r"^### Website\n.*", "", log, flags=re.M | re.S)
    log = re.sub(r"^### ", "## ", log, flags=re.M)
    CHANGELOG = intro("Changelog.", "What changed in the specification, the schemas and the tools.") + prose(pandoc(log))

    HOW = intro("How it works.", "Who talks to whom, in what order, and what goes over the wire.") + b.GUIDES_MORE

    nav = [
        ("Start", [("", "Overview"), ("quickstart", "Integrate with your agent"), ("agents", "Which agents can connect"), ("how-it-works", "How it works")]),
        ("Guides", [("button", "Connect Agent button"), ("website", "Website side"), ("provider", "Provider side"), ("provider-kit", "Provider starter kit"), ("self-hosted", "Your own provider"), ("multi-agent", "Multi-agent platforms"), ("mandates", "Mandates (0.3 draft)"), ("connect-with-twoyoo", "Link twoyoo"), ("people", "What people see")]),
        ("Reference", [("specification", "Specification v0.1"), ("schemas", "Schemas"), ("examples", "Examples"), ("mcp", "Setup server (MCP)")]),
        ("Verify", [("security", "Security"), ("conformance", "Conformance"), ("kit", "Kit and checker")]),
        ("More", [("downloads", "Downloads"), ("faq", "FAQ"), ("changelog", "Changelog")]),
    ]
    order = [p for _, ps in nav for p in ps]
    path = lambda s: "/developers" + (f"/{s}" if s else "")

    DOWNLOADS = (intro("Downloads.", "Everything here as files: for your agent, your editor or your archive.")
      + prose(f'<p class="actions"><a class="btn" href="/{BUNDLE}" download>Everything (.zip)</a><a class="btn quiet" href="/llms-full.txt" download>One text file (llms-full.txt)</a></p>'
        + '<h2>For your agent</h2>' + table(["File", "What it is"], [
            ['<a href="/llms-full.txt" download>llms-full.txt</a>', "Every page of this center in one text file"],
            ['<a href="/llms.txt" download>llms.txt</a>', "The index, with the steps only you can do"],
            [f'<a href="/{b.agentkit.SKILL}" download>SKILL.md</a>', "The skill: what to ask, what to run, when it is done"],
            ['<a href="/ask.txt" download>ask.txt</a>', "Facts for an assistant that answers questions about xAgentConnect"],
            [f"<code>{MCP}</code>", link("/developers/mcp", "The setup server") + ", for agents that speak MCP"]], "For your agent")
        + '<h2>Code and data</h2>' + table(["File", "What it is"], [
            [f'<a href="/{BUNDLE}" download>{BUNDLE}</a>', "All pages in Markdown, the text files, skill, schemas, examples, kit, version 0.2 and the drafts for 0.3, with links that work offline"],
            [f'<a href="/{b.agentkit.KIT}" download>{b.agentkit.KIT}</a>', "Checker, provider and website starter kits (previews, not yet for production use), local provider and shop, tests, schemas, examples, the proposals, version 0.2 and the drafts for 0.3"],
            ['<a href="/schemas/index.json" download>schemas/index.json</a>', "The list of schemas and examples, for tools"],
            [f'<a href="/{b.agentkit.HANDLES}" download>handles.json</a>', "Test vectors for handles (3.2): what to accept, the result, and what to refuse"],
            *[[f'<a href="/examples/connect-agent/{f}" download>{f}</a>', d] for f, d in [("server.mjs", "Link twoyoo, complete in one file"), ("package.json", "Its dependencies"), ("env.example", "Its settings")]]], "Code and data")
        + '<h2 id="next">Version 0.2</h2><p>v0.1, unchanged, plus optional modules. Final. There are not yet two independent implementations of it.</p>' + table(["File", "What it is"], [
            ['<a href="/spec/0.2/spec.md" download>spec.md</a>', f'The text, in Markdown. <a href="{V02}">Read it here</a>'],
            ['<a href="/schemas/0.2/index.json" download>schemas/0.2/index.json</a>', "The list of its JSON Schemas, with their addresses"],
            [f'<a href="/{b.agentkit.VECTORS}/index.json" download>vectors</a>', "The list of its test vectors, to run your own code against"],
            [f'<a href="/{b.agentkit.DRAFT}/COVERAGE.md" download>COVERAGE.md</a>', "Each case of each module, and where it is tested"]], "Version 0.2")
        + '<h2 id="drafts-03">The drafts for 0.3</h2><p>JSON Schemas and test vectors of the proposals for 0.3. They are open for comments until 12 January 2027 and can change.</p>' + table(["File", "What it is"], [
            ['<a href="/drafts/v0.3/README.md" download>README.md</a>', "What each file is for, and how to read the vectors"],
            ['<a href="/drafts/v0.3/index.json" download>index.json</a>', "The list for mandates, delegated approvers, small teams, the data for one task and people"],
            ['<a href="/drafts/later/index.json" download>later/index.json</a>', "The list for changing provider"]], "The drafts for 0.3")
        + '<h2>Every page in Markdown</h2><p>Add <code>.md</code> to the address of any page here.</p><ul>'
        + "".join(f'<li><a href="{path(s)}.md" download>{t}</a></li>' for s, t in order if s != "downloads") + "</ul>"))

    OVERVIEW = (intro("Build on xAgentConnect.", "Integrate once. Welcome agents at every conforming provider. The fastest way in is your own coding agent.")
      + prose(snippet("snip-prompt", "Paste this into your coding agent", b.PROMPT)
        + '<p class="actions"><a class="btn" href="/developers/quickstart">Set up your agent</a><a class="btn quiet" href="/' + BUNDLE + '" download>Download everything (.zip)</a></p>'
        + "<p>Claude Code, Cursor, Codex, ChatGPT, Claude, twoyoo or any other: you choose.</p>"
        + '<h2>Choose your path</h2>' + b.PATHS
        + b.START_STEPS
        + '<h2>What is ready</h2>' + rows([
            ("Specification", link("/developers/specification", "v0.1") + ", open for review, with " + link("/developers/schemas", "schemas and an example") + " for every message."),
            ("Version 0.2", f'{second[:-len("version 0.2</a>")]}Its text</a> is final: v0.1, unchanged, plus optional modules. Start with v0.1, and announce 0.2 when you turn on a module that needs it.'),
            ("Something to run", "A " + link("/developers/kit", "kit") + " with a local provider, a shop and a checker. Node 20, no dependencies, no account."),
            ("Something to ship", "The standard " + link("/developers/button", "Connect Agent button") + ", for agents at every conforming provider. For twoyoo agents today, " + link("/developers/connect-with-twoyoo", "Link twoyoo") + ", in beta."),
            ("A say in it", "Who decides, and how to propose a change: " + link("/governance", "governance") + "."),
            ("For machines", link("/llms.txt", "llms.txt") + ", " + link("/llms-full.txt", "llms-full.txt") + ", a " + link("/developers/mcp", "setup server") + ", and every page in Markdown.")])))

    pages = {
        "": ("For developers", "Guides, specification, schemas, examples and tools for building on xAgentConnect, starting with your own coding agent.", OVERVIEW),
        "quickstart": ("Integrate with your agent", "One prompt for Claude Code, Cursor, Codex, ChatGPT, Claude, twoyoo or any agent, and how to check the result.", QUICKSTART),
        "agents": ("Which agents can connect", "The agents a website can welcome with xAgentConnect: at any provider that speaks v0.1, one you host yourself, or twoyoo. What each needs and where it stands.", AGENTS_PAGE),
        "how-it-works": ("How it works", "How xAgentConnect works, step by step: from a handle to an approved call, what goes over the wire and the standards behind it.", HOW),
        "button": ("Connect Agent button", "Build the button for your page, copy the code, and see how to use it: colours, shapes, states, rules and downloads.", b.BUTTON_PAGE),
        "website": ("Website side", "Build the website side of xAgentConnect v0.1: what to publish, how to find a visitor’s agent, send messages and verify each approved action.", b.SITES),
        "provider": ("Provider side", "Build the provider side of xAgentConnect v0.1: discovery, consent, the inbox, the approval screen and signed calls, with the rules that apply.", b.PROVIDERS),
        "provider-kit": ("Provider starter kit", "Give the people who use your agent a handle: reusable code for the provider side of xAgentConnect, with secure defaults, tests and a guide.", PROVIDER_KIT),
        "self-hosted": ("Your own provider", "Run an xAgentConnect provider for yourself, on your own domain, beside the agent you already have: what it needs and how to start it.", SELF_HOSTED),
        "multi-agent": ("Multi-agent platforms", "Connect a multi-agent platform to xAgentConnect: where your orchestrator, permissions and models plug in, how several agents share a connection, and long waits.", PLATFORM),
        "mandates": ("Mandates", "Turn on mandates, a draft for xAgentConnect 0.3: a site, a provider and a device on your machine, in three short files, and how to check yours.", MANDATES),
        "connect-with-twoyoo": ("Link twoyoo", "Tutorial for one provider’s integration: the token exchange and a first message, on localhost.", b.TUTORIAL),
        "people": ("What people see", "What people see when a website connects to their AI agent: what they approve, what a site learns, how to leave and how to try it.", b.PEOPLE),
        "specification": ("Specification v0.1", "The full text of the xAgentConnect v0.1 specification: handles, discovery, authorization, messages, approved actions, security and conformance.", spec),
        "schemas": ("Schemas", "JSON Schemas (2020-12) and an example for every xAgentConnect message on the wire, from client metadata to signed call tokens. Free to download.", SCHEMAS),
        "examples": ("Examples", "A complete Link twoyoo server, and both sides of the specification running locally.", EXAMPLES),
        "mcp": ("Setup server (MCP)", "The MCP server that guides an agent through Link twoyoo: tools, limits and errors.", MCP_PAGE),
        "security": ("Security", "How xAgentConnect stops lookalike handles, injected orders and changed tools: each attack beside the normal flow, and the defence v0.1 requires.", b.SECURITY),
        "conformance": ("Conformance", "Check your xAgentConnect implementation: a program for part of the rules, its options, and the full checklists for providers and websites.", CONFORMANCE),
        "kit": ("Kit and checker", "One download to run xAgentConnect on your machine: the checker, a local provider and shop, JSON Schemas, examples and both starter kits. Node 20 or later.", b.TOOLS),
        "downloads": ("Downloads", "Every xAgentConnect file for your agent, editor or archive: all pages in Markdown, llms-full.txt, the skill, schemas, examples and the kit.", DOWNLOADS),
        "faq": ("FAQ", "Short answers about xAgentConnect: which button to use, accounts and SDKs, which agents can connect, approvals, safety, licences and changes.", FAQ),
        "changelog": ("Changelog", "What changed in xAgentConnect: the history of the specification, its JSON Schemas, the checker and the other tools, version by version.", CHANGELOG),
    }
    assert [s for s, _ in order] == list(pages)

    def shell(s, label, body, n):
        menu = "".join(f"<p>{g}</p><ul>" + "".join(
            f'<li><a href="{path(i)}"{" aria-current=" + chr(34) + "page" + chr(34) if i == s else ""}>{t}</a></li>' for i, t in ps) + ('<li><a href="/governance">Governance</a></li>' if g == "More" else "") + "</ul>" for g, ps in nav)
        contents = [(i, re.sub(r"<[^>]+>", "", t)) for c, i, t in re.findall(r'<h2((?:(?! id=)[^>])*) id="([^"]+)"[^>]*>(.*?)</h2>', body, re.S) if "minor" not in c]
        toc = '<nav class="kctoc" aria-label="On this page"><p>On this page</p><ul>' + "".join(f'<li><a href="#{i}">{t}</a></li>' for i, t in contents) + "</ul></nav>" if len(contents) > 1 else ""
        fold_toc = f'<details class="toc kcfold"><summary>On this page</summary>{toc.replace(" aria-label=" + chr(34) + "On this page" + chr(34), " aria-label=" + chr(34) + "Contents" + chr(34)).replace("<p>On this page</p>", "")}</details>' if toc else ""
        around = "".join(f'<a class="{c}" href="{path(order[k][0])}"><span>{w}</span>{order[k][1]}</a>' for k, w, c in ((n - 1, "Previous", "prev"), (n + 1, "Next", "next")) if 0 <= k < len(order))
        return f"""<div class="kc wrap">
<div class="kcside"><div class="kcsearch" id="kc-search" hidden><label class="sr" for="kc-q">Search the developer pages</label><input type="search" id="kc-q" placeholder="Search" autocomplete="off" spellcheck="false" aria-controls="kc-results"><kbd aria-hidden="true">/</kbd><p class="sr" id="kc-count" role="status"></p><ul id="kc-results" hidden></ul></div>
<details class="kcmenu"><summary><span>Developers</span> {label}</summary><nav aria-label="Developer pages">{menu}</nav></details>
<nav class="kcnav" aria-label="Developers">{menu}</nav></div>
<div class="kcmain"><p class="kctools"><button type="button" class="kcbtn" id="kc-copy" data-md="{path(s)}.md" hidden>Copy as Markdown</button><a class="kcbtn" href="{path(s)}.md" download>Download .md</a><a class="kcbtn" href="/{BUNDLE}" download>All docs (.zip)</a></p>
{fold_toc}{body}
<nav class="kcaround" aria-label="Previous and next">{around}</nav></div>
<div class="kcrail">{toc}</div>
</div>"""

    entries, groups = [], [(g, [f"developers/{s}.html" if s else "developers.html" for s, _ in ps]) for g, ps in nav]
    (b.OUT / "developers").mkdir(exist_ok=True)
    for old in (b.OUT / "developers").iterdir():
        old.unlink()
    for n, (s, label) in enumerate(order):
        title, desc, body = pages[s]
        body = finish(body, O)
        entries += index_of(path(s), label, body)
        name = f"developers/{s}.html" if s else "developers.html"
        b.INDEXED.append(name)
        b.page(name, f"{title} · xAgentConnect", desc, body, "kcpage" + (" doc" if s == "specification" else ""), base="/", frame=shell(s, label, body, n))
    (b.OUT / "developers" / "search.json").write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for old in MOVED:
        for ext in (".html", ".md"):
            (b.OUT / (old + ext)).unlink(missing_ok=True)
    return groups
