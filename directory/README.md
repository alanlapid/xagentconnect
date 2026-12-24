# Provider directory

An optional public list of agent providers: <https://xagentconnect.com/directory>. **Being listed is never required to connect.** The domain in a handle already names its provider (specification, section 4.1), and the specification keeps no registry.

## Get listed

1. Serve `https://<your domain>/.well-known/xagentconnect-provider.json`, with the members of [provider.schema.json](provider.schema.json). It proves that you control the domain, and it is the text of your listing.
2. Open the issue form **List a provider** and write the domain. Or open a pull request that adds one file, `providers/<your domain>.json`, with the same text.
3. The answer arrives as a comment. If something has to change, change it: the checks repeat every hour on the first day and every six hours after that, for 14 days, and at once if you edit the issue.
4. When the automated checks pass, one step is left: [a real connection](#a-real-connection).

Try it first on your machine (Node 22 or later, no dependencies):

```sh
node directory/cli.mjs try provider.example
```

To change a listing, edit the file on your domain. To leave, put `"listed": false` in it. Everything in the file is public and the history of this repository keeps earlier versions, so use a page or a role mailbox as the contact, and a handle made for tests as `test_handle`.

## What decides

Fixed rules in code, the same for everyone. No AI model reads a submission. The numbers and lists are in [rules.json](rules.json).

| Check | Rule |
|---|---|
| Proof of control | The file answers 200 over HTTPS on the domain, with no redirect, from a public address, in up to 8 KB |
| Text | The schema, no unknown members, plain letters and punctuation, no links, no words such as “official” or “verified” |
| Addresses | Website, logo and contact on the domain or a subdomain. A mailbox may be at a parent domain |
| Name | Not easy to confuse with a listed provider (look-alike letters, or one letter apart), no mixed alphabets, no protected name of somebody else |
| Duplicates | One listing for a domain and its subdomains |
| Logo | Optional. Square 8-bit PNG, 128 to 1024 pixels, up to 256 KB. We unpack it and pack it again, so only the pixels are published |
| Conformance, automated | `conformance/xac-check.mjs --provider <domain>`, with `--handle` if the file has a `test_handle`: nothing fails, only the parts that need a handle or a person may be missing, and at least 10 checks pass |
| Conformance, real connection | The same checker with `--connect` ends in `pass`, against the public service, in a run that we make with you |

**Nobody is listed on the automated part alone.** Its best verdict is `incomplete`, because approving a connection takes a person with a passkey. This is `listing.verdict` in [rules.json](rules.json): `pass` asks for the real connection, and `incomplete` would list on the automated part. If you change it, change the texts of this file and of [the page](../providerdir.py) too.

### A real connection

1. Run it yourself first, with a test handle, until it ends in `PASS` ([how](../conformance/README.md)):

   ```sh
   node conformance/xac-check.mjs --provider provider.example --handle check@provider.example \
     --connect --public https://check.provider.example
   ```
2. Say in your submission that it passed and when you have a few minutes. The page is public: leave out tokens, keys and personal data.
3. We run the same check from our side and send its link to the contact in your listing file. You follow it with your own passkey: four connections, one message and, if you offer actions, one action.

Your own report prepares the run and does not replace it: a report is not signed, so it says as much as whoever ran it. The submission stays open while it waits for this step.

### Afterwards

The automated checks of listed providers repeat every day, and the listing shows their date and the date of the real connection. After two in a row without passing, the listing says so and the provider gets a message on its submission. After 14 days and at least seven failed checks, it leaves the directory. If the provider cannot be reached, the check repeats in the next hours, and only the third try counts. To come back later, a provider needs a real connection from the last 30 days. If most of the directory fails at once, the cause is probably on our side: nothing changes and the run ends in error.

Beyond the real connection, a person decides only on impersonation, trademarks, abuse and appeals: issue form **Directory: report or appeal**.

## How it runs

[`directory.yml`](../.github/workflows/directory.yml) runs when a submission is opened or edited, and every hour. It has two jobs.

| Job | Token | What it does |
|---|---|---|
| `check` | Read only, and only in the step that reads the submissions | Reads the domains, then contacts them. Its connections go to port 443 of public addresses and nowhere else, with limits of size and time |
| `publish` | Can write | Contacts no provider. Validates again everything it receives, updates `providers/` and `site/directory*`, pushes and answers |

A pull request is read through GitHub's API, as data. Its code is never checked out or run, no workflow here starts from a pull request, and it is never merged: the listing is written from the file on the domain.

| File | What it holds |
|---|---|
| `providers/<domain>.json`, `providers/logos/` | The listings. Written by the workflow |
| `providers/status.json` | When each was listed and last checked. Written by the workflow |
| `providers/decisions.json` | Real connections recorded and decisions by a person. Written by **Directory decision** |

## For the maintainer

**Turn it on.** In the repository, Settings > Secrets and variables > Actions > Variables: `DIRECTORY_ENABLED` = `true`. Nothing else to set: no secret and no paid service. The workflow pushes to `main`, so a rule that protects `main` has to let it.

**Test a real connection.** When a submission says that only this is left:

1. Give port 4180 of your machine an https address that you control, and run the check with the provider's test handle:

   ```sh
   node conformance/xac-check.mjs --provider provider.example --handle check@provider.example \
     --connect --public https://check.your-domain.example --report report.json
   ```
2. Send the link that it prints to the contact in the listing file, in private: whoever holds it can answer or skip the steps. Each step waits 15 minutes.
3. If it ends in `PASS`, run `node directory/cli.mjs evidence report.json`. It prints one line without the handle or the results, or says why the report does not count.
4. Actions > Directory decision > `confirm-connection`, with the domain, that line and the number of the issue. The workflow checks the line again. The next hourly run repeats the automated checks and lists the provider.

Record only runs that you made yourself.

**Decide.** Actions > Directory decision > Run workflow:

- `confirm-connection`: records a real connection, as above.
- `block`: removes a provider at once and keeps it and its subdomains out. The reason is public.
- `unblock`: takes that back. The provider submits again.
- `allow-name`: accepts a name that the rules refuse. With “other”, the listed domain it resembles; without it, a protected name that belongs to this domain.

**A run in red** means one of three things: the checker gave no usable report, most of the directory failed at once, or GitHub refused an answer. `node directory/cli.mjs try <domain>` shows the first two.

**Tests.** `node --test directory/test/*.test.mjs`, also part of `npm test`.
