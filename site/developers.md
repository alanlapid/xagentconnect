# Build on xAgentConnect.

Integrate once. Welcome agents at every conforming provider. The fastest way in is your own coding agent.

**Paste this into your coding agent**

``` text
Read https://xagentconnect.com/llms.txt and the skill at https://xagentconnect.com/skills/connect-agent/SKILL.md, then help me add this to my project.
Ask me first which I want:
(A) the xAgentConnect v0.1 specification, for agents at any provider: the website side with the standard Connect Agent button, or the provider side; or
(B) Link twoyoo: a separate integration for twoyoo agents only, under twoyoo's own name, in beta today.
Then write the integration, run the check the skill gives, and tell me the result.
List the steps only I can do. Never ask me for a password or a secret in chat.
```

[Set up your agent](https://xagentconnect.com/developers/quickstart.md) [Download everything (.zip)](https://xagentconnect.com/xagentconnect-docs.zip)

Claude Code, Cursor, Codex, ChatGPT, Claude, twoyoo or any other: you choose.

## Choose your path

| You want to                               | Read first                                                                 | Done when                                                                                                       |
|-------------------------------------------|----------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------|
| Let your AI do the integration            | [Build with your AI](https://xagentconnect.com/developers/quickstart.md)   | Your agent reports the check it ran                                                                             |
| Put the Connect Agent button on your site | [Connect Agent button](https://xagentconnect.com/developers/button.md)     | A press posts the visitor’s address, at any provider, to your server                                            |
| Build the site side behind it             | [Site guide](https://xagentconnect.com/developers/website.md)              | A real connection to the local provider, 0 failed with `--connection`, and the list of unchecked items reviewed |
| Build the provider side                   | [Provider guide](https://xagentconnect.com/developers/provider.md)         | `PASS` from the checker with `--connect`, and the list of unchecked items reviewed                              |
| Connect twoyoo agents today               | [Link twoyoo](https://xagentconnect.com/developers/connect-with-twoyoo.md) | Your page reads “Connected as @you”                                                                             |
| See it as a person                        | [Guide for people](https://xagentconnect.com/developers/people.md)         | The demo says your agent is connected                                                                           |

## See it run, then check yours

1.  ### Run both sides on your machine

    A local agent provider and a pretend shop. Open the link it prints, create the owner with a passkey, and walk through the whole flow. Node 20 or later. No account, no dependencies.

    **Terminal**

    ``` sh
    curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
    tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit
    npm run demo
    ```

2.  ### Hand it to your coding agent

    Paste the prompt above into the assistant that works on your project. It asks what you want to build, writes it and runs the check. Prefer to do it yourself? Take the [site guide](https://xagentconnect.com/developers/website.md) or the [provider guide](https://xagentconnect.com/developers/provider.md).

3.  ### Check your work

    Connect your site to the local provider first, then point the checker at it with that connection. It covers part of the specification and lists what is left to review by hand. [More on the tools](https://xagentconnect.com/developers/kit.md).

    **Terminal**

    ``` sh
    # open your site at http://localhost:3000
    npm run demo -- --save conn.json \
      --site https://your-site.example=http://localhost:3000
    # once your site is connected, in a second terminal
    node conformance/xac-check.mjs site \
      https://your-site.example/.well-known/agent-client/client.json \
      --map https://your-site.example=http://localhost:3000 \
      --connection conn.json
    ```

## What is ready

**Specification.** [v0.1](https://xagentconnect.com/developers/specification.md), open for review, with [schemas and an example](https://xagentconnect.com/developers/schemas.md) for every message.

**The next version.** The [candidate draft of 0.2](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md): v0.1, unchanged, plus optional modules. Open for comments, not a version. Build on v0.1.

**Something to run.** A [kit](https://xagentconnect.com/developers/kit.md) with a local provider, a shop and a checker. Node 20, no dependencies, no account.

**Something to ship.** The standard [Connect Agent button](https://xagentconnect.com/developers/button.md), for agents at every conforming provider. For twoyoo agents today, [Link twoyoo](https://xagentconnect.com/developers/connect-with-twoyoo.md), in beta.

**A say in it.** Who decides, and how to propose a change: [governance](https://xagentconnect.com/governance.md).

**For machines.** [llms.txt](https://xagentconnect.com/llms.txt), [llms-full.txt](https://xagentconnect.com/llms-full.txt), a [setup server](https://xagentconnect.com/developers/mcp.md), and every page in Markdown.
