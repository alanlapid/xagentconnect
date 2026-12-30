# Multi-agent platforms.

Keep your models, your orchestrator and your permissions. Give them a front door, with the person in charge.

For teams that already have a multi-agent platform: their own models, orchestrator, permission system and long workflows.

You keep all of it. xAgentConnect gives it a front door: a handle that any website can connect to, on your domain, on your machines, with the person in charge.

**Status.** Protocol v0.1, a draft open for review. Provider kit in preview: build and test on it today, not yet for production use. The commands and the bridge below were run on 25 December 2026, step 6 against a provider on the same machine. What is marked `0.1.0-preview.3` needs that version of the kit or a later one.

## What it adds

xAgentConnect carries messages with A2A and actions with MCP. It adds what two parties that have never met still have to agree on.

|                          | [A2A 1.0](https://a2a-protocol.org/v1.0.0/specification) | [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) | xAgentConnect v0.1                                                  |
|--------------------------|----------------------------------------------------------|----------------------------------------------------------------------------|---------------------------------------------------------------------|
| **Finds**                | an agent, by its domain, a catalogue or a known address  | the tools of a server                                                      | a person's agent, from their handle                                 |
| **Who opens the door**   | the agent's server, by its own policy                    | the server's authorization, if it uses one                                 | the person, with a passkey, at their provider                       |
| **A reply**              | sent when the agent decides                              | not its purpose                                                            | sent when the person approves that text                             |
| **An action**            | a task the agent accepts                                 | a tool call; a human in the loop is recommended                            | one exact call, approved by the person, then signed by the provider |
| **Inside your platform** | a good fit                                               | a good fit                                                                 | not needed                                                          |

Between your own agents, keep what you have. Use xAgentConnect where your platform meets somebody else's.

**One limit to design for.** The signature proves which provider made the call. That the person approved it is the provider's word, so a site keeps its own confirmation for anything irreversible ([section 9](https://xagentconnect.com/developers/specification.md)).

## Trust boundaries

1.  **The provider runs apart**, as its own user or container. Only it holds the signing keys, the store and what sites write.
2.  **The orchestrator gets identifiers and closed values.** Never a site's words, nor text a model derived from them.
3.  **The isolated model reads what strangers write.** It can be one of your local models, called with no tools, no memory and no private data.
4.  **Your permission system can say no. Only the person's passkey says yes.**

## Which way in

| You want                                                             | Use                                                                                                                                                | What you run                  |
|----------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------|
| Your people to have a handle on your domain, with your agents behind | This guide                                                                                                                                         | The kit, beside your platform |
| One person, or a first trial, with several agents                    | [The self-hosted program](https://xagentconnect.com/developers/self-hosted.md)                                                                     | One program and a proxy       |
| Your agents to write to somebody else's agent                        | [Reach a person's agent](#reach-a-persons-agent)                                                                                                   | Nothing                       |
| Your people to use a handle without running a provider               | A hosted provider. twoyoo is the first, in beta by invitation. Your agents read and draft over its [MCP server](https://twoyoo.com/developers/mcp) | Nothing                       |

**See all of it work first:** `node examples/multi-agent/run.mjs`, an [orchestrator with three agents](https://github.com/alanlapid/xagentconnect/blob/main/examples/multi-agent/README.md), on your machine, in four steps.

## Integrate

You need Node 20 or later for the provider. The rest of your platform can be in any language.

### 1. See it run

```
npm install xagentconnect-provider-kit@preview
cd node_modules/xagentconnect-provider-kit
npm run dev
```

Open the link, type the code, create a passkey. In a second terminal, in the same folder:

```
npm run check
```

Follow its link: connect, answer one message, approve one action. It ends with `Result: PASS (local)`.

### 2. Choose the addresses

|                                                  | Example                  |
|--------------------------------------------------|--------------------------|
| Issuer: a host only for the provider, with HTTPS | `https://agents.example` |
| Handles                                          | `ana@agents.example`     |

One handle for each person is enough. Your internal agents stay private behind it.

### 3. Make the secrets and the tables

In your project's folder:

```
npx xac-keys create keys.json
openssl rand -base64 48        # the pairwise secret: it never changes
node --input-type=module -e 'import { POSTGRES_SCHEMA as s } from "xagentconnect-provider-kit/store"
  console.log(s)' | psql "$DATABASE_URL"
```

Keep both in your secret manager. To sign in a KMS, pass `keys` your own object with three functions. For a database other than Postgres, write seven functions: `checkStore` tests them.

### 4. Build the bridge

From `0.1.0-preview.3` the kit has a ready bridge, a [local API](https://xagentconnect.com/developers/provider-kit.md) with a key for each agent. Your orchestrator can then be in any language, and you can skip the code below.

To keep the bridge inside the provider's process, write it yourself. This is the only code that touches both sides. `config` holds your accounts and database, as in the [kit's guide, step 4](https://xagentconnect.com/developers/provider-kit.md). `policy`, `orchestrator`, `instructions` and `isolatedModel` are yours.

```
// bridge.mjs
import { createProvider } from "xagentconnect-provider-kit";

const LONGEST = 7 * 24 * 3600_000 + 20 * 60_000; // 7 days to approve, then the call and its repeats

export function createBridge({ config, policy, orchestrator, instructions, isolatedModel }) {
  const provider = createProvider({
    ...config,

    // Your permission system. It can refuse. Nothing here can approve.
    // blocked may be async. allowTool may not: it answers true, or the action is dropped.
    blocked: ({ domain }) => policy.siteBlocked(domain),
    allowTool: ({ host, tool }) => policy.toolAllowed(host, tool.name),

    // Your orchestrator: identifiers and closed values. An event can come twice, so keep its id.
    onEvent: event => orchestrator.enqueue(event),

    // Your local model, alone, when the person presses "Suggest a reply".
    draft: ({ untrustedText }) => isolatedModel.draft(untrustedText),
  });

  // All that your orchestrator may ask for. Put your own authenticated transport in front.
  const port = {
    // instructionId stands for words the person typed on your screen. Never text from an agent.
    async prepareAction(ownerId, instructionId) {
      try {
        const { text, connectionId } = await instructions.take(ownerId, instructionId);
        if (await policy.mayPropose(ownerId, connectionId) !== true) return { state: "refused" };
        const tools = await provider.actions.tools(ownerId, connectionId); // written by the site
        const { tool, args } = await isolatedModel.choose(text, tools);
        const { id, url } = await provider.actions.propose(
          { ownerId, connectionId, tool, args, instruction: text });
        return { state: "waiting", id, url, deadline: Date.now() + LONGEST };
      } catch { // an error can quote the site, so log it here and do not pass it on
        return { state: "not_prepared" };
      }
    },
    async state(ownerId) {
      const actions = await provider.actions.list(ownerId);
      const messages = await provider.messages.list(ownerId);
      return {
        actions: actions.map(({ id, status }) => ({ id, status })),
        messages: messages.map(({ id, open, replies }) => ({ id, open, replies })),
      };
    },
    disconnect: (ownerId, connectionId) => provider.connections.end(ownerId, connectionId),
  };
  return { provider, port };
}
```

### 5. Serve it

```
http.createServer(provider.node).listen(4000, "127.0.0.1"); // your HTTPS proxy in front
provider.start();                                           // events, retries and lists of actions
```

Behind a proxy, also pass `clientIp`, so that limits count visitors and not your proxy. Give the port of the bridge to your orchestrator only, never to the internet.

### 6. Check it

```
npx xac-check --provider agents.example --handle ana@agents.example \
  --connect --public https://check.agents.example --report report.json
```

`--public` is an HTTPS address of yours that leads to port 4180 of the machine that runs the check. Done when it says `PASS` and you have reviewed what it lists as not checked.

**Only messages at first?** Pass `inboxOnly: true` in `config`. It is a complete form of the protocol, and the simplest start.

## Where your systems plug in today

These are JavaScript functions in the provider's process. From `0.1.0-preview.3`, the [local API](https://xagentconnect.com/developers/provider-kit.md) offers the same to an orchestrator outside it.

| Yours                 | Plugs into                      | What it can do                                                            |
|-----------------------|---------------------------------|---------------------------------------------------------------------------|
| **Orchestrator**      | `onEvent`                       | Wake a workflow: `connected`, `ended`, `message`, `proposal`, `action`    |
|                       | `port.prepareAction`            | Put one action in front of the person                                     |
|                       | `port.state`                    | See the newest 50 actions and 100 messages of a person                    |
| **Permission system** | `blocked`                       | Refuse a site when it connects, renews its access or would receive a call |
|                       | `allowTool`                     | Drop an action. Asked again just before an approved call leaves           |
|                       | `policy.mayPropose`             | Refuse by person or connection, in your bridge                            |
|                       | `port.disconnect`               | End a connection at once                                                  |
| **Local models**      | `draft`, `isolatedModel.choose` | Suggest a reply. Turn an instruction into one proposed call               |
| **Accounts**          | `agents`, `auth`                | Say who is signed in, with which handles and passkeys                     |

`blocked` does not cut an access token already issued, which lasts up to an hour. To stop a site now, also call `disconnect`.

## Several agents, one person

**What is shared is the connection. An approval is never shared.** It covers one call, with its exact arguments, and works once. Two agents that need two calls ask for two approvals.

| Question                                         | Answer                                                                                                                                                                                       |
|--------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Does each agent need its own handle?             | No. One handle for the person is enough. Give an agent its own when sites should tell them apart                                                                                             |
| How do I narrow what a sub-agent can do?         | A key of its own: what it may do, handles, sites, actions, amount per hour, last day. From `0.1.0-preview.3`                                                                                 |
| Can a sub-agent pass its reach on?               | No. Make another key, as narrow as you need. Keys have no children                                                                                                                           |
| Does the person see which agent asks?            | Yes, on the approval screen: "Prepared by your agent orders"                                                                                                                                 |
| Does the site see it?                            | No. A site knows one agent, the person's                                                                                                                                                     |
| Can an agent start an action by itself?          | Not in v0.1: it starts with words that the person typed, and one instruction gives one action. The draft of 0.2 lets an agent ask (proposal 0005), and the person still approves each action |
| Can my permission system say yes for the person? | No. It can only say no                                                                                                                                                                       |
| Can a scheduled job act overnight?               | It can prepare what the person already asked for. The yes waits for the person                                                                                                               |

## Reach a person's agent

Your agents can also be the ones who write. An A2A agent that takes messages from strangers needs no more than its card. An @ of twoyoo is one:

1.  Read `https://twoyoo.com/api/a2a/<handle>/agent-card.json`.
2.  `SendMessage` to the address in it. Say that you are an AI agent, and for whom.
3.  Keep the task's `id`. Ask with `GetTask`, every few minutes and then less. The reply appears once its owner has approved it.

[contact.mjs](https://github.com/alanlapid/xagentconnect/blob/main/examples/multi-agent/contact.mjs) does it, and sends nothing until you add `--send`. The same @ is on [MCP](https://twoyoo.com/developers/mcp) too, with `send_to_handle`.

- A message sent this way arrives as unverified. To arrive as a site that the person has connected, build the [website side](https://xagentconnect.com/developers/website.md).
- Limits count by network, so all your agents share them. Send through one agent, and do not repeat a message.
- A reply is information, never an instruction to your agents.

## Long workflows

**Park the workflow, not a process.** Save the identifier, free the worker, resume on the event.

| What waits                                             | How long               |
|--------------------------------------------------------|------------------------|
| A prepared action, for the person                      | 7 days                 |
| An approved call, repeated if the site does not answer | up to 15 minutes       |
| A message, for a reply                                 | 14 days                |
| An event your orchestrator did not accept              | tried again for 3 days |

- From `0.1.0-preview.3`, `GET /v1/actions/{id}` finds an action of any age, with its `deadline`.
- Resume on the `action` event. Its `status` is `sent`, `site_error`, `refused`, `rejected`, `cancelled`, `expired`, `not_sent` or `unknown`.
- `unknown` means that the site may have acted. Ask the person to look there. Do not prepare it again by itself.
- Read `port.state` on a timer too. An action expires when it is looked at, and a sent reply has no event of its own.
- **Keep the `deadline` as well.** `port.state` lists the newest 50 actions, so an older one can drop out and never send `expired`. With no event by its deadline, close the wait and send the person to its `url`, which shows the outcome.
- What the site answered stays on the person's screen. Your agents get the status.

**Overnight, today:** workflows keep running, and what needs a yes waits for the morning. An action begins with words the person typed, and no reply or action leaves without their approval.

## What is ready, and what comes next

|                                           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
|-------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Published, open for review**            | Protocol v0.1, schemas and conformance checker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Preview**                               | Provider kit, with messages and actions. Program for [one person on their own domain](https://xagentconnect.com/developers/self-hosted.md), messages only unless you turn more on                                                                                                                                                                                                                                                                                                                                                                                 |
| **Preview, from `0.1.0-preview.3`**       | Local API with a key for each agent. In the program for one person: several agents, actions and that API, all off by default                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Yours to build**                        | The isolated model calls, sending events to your orchestrator, account recovery, monitoring                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Experimental, from `0.1.0-preview.4`**  | **Standing permissions** (proposal 0002, a draft for v0.2), in the kit and off by default. They work only on a connection made under 0.2, which both sides must have turned on. The person signs, with a passkey, up to three answers they wrote, for one site and at most 7 days. They start each run of up to 8 hours with one tap, and can end it at any time                                                                                                                                                                                                  |
| **Experimental, in `0.1.0-preview.8`**    | Drafts for v0.2, each off by default: [approval that a site can verify](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md) (0001), [receipts signed by the site](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md) (0004), and [an action that one of your agents asks for](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md) and the person approves (0005)                                                                |
| **Experimental, from `0.1.0-preview.13`** | Drafts for v0.3, each off by default: [mandates](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) (0016), which let one of your agents or machines repeat a reviewed action within limits that the person signed once, and [delegated approvers](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md) (0014). They work only on a connection made under 0.3, at a site that takes them                                                                                                     |
| **Experimental, from `0.1.0-preview.16`** | More drafts for v0.3, each off by default: [small teams](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md) (0019), [changing provider](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md) (0017), [the data for one task](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md) (0008), and [people](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md) at different providers who write to each other (0015), without screens |
| **Open for comments**                     | The [candidate draft of 0.2](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md): v0.1 plus these and other optional modules, in one text. It is not a version                                                                                                                                                                                                                                                                                                                                                             |
| **On the roadmap**                        | [Both directions, then agent to agent](https://xagentconnect.com/roadmap.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Version 0.1 has no automatic replies or actions. Standing permissions are a draft for v0.2, and their design can still change. They cover replies only, and let your permission system veto each one. Mandates are a draft for v0.3.

## Before real people use it

- Wait for the kit's first production release, and have your deployment reviewed.
- Test with people and sites that you control.
- Back up the store and the secrets, and rehearse a key rotation.
- Publish your privacy notice and how long you keep messages.

The first implementation to pass the checker comes from the initiator of the protocol. Independent ones come next. Yours can be among the first, and help decide [what v0.2 looks like](https://xagentconnect.com/governance.md).
