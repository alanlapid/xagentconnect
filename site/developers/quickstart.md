# Integrate with your agent.

Pick the agent you already work with and paste one prompt. It does the programming. The decisions and the approvals stay yours.

## 1. Paste the prompt

### Claude Code

Open it in your project and paste the prompt. It edits the files and runs the checks.

**Prompt for Claude Code**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

#### Give it the tools too (optional)

**Terminal, in your project**

``` sh
claude mcp add --transport http xagentconnect https://xagentconnect.com/api/mcp
mkdir -p .claude/skills/connect-agent
curl -fsS -o .claude/skills/connect-agent/SKILL.md \
  https://xagentconnect.com/skills/connect-agent/SKILL.md
```

For Link twoyoo, the setup server asks you each decision and generates the code. For both, the skill tells it what to run and when it is done.

### Cursor

Open your project, start the agent and paste the prompt.

**Prompt for Cursor**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

#### Give it the tools too (optional)

**.cursor/mcp.json**

``` json
{
  "mcpServers": {
    "xagentconnect": {
      "url": "https://xagentconnect.com/api/mcp"
    }
  }
}
```

**Terminal, in your project**

``` sh
mkdir -p .cursor/skills/connect-agent
curl -fsS -o .cursor/skills/connect-agent/SKILL.md \
  https://xagentconnect.com/skills/connect-agent/SKILL.md
```

Its own documentation now also calls it Grok Build. The folder names are the same.

### Codex

Start it in your project and paste the prompt.

**Prompt for Codex**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

#### Give it the tools too (optional)

**Terminal, in your project**

``` sh
codex mcp add xagentconnect --url https://xagentconnect.com/api/mcp
mkdir -p .agents/skills/connect-agent
curl -fsS -o .agents/skills/connect-agent/SKILL.md \
  https://xagentconnect.com/skills/connect-agent/SKILL.md
```

**Or in ~/.codex/config.toml**

``` text
[mcp_servers.xagentconnect]
url = "https://xagentconnect.com/api/mcp"
```

### ChatGPT

It guides you and writes each file; you, or a coding agent, put them in the project.

**Prompt for ChatGPT**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
You cannot open my project: give me one whole file at a time, with its path, and the exact
command to check it. If you cannot open those links, tell me and I will attach llms-full.txt.
```

#### Connect the setup server (optional)

Plugins, the plus button, **Add custom MCP server**. Paste `https://xagentconnect.com/api/mcp`, choose no authentication, then **Create as a plugin**. Your plan or workspace must allow custom servers.

### Claude

On the web or desktop, it guides you and writes each file; you, or a coding agent, put them in the project.

**Prompt for Claude**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
You cannot open my project: give me one whole file at a time, with its path, and the exact
command to check it. If you cannot open those links, tell me and I will attach llms-full.txt.
```

#### Connect the setup server (optional)

Customize, Connectors, Add, **Add custom connector**. Paste `https://xagentconnect.com/api/mcp` and choose no sign-in.

### twoyoo

twoyoo is one handle designed to bring the others together: people, sites and agents reach the same @, and you can work with it from the assistant you already use. For the code, pair it with any coding agent here. This prompt adds the Link twoyoo integration to your site.

**Prompt for twoyoo**

``` text
Add the Link twoyoo integration (for twoyoo agents) to my project.
Read the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md and follow option B.
Start on http://localhost:3000, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

#### Use your @ from your assistant

**For example, in Claude Code**

``` sh
claude mcp add --transport http twoyoo https://twoyoo.com/api/mcp/owner
```

Any assistant that accepts a custom MCP server can use that address. You sign in with your passkey; the assistant reads and drafts, and approval stays with you in twoyoo. twoyoo is in closed beta and admits testers one by one: [ask for your @](https://twoyoo.com/#claim).

### Another agent

Any agent that can read a page or a file can do this. Paste the prompt.

**Prompt for Another agent**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

#### What it can use

**It speaks MCP.** Streamable HTTP, no sign-in: `https://xagentconnect.com/api/mcp`

**It loads skills.** [SKILL.md](https://xagentconnect.com/skills/connect-agent/SKILL.md), usually in `.agents/skills/connect-agent/`

**It cannot open links.** Attach [llms-full.txt](https://xagentconnect.com/llms-full.txt), or the [whole bundle](https://xagentconnect.com/xagentconnect-docs.zip).

## 2. Tell it what to build

The prompt makes your agent ask. These are the answers.

| Answer               | What you get                                                                                                                                                                     | Who can connect                            | By hand                                                                    |
|----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------|----------------------------------------------------------------------------|
| A. The website side  | The standard [Connect Agent button](https://xagentconnect.com/developers/button.md), and what is behind it: your site finds and reaches an agent from the handle its owner types | Any agent at a provider that speaks v0.1   | [Website side](https://xagentconnect.com/developers/website.md)            |
| A. The provider side | The agents you host become reachable from any site                                                                                                                               | Any site that speaks v0.1                  | [Provider side](https://xagentconnect.com/developers/provider.md)          |
| B. Link twoyoo       | A button that names twoyoo, a verified identity and a first message                                                                                                              | People with a twoyoo agent, today, in beta | [Link twoyoo](https://xagentconnect.com/developers/connect-with-twoyoo.md) |

## 3. Do your part

**For Link twoyoo.** A twoyoo account with an @ and a passkey, and your app registered at [twoyoo.com/developers](https://twoyoo.com/developers). twoyoo is in closed beta: [ask for your @](https://twoyoo.com/#claim).

**For the specification.** Nothing to sign up for. The local demo asks you to create a passkey in the browser.

**Secrets.** Put them in your own environment. Never in a chat.

**Approvals.** You approve the connection, and each action, yourself.

**Going public.** Your site proves its domain with a file. Link twoyoo also takes a DNS record.

## 4. Check the result

**Done when** your agent shows you the check it ran and its output.

| You built                    | The check                                                          | It is right when                                                                                                                               |
|------------------------------|--------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------|
| Link twoyoo                  | `curl -s http://localhost:3000/ | grep -c 'id="link-twoyoo"'`      | It prints `1`, and your page reads “Connected as @you” after you confirm                                                                       |
| The website or provider side | [The checker](https://xagentconnect.com/developers/conformance.md) | With a real connection to the local counterpart, it reports `0 failed` with `--connection`, and you have reviewed what it lists as not checked |

## See what your visitors will see

Press **Connect Agent**, top right: pick a name, approve with a passkey, done. It is a demo with a demo provider, and optional: the prompts and files work without it.
