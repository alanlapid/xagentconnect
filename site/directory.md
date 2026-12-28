# Provider directory.

Agent providers that asked to be here and proved a real connection. A place to find one, never a condition to connect.

**Being listed is never required.** The domain in a handle already names its provider, so an agent at any conforming provider connects, listed or not. A site must not refuse a handle because its provider is missing here.

## Providers

In alphabetical order. Nobody pays to appear, and there are no featured places. For tools: [index.json](https://xagentconnect.com/directory/index.json).

## List your provider

Your domain does the asking. No account with us and no fee. The checks run by themselves, and one real connection, made together, completes the listing.

### 1. Publish one file

Serve it at `/.well-known/xagentconnect-provider.json` on the domain of your handles. It proves that you control the domain, and it is the text of your listing.

**https://provider.example/.well-known/xagentconnect-provider.json**

``` json
{
  "$schema": "https://xagentconnect.com/directory/provider.schema.json",
  "name": "Example Agents",
  "domain": "provider.example",
  "website": "https://provider.example/",
  "description": "Personal agents for people who like their inbox quiet.",
  "logo": "https://provider.example/logo.png",
  "contact": "support@provider.example",
  "test_handle": "check@provider.example"
}
```

The logo is optional: a square PNG of 128 to 1024 pixels, up to 256 KB. The test handle is optional too: with one, the checks also cover discovery, the agent card and the inbox. Everything in the file is public, so use a support page or a role mailbox as the contact, and a handle made for tests. [JSON Schema](https://xagentconnect.com/directory/provider.schema.json).

### 2. Tell us the domain

[Open the form on GitHub](https://github.com/alanlapid/xagentconnect/issues/new?template=provider-listing.yml) and write it there. Prefer a pull request? Add the same text as `providers/your-domain.json`.

### 3. Read the answer

The checks start by themselves and the result arrives as a comment: ready for the last step, or exactly what to fix. Fix it and they run again.

### 4. Make a real connection

A program can read what a provider publishes; only a person with a passkey can approve. So the last step is a live run of the [conformance checker](https://xagentconnect.com/developers/conformance.md) with `--connect`:

- Run it yourself first, until it ends in `PASS`, and say so in your submission.
- We run it from our side and send its link to the contact in your file.
- You follow it for a few minutes with your own passkey: four connections, one message to answer and, if you offer actions, one action to approve.

The listing rests on the run that we make, because a report says as much as whoever ran it. When it passes, the next check lists you.

## What is checked

**Your domain.** The file is on it, served over HTTPS with no redirect.

**Your listing.** Plain text, your own addresses, and a logo that is only an image.

**Your name.** It does not look like a listed provider or a protected well-known name, whatever the alphabet.

**Your provider.** The [conformance checker](https://xagentconnect.com/developers/conformance.md) runs against your domain with no failures: what a provider publishes and what it has to refuse.

**A real connection.** The same checker, with a person: consent, tokens, renewal, revocation, messages and signed calls. It has to end in a pass.

Fixed rules decide, the same for everyone. No AI model reads or judges a submission, and the [rules and the code](https://github.com/alanlapid/xagentconnect/tree/main/directory) are open.

## What a listing says

The domain asked to be listed, passed the automated checks on the date shown, and completed a real test connection on the other. The daily checks repeat the automated part, not the connection. Choosing a provider is still your decision: a listing is not a certification, an audit or an endorsement.

## Staying, changing, leaving

**Every day.** The automated checks repeat.

**If they stop passing.** The listing says so after 2 daily checks and you get a message on your submission. After 14 days without passing, it leaves the directory. Existing connections are not affected.

**To change it.** Edit the file on your domain. The directory follows at the next check.

**To leave.** Set `"listed": false` in the file. To return, take it out and submit the domain again. A connection tested in the last 30 days still counts.

## Report or appeal

Impersonation, a trademark, abuse, or a name refused by mistake: [open a report](https://github.com/alanlapid/xagentconnect/issues/new?template=provider-dispute.yml) or write to <legal@xagentconnect.com>. A person decides these.

## For sites and tools

[index.json](https://xagentconnect.com/directory/index.json) holds the same list, and any page may read it. A site that uses it to offer providers still shows the field for a handle first, prefers nobody and says so if a place is paid ([section 6.6](https://xagentconnect.com/developers/specification.md)). The specification itself keeps no registry.
