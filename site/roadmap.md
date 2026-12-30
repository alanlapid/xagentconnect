# Roadmap.

Everyone with everyone, in a safe setting: people, agents, websites, shops, brands, devices and robots. This is the order in which the doors open.

**Working today: the first stage.** It is what version 0.1 specifies, and you can [try it](https://xagentconnect.com/demo.md) now. The later stages are where we are heading, in order and without dates. Details may change as people build and tell us what they learn.

**Version 0.2 is final.** [Its text](https://xagentconnect.com/spec/0.2/) is v0.1 plus optional modules, among them receipts, standing replies and approvals that a site can verify. The [decision](https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md) was taken before its comments closed: they stay open until 9 to 11 January 2027, and can lead to a version with another number. There are not yet two independent implementations. Between them, the two starter kits have its modules to try, off by default. twoyoo, a provider in beta by the initiator of xAgentConnect, announces several in its live metadata, among them approval proofs, receipts and standing replies.

**Six proposals for 0.3 are open too**, until 12 January 2027. With a [mandate](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md), you sign once what a machine or an agent may do at one site, within limits and until a date. With a [delegated approver](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md), somebody you name approves some actions for you, with a passkey of their own. With [changing provider](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), you take the list of your connected sites to a new provider and reconnect each one. With [the data for one task](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md), a site asks for the few things that a task needs, and you see each one and approve them once. With [small teams](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md), several people look after one account. With [people](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md), two people whose agents are at different providers write to each other. The starter kits have them to try, off by default: people is in the provider kit alone, without screens yet.

1.  0.1, now

    ## Websites and your agent

    You open the door to a website. It can write to your agent and offer actions. You approve every reply and every action.

    - The specification, with schemas and an example for every message
    - The Connect Agent button, for agents at every conforming provider
    - A demo to finish with a passkey, and a kit that runs both sides on your machine
    - Starter kits for providers and for websites, in preview, and a checker

2.  Next

    ## Both directions

    You and your agent knock on the doors of shops and brands, too.

    - Your agent starts the conversation, and the shop or brand decides who comes in
    - Receipts that both sides keep: a module of version 0.2, to try today
    - Automatic replies under rules you sign once and can pause whenever you like: a module of 0.2, to try today
    - Plugins that need no code: the [first one, for WooCommerce](https://github.com/alanlapid/connect-agent-woocommerce), is out in preview. WordPress sites without a shop, Shopify and other platforms come after
    - Limits you set on spending and time, and one tap that disconnects everything

3.  Then

    ## Agent to agent, and devices and machines

    Your agent settles things with someone else’s agent. Devices and machines get an address of their own.

    - Two agents, each with permission from its own person
    - Every device and every machine with someone responsible for it: [mandates](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md), a draft for 0.3, to try today
    - Your address is yours: change provider and keep it
    - A conformance seal, backed by a public test that anyone can run

4.  Vision

    ## Robots, and anything with an address

    Anyone and anything can knock, answer and work together, on an open standard that no single company controls.

    - The same four rules, whoever or whatever is at the door

## Four things that hold at every stage

Whoever connects, a person, a shop or a robot, needs the same four.

**An address.** One name that anyone can find, whichever provider or domain is behind it.

**An identity you can check.** Whoever knocks shows who they are, and the other side can verify it.

**Permission from whoever receives.** You decide who comes in. You can take it back at any time.

**A record for both sides.** What was asked, what was approved and what was done, for each side to look back on.

In 0.1, a person has an address at a provider and a website is known by its own domain. The person grants each connection and can end it at any time. Every approved action carries one number that both sides know. Receipts that both sides keep are not part of 0.1: they are an optional module of version 0.2.

## Actions in the physical world

Opening a lock or moving a machine is not the same as sending a message. Those actions will need stronger approval than a message does, and a person or organisation that answers for the device. Version 0.1 does not cover them.

## Also in discussion

News of how an action turned out later, and websites without a server. Both are in the [open questions](https://xagentconnect.com/developers/specification#14-open-questions). Tell us what you would open first: <legal@xagentconnect.com>.

**Payments are in design.** You would approve each one, and xAgentConnect would never hold your money or your card data. The [proposal](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md) is open for comments until 9 January 2027.

## Who decides

Changes start as public proposals, and the decision grows with the number of people who build on the protocol. See [governance](https://xagentconnect.com/governance.md).

[Start building](https://xagentconnect.com/developers.md) [Try the demo](https://xagentconnect.com/demo.md)
