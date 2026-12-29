# Threats of handing over data for one task

For `experimental.data` in both starter kits: [proposal 0008](../proposals/0008-data-for-one-task.md) and sections 5, 6 and 10.1 of v0.1. Each row names its test in `site-kit/test/data.test.mjs`, where the two kits talk over HTTP.

**What is new.** Until now a site got a handle. With this it gets a name, an address, a telephone number: things that the person cannot take back. And the provider reads a site's documents before anybody has signed in.

**Who attacks.** A site that asks for too much, or under another name. Somebody who changes the request in the browser. Another site or person who wants the values. A provider that answers what was not asked. A stranger who makes the provider work. Somebody who reads the database later.

| # | Threat | Defence | Test |
|---|---|---|---|
| D1 | It works where nobody turned it on | Off by default in both kits. Nothing is announced and `/par` does not exist | off |
| D2 | Something in the browser adds or changes an item, the scope or the way back | The items are taken only from a request that the site pushed with its own key (RFC 9126). Of the address only the name of that request counts | the request comes from the site itself |
| D3 | A stranger, a public client or a copied assertion pushes a request | `private_key_jwt` only, and each assertion once | only the site can push |
| D4 | A pushed request is used by another client, twice, or late | It belongs to its `client_id`, is good for one answer and lasts 10 minutes | the request comes from the site itself; two pages |
| D5 | The provider is made to fetch many addresses, or addresses inside its network | The fetch rules of v0.1, 10.1. New sites count for the network that asks, 30 a minute, and copies are kept | a stranger cannot make the provider fetch |
| D6 | A request for a password, a card or a one-time code | The refused names of section 4. The kit also refuses requests whose words say it in some languages, and those that name an identity document or a bank account. Both refuse the request whole | a request that breaks a rule; a request that names a card code |
| D7 | The number of a card is typed into another field | A value that holds 13 to 19 digits with the check digit of a card number does not leave, in any digits, with any signs between them and with anything beside them | wrong values; the number of a card |
| D8 | A birth date is asked for as a "customer reference" | For each autofill token the provider's own word stands first | what is not chosen |
| D9 | The person approves one thing and another leaves | The passkey stands for the sealed bytes of the exact values. Any change needs a new one, also from another tab. For a new account, the values are on screen before the ceremony that creates it | the passkey stands for the values; somebody without an agent |
| D10 | Another person, session or site sees or approves the page | The request belongs to one session. Every `POST` needs the provider's own `Origin` | another person |
| D11 | Optional items leave because nobody looked | They start off, also when the value is kept or typed. Any item can be left out, and the site is not told why | one approval; what is not chosen |
| D12 | Values stay in a URL, a log, a token or the database | They are in one token response. While they wait they are sealed, and the store never has the key. The first use of the code deletes them | one approval; a code gives the data once |
| D13 | A code is stolen or repeated | As in v0.1. A failed first use gives nothing, and a second one ends the connection | a code gives the data once |
| D14 | A kept value reaches a site that uses the same made-up name | A name that is not an autofill token is offered only to the domain it was typed for. The seal stands for the person, the name and that domain, so a record moved in the database does not open | a name that only one site knows; a kept value that somebody moves |
| D15 | An agent, a model or a standing permission hands out a value | There is no call for it. Values leave through the person's screen alone | nothing but the screen |
| D16 | The provider answers something that was not asked for, or that does not fit | The site takes all of it or nothing, and never writes a value in an error | the site takes only what it asked for |
| D17 | The values reach another account, or arrive although a check failed | They go to your code after every check, with the account and the transaction that started it. The kit does not keep them | no value reaches the site's code |
| D18 | Connecting becomes the only way to buy | The site kit does not start without the path of your own form, and sends the person there if something required is missing | a site without a provider; a site that is not set up |
| D19 | The person deletes the account while something waits | `eraseOwner` also deletes the requests and the codes that wait. Nothing is given or kept after it | after the person’s data is erased |
| D20 | A label of the site reads like a statement of the provider | Next to each label it says that the site calls it so, also for what is not given and for the coarser form | no word of the site |
| D21 | An account is created although the request was answered in another tab, or the option is turned off with a code waiting | Both are looked at before anything is made. The code gives nothing | no account is created; turned off with a code waiting |

**What stays.**

- The words of D6 catch plain cases in a few languages. A site can ask for a secret or for health data in other words. The person reads every item, and that is the last defence.
- A site can call something required that it does not need. The person can leave it out, and nothing checks the claim.
- What a site has, it has. Nobody can prove that it deleted it, and the end of the connection does not take it back.
- A name, an email or a telephone number lets sites recognise the same person together. The screen says so.
- Nothing proves that a value is true.
- Whoever has the person's open session sees what they kept, as with their messages. Giving it needs the passkey.
- About one long number in ten passes for a card number by chance, and more if it has several groups. It does not leave either.
- A card number that is split between two items, or written in words, is not seen.
- Kept values are sealed with a key made from `pairwiseSecret`. Whoever has that and the database reads them.
