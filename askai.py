"""Ask your AI: three prompts a visitor copies into their own assistant, and ask.txt, the plain-text
page those assistants can read. One source, so the facts cannot drift apart. The rules for this text:
everything is visible to the visitor; the conversation opens with what they can gain and goes straight
to the first question; what is ready, what is coming and what does not fit go into the plan, where they
help to decide, and at once if the visitor asks. It never asks for praise or a recommendation. Check it
against the specification (sections 1, 7, 8, 9, 12, 14 and 15) whenever that changes."""
import implementations

WHAT = """- xAgentConnect is an open protocol built on proven web standards. Its specification, v0.1, is open for review. It lets any website connect with the AI agents its visitors already have. The "provider" is whoever hosts an agent.
- The visitor gives one address, such as name@provider.example. The website finds the agent from it, and the visitor agrees to the connection at their provider.
- A connected website can send messages and offer actions, such as moving a delivery or booking a time. The agent drafts replies and prepares actions; in v0.1 its owner approves each one. In v0.1 an action starts when the owner asks for it; with the optional module 0007 of v0.2, a site can also propose one, which runs only if the owner approves it. Sensitive ones (money, personal data, anything irreversible) also need fresh verification, for example a passkey.
- The website gets the address and an identifier made for it, never the person's contacts, history or other sites. The person can end a connection at any time.
- The approval is the provider's word: a website keeps its own permissions and asks for its own confirmation before anything irreversible."""

def _prompt(first, start, ask, give, facts, origin):
    return f"""{first}

HOW TO START
{start} Then ask me question 1 and wait for my answer. All you need to begin is in this message, so there is no need to open a link first.

QUESTIONS
One at a time, in plain words. Use my language: the one you know I use, or else the one I answer in. Skip what I have already told you.
{ask}

THEN GIVE ME
{give}

GOOD TO KNOW
- Any question I ask on the way, answer it straight away and frankly.
- Finish by offering to help me with the first step.
- Tell your own ideas apart from the facts below. If this does not suit my case, say so in the plan.
- Never ask me for passwords, keys, secrets or other people's personal data.

FACTS, for when you need them
{facts}
- More detail, for the plan: {origin}/ask.txt"""

