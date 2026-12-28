"""The page of the optional provider directory. The list inside it, the index for tools and the logos are written by
directory/lib/publish.mjs from providers/: build.py runs it at the end, and the daily workflow runs it alone."""
import json, pathlib, subprocess

ROOT = pathlib.Path(__file__).resolve().parent
RULES = json.loads((ROOT / "directory" / "rules.json").read_text(encoding="utf-8"))
REPO_URL = "https://github.com/alanlapid/xagentconnect"
TITLE = "Provider directory · xAgentConnect"
DESC = "Agent providers that asked to be listed, passed the checks of xAgentConnect and completed a real test connection. Optional: agents connect without it."

ENTRY = """{
  "$schema": "https://xagentconnect.com/directory/provider.schema.json",
  "name": "Example Agents",
  "domain": "provider.example",
  "website": "https://provider.example/",
  "description": "Personal agents for people who like their inbox quiet.",
  "logo": "https://provider.example/logo.png",
  "contact": "support@provider.example",
  "test_handle": "check@provider.example"
}"""

def body(intro, rows, code, sh):
    days = RULES["delistAfterDays"]
    ext = lambda href, t: f'<a href="{href}" rel="noopener noreferrer">{t}</a>'
    return ('<link rel="stylesheet" href="/directory/directory.css">'
        + intro("Provider directory.", "Agent providers that asked to be here and proved a real connection. A place to find one, never a condition to connect.")
        + '<section class="wrap prose"><div class="donebox"><p><b>Being listed is never required.</b> The domain in a handle already names its provider, so an agent at any conforming provider connects, listed or not. A site must not refuse a handle because its provider is missing here.</p></div>'
        '<h2 id="providers">Providers</h2><div class="nomd"><!-- directory:start --><!-- directory:end --></div>'
        '<p class="small">In alphabetical order. Nobody pays to appear, and there are no featured places. For tools: <a href="/directory/index.json">index.json</a>.</p>'
        '<h2 id="list">List your provider</h2><p>Your domain does the asking. No account with us and no fee. The checks run by themselves, and one real connection, made together, completes the listing.</p>'
        '<h3 id="step-file">1. Publish one file</h3><p>Serve it at <code>/.well-known/xagentconnect-provider.json</code> on the domain of your handles. It proves that you control the domain, and it is the text of your listing.</p>'
        + code("https://provider.example/.well-known/xagentconnect-provider.json", ENTRY)
        + '<p>The logo is optional: a square PNG of 128 to 1024 pixels, up to 256 KB. The test handle is optional too: with one, the checks also cover discovery, the agent card and the inbox. Everything in the file is public, so use a support page or a role mailbox as the contact, and a handle made for tests. <a href="/directory/provider.schema.json">JSON Schema</a>.</p>'
        '<h3 id="step-submit">2. Tell us the domain</h3><p>' + ext(f"{REPO_URL}/issues/new?template=provider-listing.yml", "Open the form on GitHub") + ' and write it there. Prefer a pull request? Add the same text as <code>providers/your-domain.json</code>.</p>'
        '<h3 id="step-answer">3. Read the answer</h3><p>The checks start by themselves and the result arrives as a comment: ready for the last step, or exactly what to fix. Fix it and they run again.</p>'
        '<h3 id="step-connect">4. Make a real connection</h3><p>A program can read what a provider publishes; only a person with a passkey can approve. So the last step is a live run of the <a href="/developers/conformance#provider">conformance checker</a> with <code>--connect</code>:</p>'
        '<ul><li>Run it yourself first, until it ends in <code>PASS</code>, and say so in your submission.</li><li>We run it from our side and send its link to the contact in your file.</li><li>You follow it for a few minutes with your own passkey: four connections, one message to answer and, if you offer actions, one action to approve.</li></ul>'
        '<p>The listing rests on the run that we make, because a report says as much as whoever ran it. When it passes, the next check lists you.</p>'
        '<h2 id="checks">What is checked</h2>' + rows([
            ("Your domain", "The file is on it, served over HTTPS with no redirect."),
            ("Your listing", "Plain text, your own addresses, and a logo that is only an image."),
            ("Your name", "It does not look like a listed provider or a protected well-known name, whatever the alphabet."),
            ("Your provider", 'The <a href="/developers/conformance">conformance checker</a> runs against your domain with no failures: what a provider publishes and what it has to refuse.'),
            ("A real connection", "The same checker, with a person: consent, tokens, renewal, revocation, messages and signed calls. It has to end in a pass.")])
        + '<p>Fixed rules decide, the same for everyone. No AI model reads or judges a submission, and the ' + ext(f"{REPO_URL}/tree/main/directory", "rules and the code") + ' are open.</p>'
        '<h2 id="means">What a listing says</h2><p>The domain asked to be listed, passed the automated checks on the date shown, and completed a real test connection on the other. The daily checks repeat the automated part, not the connection. Choosing a provider is still your decision: a listing is not a certification, an audit or an endorsement.</p>'
        '<h2 id="stay">Staying, changing, leaving</h2>' + rows([
            ("Every day", "The automated checks repeat."),
            ("If they stop passing", f"The listing says so after {RULES['markAfterFailures']} daily checks and you get a message on your submission. After {days} days without passing, it leaves the directory. Existing connections are not affected."),
            ("To change it", "Edit the file on your domain. The directory follows at the next check."),
            ("To leave", f'Set <code>"listed": false</code> in the file. To return, take it out and submit the domain again. A connection tested in the last {RULES["listing"]["evidenceDays"]} days still counts.')])
        + '<h2 id="report">Report or appeal</h2><p>Impersonation, a trademark, abuse, or a name refused by mistake: ' + ext(f"{REPO_URL}/issues/new?template=provider-dispute.yml", "open a report") + ' or write to <a href="mailto:legal@xagentconnect.com">legal@xagentconnect.com</a>. A person decides these.</p>'
        '<h2 id="tools">For sites and tools</h2><p><a href="/directory/index.json">index.json</a> holds the same list, and any page may read it. A site that uses it to offer providers still shows the field for a handle first, prefers nobody and says so if a place is paid (<a href="/developers/specification#66-people-without-a-handle">section 6.6</a>). The specification itself keeps no registry.</p></section>')

def publish():
    subprocess.run(["node", str(ROOT / "directory" / "cli.mjs"), "publish"], check=True)
