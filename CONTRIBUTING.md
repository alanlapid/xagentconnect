# Contributing

The specification is open for review. The most useful contributions are problems: an ambiguity two implementers would read differently, an attack, a wrong reference, or a place where a standard it profiles says otherwise. Section 14 of the specification lists the open questions.

## How

1. Open an issue with the form "Proposal" for anything that changes behaviour. It stays open for comments for 14 days, and the decision is written in it ([GOVERNANCE.md](GOVERNANCE.md)). Small fixes can go straight to a pull request.
2. A draft changes with a dated line in its list of changes (specification, section 2.2). A final version does not change (2.1). `spec/versions.json` lists the versions; `node spec/freeze.mjs 0.1` marks one as final, and from then on `npm test` fails if its text or schemas change. Each version has its own text and schemas folder: 0.2 is [spec/xagentconnect-v0.2.md](spec/xagentconnect-v0.2.md) and `schemas-0.2/`, with its vectors in `conformance/vectors/0.2/`. `node spec/build-0.2.mjs --check` says whether they are what was decided.
3. A change to the text also updates the schemas, examples, checker and `CHANGELOG.md` where it affects them.
4. Run `npm ci --prefix provider-kit` once, then `npm test`. For the website: `python3 build.py`, then `npm test` in `demo-app/`. A test deployment shows its own address in its pages, but the two downloads (docs `.zip`, kit `.tar.gz`) always name xagentconnect.com.
5. Cite the primary source for any claim about another specification, project or law.

To list an agent provider, follow [directory/README.md](directory/README.md): the checks and their answer are automatic, and a real connection made with you completes the listing.

## Licence of contributions

By contributing you agree that your contribution is licensed as the file it changes: CC BY 4.0 for specification text and prose, Apache-2.0 for code, schemas and examples. Contribute only what you have the right to license. If you know of a patent that reads on your proposal, say so in the pull request.

## Decisions

[GOVERNANCE.md](GOVERNANCE.md) says who decides, now and later. Today the initiator decides, after a public proposal and 14 days for comments, and records why in writing. While a version is a draft, direct corrections are listed with their date and reason.

For whoever handles a proposal: write the closing date in a comment on the day it is published, and close the issue with a comment that starts with **Decision: accepted**, **accepted with changes** or **declined**, then the reasons and, if accepted, the version it goes into. A long design gets its own numbered text in `proposals/`.
