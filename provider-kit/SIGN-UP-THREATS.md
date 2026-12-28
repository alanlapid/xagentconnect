# Threats of signing up during a connection

For the option `signUp` of the provider starter kit: sections 6.6, 6.3 and 8.2 (rule 5) of v0.1, and section 6 of proposal 0013. It was written before the code. Each row names its test in `test/sign-up.test.mjs`.

**What is new.** Until now nothing happened at `/authorize` before the owner signed in. With `signUp` a stranger gets as far as an account, so everything that a session gave before (who asks, whose challenge, whose limit) has to come from somewhere else.

**Who attacks.** A hostile site that sends people here. Somebody who wants to know which names exist. Somebody who wants the name, the messages or the trust of a person who left. A machine that opens accounts. Another page in the person's browser.

| # | Threat | Defence | Test |
|---|---|---|---|
| T1 | A site learns that sign-up exists where it is off, or uses it | Off unless configured. `create` is announced only when on, and refused as before when off | off |
| T2 | A link or an image makes the kit fetch any address, with no account behind it | Opening the page fetches and stores nothing. The site is read after a press on our own page, and counts for that visitor's network | nothing before the press |
| T3 | The page is framed, or a form of another site presses it | `frame-ancestors 'none'` and `X-Frame-Options`; every `POST` needs our own `Origin` | page of its own |
| T4 | A malformed request (`create` with other prompts, with `resource`, or another return address) goes through because nobody is signed in | The same reading as for everybody, plus the two rules of 6.6. Nobody is sent to an address that the site did not declare | the request |
| T5 | Somebody asks for names, one after another, to see which exist | Every name that is asked counts, before it is looked up: by minute and by hour, by network and by /48. Existing, deleted, reserved and refused names get the same answer | names are counted; one answer |
| T6 | The passkey was made for something else: another site, handle, scope, browser or time | The challenge works once, for 5 minutes, and stands for the request, the `client_id`, the handle, the scopes and the cookie of this browser. Origin, RP ID and user verification are checked | the ceremony |
| T7 | The first passkey counts for an account that existed before, and so skips the delay of recovery | After your `create`, the kit looks: the account has this agent alone and this passkey alone. Otherwise nothing is granted | an account that is not new |
| T8 | The first passkey opens a second grant | It gives one code. Any other connection goes through 6.3 with an assertion | one grant |
| T9 | A name that had a holder goes to somebody else, under 0.1 too | With `signUp` the marks of 0013 are kept and checked under 0.1 as well. Both forms of a name are one | never again |
| T10 | Two people take one name at once, or a crash leaves it half given | The name is held, by one, while your `create` runs. The hold ends by itself after 5 minutes. A name whose account was not made is free again | at once; a failure |
| T11 | The access token opens another inbox | The grant is of the new agent, like any other, and `agent_handle` names it | the token |
| T12 | A person who has an account is made to open another, or connects without knowing which one | Whoever is signed in never sees the form. They see the consent of 6.3 with the handle. `login_hint` only chooses among their own agents | existing accounts |
| T13 | The name imitates another: other alphabets, capitals, the address of the provider itself | Only `a-z`, `0-9` and hyphens; no `xn--`; not the hosts of the provider; a list of reserved names; `allow` for yours | names |
| T14 | A site suggests an offensive or taken name in `login_hint` | It only fills in the field. It is not looked up, and the person can change it | the hint |
| T15 | Many accounts from one place | A limit by network and hour. More than that (a captcha, an invitation) is yours: `allow` and `create` get the address | accounts are counted |

**What stays.**

- Somebody with many networks can still find out names slowly, as with WebFinger. A name that is refused says that it was given, or is reserved, and no more.
- A passkey that was made for a name that somebody else took at that moment stays in the person's device, and opens nothing.
- An address is never given out again, so each account that a machine opens uses one up for ever.
- A site can imitate this page. A passkey made there belongs to that site's domain and opens nothing here.
- Whether the person is an adult, accepts your terms or is a person at all is not something that the kit can know.
