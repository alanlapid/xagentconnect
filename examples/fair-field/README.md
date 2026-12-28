# A fair field

A restaurant with a rule, and a person who breaks it by mistake. It shows [proposal 0010](../../proposals/0010-field-rules-and-holds.md) (rules in public, holds, appeals) and [0011](../../proposals/0011-signed-site-messages.md) (signed messages), drafts for v0.2, with both starter kits on this machine. Not production-safe.

```sh
npm ci --prefix provider-kit                     # once
node examples/fair-field/run.mjs                 # plays both sides and tells each step
node examples/fair-field/run.mjs --stay          # starts them, for you to use in a browser
node examples/fair-field/case.mjs                # a hold that goes to an arbiter
```

1. The person connects and books twice. The third booking is over the limit, so the site holds `book_table` for at most a day, with a signed notice.
2. The provider checks the notice against the rules that the site published, explains it, and stops offering that action. `cancel_booking` and messages go on.
3. The person disconnects and objects at the site, without an account or an agent. A person of the restaurant lifts the hold.
4. Later another hold ends by itself, and one more booking over the limit starts no hold, because an old booking never counts twice.

`case.mjs` goes on from there. The restaurant answers no to an objection, the person and the restaurant each give a signed file to [an arbiter](arbiter.mjs), and the arbiter reads them, sorts the evidence and lifts the hold. Its decision reaches both sides, and both show that it is opposed to that of the restaurant. **The arbiter is for tests**: it has no sign-in, and keeps everything in memory. Each case has a limit of size and of time, but **the number of cases has none**: a provider can open as many as it likes with made-up numbers. A real arbiter limits how many it takes from each side. It never decides: `decide` takes what a person decided. It upholds nothing before the person gave their file, or had 72 hours after the site showed that they objected and were told no. Both sides can send it their file at `/files`, at most 20 in ten minutes from one network (behind a proxy, take the address that the proxy gives you, or everybody is one network), and it can ask the site for its own. What it does show is how little it has to know.

[`restaurant.mjs`](restaurant.mjs) is the part to copy: the rules, how many bookings are open, and who of the team decides. In the demo, "I work here" is a button that anybody can press. A real team signs in.
