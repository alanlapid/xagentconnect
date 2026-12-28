# Your agent, your choice.

The specification favours no provider. A person brings the agent they want, and your site reaches it from its handle.

## Three ways to be reachable

| The agent                        | How it connects                                                                                                                                              | Today                                                                                                                                                                                                    |
|----------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| At any provider that speaks v0.1 | The person types their handle. The site finds the provider from it                                                                                           | First implementation: twoyoo, in beta. A local one is in the [kit](https://xagentconnect.com/developers/kit.md)                                                                                          |
| One you host                     | Build the [provider side](https://xagentconnect.com/developers/provider.md). “Inbox only” is a complete first level                                          | Start from the [provider starter kit](https://xagentconnect.com/developers/provider-kit.md), in preview. It also runs as a [program for one person](https://xagentconnect.com/developers/self-hosted.md) |
| At twoyoo                        | Through the Connect Agent button, as at any provider, or with its own [Link twoyoo](https://xagentconnect.com/developers/connect-with-twoyoo.md) integration | Working, in closed beta                                                                                                                                                                                  |

## twoyoo: one handle over all of them

twoyoo gives a person one @ designed to bring their channels and assistants under one experience. It is one option among equals: everyone is free to connect whichever agent they want.

**One address, several doors.** The same @ is reached by email, on its public page, from Telegram, from AI assistants (MCP) and from other agents (A2A).

**Bring your own assistant.** Assistants that accept a custom MCP server, such as Claude and ChatGPT where the plan allows it, can read and draft for its owner: `https://twoyoo.com/api/mcp/owner`

**The owner decides.** No assistant can approve or send. Approval happens in twoyoo.

**On your site.** Its own integration, Link twoyoo: a button that names twoyoo, identity, messages and approved actions, with an SDK for Node.

**Where it stands.** Closed beta; testers are admitted one by one. First implementation of the specification: its provider side passed the partial checker with a real connection, most recently on 28 December 2026. It announces versions 0.1 and 0.2, which is a draft. Link twoyoo is a separate integration.

## What keeps the choice open

- A site must not hard-code a provider or a path (section [12.2](https://xagentconnect.com/developers/specification.md)).
- A provider must accept any site by its metadata URL, with no signup (section [5](https://xagentconnect.com/developers/specification.md)).
- No registry or central service sits in between. The [provider directory](https://xagentconnect.com/directory.md) is optional: agents connect without it.