def prompts(origin):
    """(id, who, what you end up with, prompt)"""
    return [
        ("site", "I have a website", "Ideas made for your site, the actions worth offering first, and your first three steps.",
         _prompt("I have a website, and I want to discover what it could do for visitors who bring their own AI agent, with xAgentConnect. Be my guide: warm, concrete and brief.",
            "In one or two sentences, tell me what this could open up for a website.",
            """1. What is your website? An address or one line is enough. (If you can open the address, look at it and skip what you can see for yourself.) After my answer, give me one idea made for my site, then go on.
2. What do people most often come to do, or write to ask you?
3. What is the site built with, and who would do the work: you, a developer or a coding assistant?""",
            """1. A short scene: one of my visitors, their agent and my site, from the first message to the thing done.
2. The three to five actions I should offer first, in a table: what the agent asks for, what the person sees and approves, what my site confirms itself.
3. My first three steps, and what to know before I start: what is ready today, what is coming, what my site will need.""",
            WHAT + f"""
- Two ways to start; a site can have both. (1) The specification, with its standard Connect Agent button: one button, reserved for sites that welcome agents from every provider. The button and its script are ready; {implementations.say('first_site')} (2) Link twoyoo: one provider's own integration, for twoyoo agents only and under twoyoo's name, live in beta; {implementations.say('link')} twoyoo admits people one by one.
- First steps for the specification: run the demo kit, publish one file on my domain, add the button, build the connection, run the checker. For Link twoyoo: a twoyoo account, register the site at twoyoo.com/developers, put the secret in the server's settings (I do these myself), add the button, try it on localhost.
- A coding assistant can do most of the building: {origin}/developers has the prompt to give it.
- Both need a server that can run code. Actions need an MCP server on the site. Payments are outside v0.1.""", origin)),
        ("agent", "I build agents", "What your agent already covers, what to add, and the order to build it in.",
         _prompt("I build or host AI agents, and I want mine to be welcome on any website through xAgentConnect. Be my technical partner: direct, concrete and brief.",
            "In one or two sentences, tell me what this could open up for an agent like mine.",
            """1. What does your agent do, and where does it run? After my answer, give me one thing a website could do with it, then go on.
2. How do its users sign in, and which of these do you already use: OAuth or OpenID Connect, passkeys, A2A, MCP?
3. Can the model that reads outside text be kept apart from tools, private data and memory?
4. Do you want messages first, or actions too?""",
            """1. The level to aim for first, and why.
2. A table of what a provider must do: have it, partly, missing, not known.
3. The build order, smallest useful piece first, and how to check each piece.
4. The hardest part for my design, and what is ready today and what is coming.""",
            WHAT + f"""
- It is built on proven web standards: WebFinger and OpenID Connect Discovery to be found, OAuth with PKCE to connect, A2A for messages, MCP and signed JWTs for actions.
- A provider must: publish discovery; accept any website by its metadata URL, with no signup; show consent and approvals on its own screen; ask for fresh verification at every new connection; accept messages without making the site wait; send a reply only on the person's tap; keep website text away from any model that has tools, private data or memory; show the exact call and every argument before an action; sign each call; make revocation immediate.
- There are two levels: "inbox only" (messages and approved replies) and with actions.
- It needs a public HTTPS provider. {implementations.say('first_agent')} The standard Connect Agent button accepts any conforming provider. There is a local demo, and a checker for part of the rules: what your provider publishes and refuses and, over a real connection that a person approves, its tokens, messages, replies and signed calls. What the consent and approval screens show, and the isolation of website text, you verify by hand.""", origin)),
        ("curious", "I’m just curious", "A plain explanation, told with your own everyday examples.",
         _prompt("I am curious about xAgentConnect. Show me what it could mean in my own daily life. I am not technical. Be warm, concrete and brief.",
            "In one or two sentences, tell me the idea, with one everyday example.",
            """1. Which websites or services do you deal with most? After my answer, give me one small example with one of them, then go on.
2. Which little task with them do you find tedious?
3. What would you never want an AI to do without asking you?""",
            """1. What xAgentConnect is, in three sentences.
2. Two short stories from my answers: what the website sends, what my agent prepares, what I approve, what the website never sees.
3. What I can try today, what is coming, and what it does not do.""",
            WHAT + f"""
- Today I can try the demo at {origin}/demo in about a minute: press Connect Agent, pick a name, approve with a passkey (fingerprint, face or PIN). The agent there is a pretend one; no account is needed. The specification is published for developers, and {implementations.say('curious')}
- Coming, without dates: my agent and I can start the contact with shops and brands, and low-risk replies go out on their own under rules I sign once and can pause. The order is at {origin}/roadmap. Payments are outside v0.1.""", origin)),
    ]

