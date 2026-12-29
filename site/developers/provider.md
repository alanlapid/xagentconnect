# What a provider builds.

Sites arrive with a handle and no prior registration. You authenticate the owner, keep a site’s text away from anything that can act, and decide what runs.

**Done when** the checker makes a real connection to a handle you host and says `PASS`, and you have reviewed by hand what it lists as not checked.

You do not start from zero. The [provider starter kit](https://xagentconnect.com/developers/provider-kit.md) brings the protocol, the screens and secure defaults. You connect your accounts and your database. It is a preview: build and test on it today, and wait for its first production release before real people depend on it.

**Terminal**

``` sh
# The starter kit, running on this machine
npm install xagentconnect-provider-kit@preview
cd node_modules/xagentconnect-provider-kit && npm run dev

# In a second terminal, in the same folder: the check, with a real connection
npm run check
```

Built your own? The [same check](https://xagentconnect.com/developers/conformance.md) works for any provider. Screens and isolation are yours to verify against the [provider checklist](https://xagentconnect.com/developers/specification.md).

## Two levels

**Inbox only.** Discovery, consent, messages and owner-approved replies.

**With actions.** Also proposals, your own approval screen and signed calls to the site.

**Find the provider**

``` http
GET https://provider.example/.well-known/webfinger
      ?resource=acct%3Aalan%40provider.example

{
  "subject": "acct:alan@provider.example",
  "links": [
    { "rel": "http://openid.net/specs/connect/1.0/issuer",
      "href": "https://provider.example" },
    { "rel": "urn:agent-handle:rel:agent-card",
      "href": "https://provider.example/agents/alan/agent-card.json" }
  ]
}
```

## Rules that are not optional

**Open registration.** Accept any site by its client metadata URL.

**Isolation.** Text from a site is never an instruction or an approval. It never reaches a model that has tools, private data or memory.

**Approval.** Every action is approved on your screen, with every argument shown. Sensitive ones need fresh user verification. In doubt, it is sensitive.

**Replies.** Nothing is sent without the owner’s tap.

**Revocation.** The owner ends any connection, effective at once.

## What comes next

The [candidate draft of 0.2](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md), open for comments and not a version, has verifiable approval, signed receipts and standing replies as optional modules. For 0.3, [mandates](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) and [delegated approvers](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md) are open for comments. The starter kit has them all, off by default. Outcome notifications and sites without a server are still open. The [roadmap](https://xagentconnect.com/roadmap.md) has the order; weigh in on the [open questions](https://xagentconnect.com/developers/specification.md).

## Be found (optional)

A provider that passes the checks, with a real connection, can appear in the public [provider directory](https://xagentconnect.com/directory.md). Agents connect without it.

## If something fails

### WebFinger is served: status 404

Serve `/.well-known/webfinger` for the handle’s `acct:` or `https:` resource.

### A site cannot register

Accept the client metadata URL as `client_id` with no prior signup.

### Sites time out on SendMessage

Return the Task at once. Never wait for the owner.

[Open the provider checklist](https://xagentconnect.com/developers/specification.md)
