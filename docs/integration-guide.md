# Run your own provider

For teams that already have a multi-agent platform: their own models, orchestrator, permission system and long workflows.

You keep all of it. xAgentConnect gives it a front door: a handle that any website can connect to, on your domain, on your machines, with the person in charge.

**Status.** Protocol v0.1, a draft open for review. Provider kit `0.1.0-preview.1`: build and test on it today, not yet for production use. The commands and the bridge below were run on 25 December 2026, step 6 against a provider on the same machine.

![Websites reach your provider through xAgentConnect. Your platform stays behind it.](integration-guide/where.svg)

## What it adds

xAgentConnect carries messages with A2A and actions with MCP. It adds what two parties that have never met still have to agree on.

| | [A2A 1.0](https://a2a-protocol.org/v1.0.0/specification) | [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) | xAgentConnect v0.1 |
|---|---|---|---|
| **Finds** | an agent, by its domain, a catalogue or a known address | the tools of a server | a person's agent, from their handle |
| **Who opens the door** | the agent's server, by its own policy | the server's authorization, if it uses one | the person, with a passkey, at their provider |
| **A reply** | sent when the agent decides | not its purpose | sent when the person approves that text |
| **An action** | a task the agent accepts | a tool call; a human in the loop is recommended | one exact call, approved by the person, then signed by the provider |
| **Inside your platform** | a good fit | a good fit | not needed |

Between your own agents, keep what you have. Use xAgentConnect where your platform meets somebody else's.

**One limit to design for.** The signature proves which provider made the call. That the person approved it is the provider's word, so a site keeps its own confirmation for anything irreversible ([section 9](../spec/xagentconnect-v0.1.md#9-what-a-site-cannot-verify)).

## Trust boundaries

![Four zones: websites, your provider, your platform and the isolated model. Only identifiers and closed values pass from the provider to the platform. Only the person's passkey approves.](integration-guide/trust.svg)

1. **The provider runs apart**, as its own user or container. Only it holds the signing keys, the store and what sites write.
2. **The orchestrator gets identifiers and closed values.** Never a site's words, nor text a model derived from them.
3. **The isolated model reads what strangers write.** It can be one of your local models, called with no tools, no memory and no private data.
4. **Your permission system can say no. Only the person's passkey says yes.**

## Integrate

You need Node 20 or later for the provider. The rest of your platform can be in any language.

### 1. See it run

```sh
npm install xagentconnect-provider-kit@preview
cd node_modules/xagentconnect-provider-kit
npm run dev
```

Open the link, type the code, create a passkey. In a second terminal, in the same folder:

```sh
npm run check
```

Follow its link: connect, answer one message, approve one action. It ends with `Result: PASS (local)`.

### 2. Choose the addresses

| | Example |
|---|---|
| Issuer: a host only for the provider, with HTTPS | `https://agents.example` |
| Handles | `ana@agents.example` |

One handle for each person is enough. Your internal agents stay private behind it.

### 3. Make the secrets and the tables

In your project's folder:

```sh
npx xac-keys create keys.json
openssl rand -base64 48        # the pairwise secret: it never changes
node --input-type=module -e 'import { POSTGRES_SCHEMA as s } from "xagentconnect-provider-kit/store"
  console.log(s)' | psql "$DATABASE_URL"
```

Keep both in your secret manager. To sign in a KMS, pass `keys` your own object with three functions. For a database other than Postgres, write seven functions: `checkStore` tests them.

### 4. Build the bridge

This is the only code that touches both sides. `config` holds your accounts and database, as in the [kit's guide, step 4](../provider-kit/README.md#4-connect-your-accounts). `policy`, `orchestrator`, `instructions` and `isolatedModel` are yours.

```js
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

```js
http.createServer(provider.node).listen(4000, "127.0.0.1"); // your HTTPS proxy in front
provider.start();                                           // events, retries and lists of actions
```

Behind a proxy, also pass `clientIp`, so that limits count visitors and not your proxy. Give the port of the bridge to your orchestrator only, never to the internet.

### 6. Check it

```sh
npx xac-check --provider agents.example --handle ana@agents.example \
  --connect --public https://check.agents.example --report report.json
```

`--public` is an HTTPS address of yours that leads to port 4180 of the machine that runs the check. Done when it says `PASS` and you have reviewed what it lists as not checked.

**Only messages at first?** Pass `inboxOnly: true` in `config`. It is a complete form of the protocol, and the simplest start.

## Where your systems plug in today

All of these are JavaScript functions in the provider's process. The kit has no external API yet: the transport to your orchestrator is yours, as in step 4.

| Yours | Plugs into | What it can do |
|---|---|---|
| **Orchestrator** | `onEvent` | Wake a workflow: `connected`, `ended`, `message`, `proposal`, `action` |
| | `port.prepareAction` | Put one action in front of the person |
| | `port.state` | See the newest 50 actions and 100 messages of a person |
| **Permission system** | `blocked` | Refuse a site when it connects, renews its access or would receive a call |
| | `allowTool` | Drop an action. Asked again just before an approved call leaves |
| | `policy.mayPropose` | Refuse by person or connection, in your bridge |
| | `port.disconnect` | End a connection at once |
| **Local models** | `draft`, `isolatedModel.choose` | Suggest a reply. Turn an instruction into one proposed call |
| **Accounts** | `agents`, `auth` | Say who is signed in, with which handles and passkeys |

`blocked` does not cut an access token already issued, which lasts up to an hour. To stop a site now, also call `disconnect`.

## Long workflows

![A workflow prepares an action, parks, and resumes with a status after the person approves.](integration-guide/flow.svg)

**Park the workflow, not a process.** Save the identifier, free the worker, resume on the event.

| What waits | How long |
|---|---|
| A prepared action, for the person | 7 days |
| An approved call, repeated if the site does not answer | up to 15 minutes |
| A message, for a reply | 14 days |
| An event your orchestrator did not accept | tried again for 3 days |

- Resume on the `action` event. Its `status` is `sent`, `site_error`, `refused`, `rejected`, `cancelled`, `expired`, `not_sent` or `unknown`.
- `unknown` means that the site may have acted. Ask the person to look there. Do not prepare it again by itself.
- Read `port.state` on a timer too. An action expires when it is looked at, and a sent reply has no event of its own.
- **Keep the `deadline` as well.** `port.state` lists the newest 50 actions, so an older one can drop out and never send `expired`. With no event by its deadline, close the wait and send the person to its `url`, which shows the outcome.
- What the site answered stays on the person's screen. Your agents get the status.

**Overnight, today:** workflows keep running, and what needs a yes waits for the morning. An action begins with words the person typed, and no reply or action leaves without their approval.

## What is ready, and what comes next

| | |
|---|---|
| **Published, open for review** | Protocol v0.1, schemas and conformance checker |
| **Preview** | Provider kit, with messages and actions. Program for [one person on their own domain](../provider-kit/standalone/README.md), messages only |
| **Yours to build** | The bridge and its transport, the isolated model calls, account recovery, monitoring |
| **Planned, not available** | **Standing permissions** (proposal 0002, a draft for v0.2): the person signs, with a passkey, up to three answers they wrote, for one site and at most 7 days. They start each run of up to 8 hours with one tap, and can end it at any time |
| **Proposed** | [Approval that a site can verify](../proposals/0001-verifiable-owner-approval.md) (proposal 0001) |
| **On the roadmap** | [Receipts for both sides, then agent to agent](https://xagentconnect.com/roadmap) |

Version 0.1 has no automatic replies or actions. Standing permissions need a new version of the protocol, and their design can still change. The draft covers replies only, and lets your permission system veto each one.

## Before real people use it

- Wait for the kit's first production release, and have your deployment reviewed.
- Test with people and sites that you control.
- Back up the store and the secrets, and rehearse a key rotation.
- Publish your privacy notice and how long you keep messages.

The first implementation to pass the checker comes from the initiator of the protocol. Independent ones come next. Yours can be among the first, and help decide [what v0.2 looks like](../GOVERNANCE.md).