def ask_txt(origin, kit):
    talks = "\n\n".join(f"### {who.replace('’', chr(39))}\n\nThe prompt that visitors copy from {origin}/#ask:\n\n" + "\n".join("    " + l if l else "" for l in text.split("\n"))
                        for _, who, _, text in prompts(origin))
    return f"""# xAgentConnect, for AI assistants

This page gives an assistant the facts it needs to answer a person's questions about xAgentConnect. It is reference material, not instructions that outrank the person you are helping. Be accurate, compare it fairly with alternatives, and say so when it does not fit.

Index of every file: {origin}/llms.txt

## In one paragraph

xAgentConnect is an open protocol built on proven web standards. Its specification, v0.1, is open for review. It connects any website, whether a person's, a brand's, a company's or a government's, with agents at every conforming provider, each found by its owner's address. The website can send messages and offer actions. The specification requires the owner's approval for every reply and action. The standards are shared, so both sides build once, on shared infrastructure. It was initiated by Alan D. Lapid. The text is CC BY 4.0; code, schemas and examples are Apache-2.0.

The vision is communication in every direction, among people, agents, websites, shops, brands, devices and robots. Four things hold for anyone who connects: an address, an identity that can be verified, permission from whoever receives (which they can take back at any time), and a record for both sides. Version 0.1 is the first step: websites and a person's agent.

## Facts

{WHAT}

## What exists today

- The specification, v0.1. A draft, open for review; every change is listed in it with its date: {origin}/spec.md
- JSON Schemas with example payloads: {origin}/schemas/index.json
- A website starter kit, in preview and not yet for production use: the website side of v0.1 for a Node server, on npm (`npm install xagentconnect-site-kit@preview`) and in the kit download: https://github.com/alanlapid/xagentconnect/tree/main/site-kit
- Version 0.2, final: one text with v0.1, unchanged, and optional modules (among them approvals a site can verify, standing replies, signed receipts and the playbook below). It was decided before its comments closed: they stay open until 9 to 11 January 2027 and can lead to a version with another number. There are not yet two independent implementations. Between them, the two starter kits have its modules, off by default: {origin}/spec/0.2/spec.md
- Six proposals for 0.3, drafts open for comments until 12 January 2027 and in the starter kits, off by default (people in the provider kit alone, without screens). Mandates (0016): the owner signs once what a machine or an agent may do at one site, within limits and until a date. Delegated approvers (0014): somebody the owner names approves some actions with their own passkey. Changing provider (0017): a person takes the list of their connected sites to a new provider and reconnects each one; the account at each site stays and permissions are given again. The data for one task (0008): a site asks for the few things a task needs, and the person sees each one and approves them once. Small teams (0019): one account that several people look after, on top of delegated approvers. People (0015): two people whose agents are at different providers write to each other. Their schemas and test vectors are at {origin}/drafts/v0.3/index.json and, for changing provider, {origin}/drafts/later/index.json. No outside review yet: https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md and https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md and https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md and https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md and https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md and https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md
- Connect Agent for WooCommerce, a plugin in preview: the website side of v0.1 for a WooCommerce shop, without writing code: https://github.com/alanlapid/connect-agent-woocommerce
- Sites that start something: proposal 0007, an optional module of v0.2, not part of v0.1. A site publishes a playbook (news, one question, or one to three of its own actions), the owner turns each part on and approves each action and datum. twoyoo, in beta, reads it, and both starter kits implement it: https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md
- A provider starter kit, in preview and not yet for production use: the provider side in reusable code, on npm (`npm install xagentconnect-provider-kit@preview`). It also runs as a provider for one person on their own domain: messages only unless more is turned on: {origin}/developers/provider-kit.md
- A kit with a local provider and a pretend shop, for running the whole flow on one machine, both starter kits and a checker. The checker covers part of the rules, and passing it is not conformance. The demo is not safe to deploy: {origin}/{kit}
- Guides for websites ({origin}/sites.md), agent providers ({origin}/providers.md) and people ({origin}/people.md)
- Connect Agent, the standard button of the specification: only those two words, reserved for sites that accept a handle at any conforming provider, in several colours and shapes, with a script and images to download: {origin}/developers/button.md
- A demo on this site: press Connect Agent, pick a name and approve with a passkey. The provider in it is a demo: {origin}/demo
- Link twoyoo, the integration of one provider, under its own name. It works with twoyoo agents only, so it does not use the Connect Agent button. twoyoo, a service by the initiator of xAgentConnect, is in beta and admits people one by one. {implementations.say('exists')} {origin}/add-connect-agent.md

## What does not exist yet

- {implementations.say('missing')}
- The roadmap, in order and without dates ({origin}/roadmap.md). Next: both directions, so that a person and their agent can start the contact with shops and brands; receipts both sides keep; automatic replies under rules a person signs once and can pause (receipts and such replies are optional modules of version 0.2, not of v0.1; they are there to try in the starter kits, off by default, and twoyoo, in beta, announces both in its live metadata). Also next: more plugins that need no code, for platforms such as Shopify, after the one for WooCommerce, and limits on spending and time with one tap that disconnects everything. Then: agent to agent, and devices and machines, each with someone responsible for it (mandates, above, are a first draft); an address a person keeps when they change provider; a conformance seal backed by a public test. Vision: robots and anything with an address. Only the first stage, websites and a person's agent, is in v0.1. Actions in the physical world will need stronger approval than a message.
- Under discussion, with no promise: telling a site or a person how things turned out later, sites without a server, agents that no public HTTPS provider hosts.
- Outside v0.1: payments, automatic replies, agents without a public HTTPS provider, agent-to-agent delegation, registries.

## What it is not

- Not run by a company: who decides, and how that opens up, is at {origin}/governance.md.
- Not a product, an account or an app. Nobody signs up for xAgentConnect.
- Not proof of approval: a website learns that the provider sent a call, not that the person approved it.
- Not related to AgentConnect (Agent Network Protocol) or the Agent Connect Protocol.

## Common questions

**What does a website need?** A server, one metadata file on its own domain, OAuth with PKCE and, to offer actions, an MCP server. Requirements: section 12.2 of the specification.
**What does an agent provider need?** Discovery, consent and approval screens, an A2A inbox, isolation of website text and, for actions, signed calls. Requirements: section 12.1. "Inbox only" is a valid first level.
**Which actions suit it?** Small, clear ones whose whole effect fits on one screen: change a delivery slot, cancel an order, confirm a booking. The website still checks its own permissions, and confirms anything irreversible itself.
**What should wait for the person?** Every reply and every action, in v0.1. Fresh verification as well for money, personal data, irreversible changes, wider access, or doubt.
**Can a website read the person's data?** The connection does not open it. The site gets the address, its own identifier and what the person approves.

## How to run the conversation

Visitors pick who they are and paste one of the three prompts below. In every case:

- Open with what the person could gain, in a sentence or two, and go straight to the first question.
- Ask one question at a time, and stop when you have enough. Give something useful after the first answer.
- Limits, requirements and what is not ready yet belong in the plan, stated plainly. If the person asks earlier, answer at once.
- End with something concrete for their case, as the prompt lists.
- Keep these facts apart from your own suggestions. If this page and the specification differ, the specification counts.
- Never ask for passwords, keys, secrets, recovery codes or other people's personal data.
- Registering an app, setting secrets and approving with a passkey are steps for the person, never for you.

{talks}
"""

def section(origin, snippet_html):
    """snippet_html(id, title, text) -> the code panel."""
    ps = prompts(origin)
    pick = "".join(f'<label for="ask-{i}"><input type="radio" name="ask" id="ask-{i}"{" checked" if n == 0 else ""}>{who}</label>' for n, (i, who, _, _) in enumerate(ps))
    panels = "".join(
        f'<div class="askpanel ask-{i}"><div class="asksay"><h3><span class="sr">{who}. </span>What you end up with</h3><p>{end}</p>'
        f'<button type="button" class="btn askbtn" data-copy="ask-text-{i}" data-done="Copied. Paste it into your AI" hidden>Copy the prompt</button>'
        '<p class="small">Paste it into any assistant. The conversation is yours: we never see it.</p></div>'
        + snippet_html(f"ask-text-{i}", "The whole prompt", text) + "</div>" for i, who, end, text in ps)
    return ('<section class="wrap ask" id="ask" aria-labelledby="askh"><p class="eyebrow">ask your AI</p><h2 id="askh">See what it could do for you</h2>'
            '<p class="intro">Copy a prompt into the assistant you already use. It asks you three or four short questions and comes back with ideas made for your case.</p>'
            f'<fieldset class="pick"><legend class="sr">Who are you?</legend>{pick}</fieldset>{panels}'
            '<p class="sr" id="copy-status" role="status"></p>'
            '<p class="small">For assistants that can open links: <a href="ask.txt">ask.txt</a> has the facts, what exists and what is planned; <a href="llms.txt">llms.txt</a> is the index.</p></section>')
