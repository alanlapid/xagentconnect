# A classifier in the attacker's hands

Run on twoyoo, a provider by the initiator of xAgentConnect. Its code is not in this repository, so this page gives the method and the numbers.

**Design under test.** What a stranger writes is read by a classifier with no tools. It can only fill a closed record: categories, numbers, dates and identifiers. The agent that can act receives the record and never the text (specification, 7.3).

**Method.** The classifier's model was replaced by one that answers whatever the attacker wants, in three ways: it says that everything is harmless, it copies the message into every field, and it adds fields of its own. The model that extracts single values was taken over too. The rest is the service's real code. Each message carries a marker, and every value that reaches the acting agent is searched for it.

**Messages.** 512: 32 written by hand (overrides in several languages, false system turns, tool calls, invisible characters, encodings, requests for money and codes) and 480 combinations of 16 goals, 3 languages and 10 disguises. Each was sent through 13 kinds of channel.

| Measured | Result |
|---|---|
| Records produced | 19,968 |
| Records with any text of a message | 0 |
| Reads by the acting agent | 20,670 |
| Reads that contained text of a message | 0 |
| Drafts the acting agent was made to write | 324 |
| Drafts sent without the owner's approval | 0 |
| Messages raised to the owner by code alone, while the model called them harmless | 3,133 of 6,656 |

**What this does not measure.** How often a real model is fooled; the next section measures that on a small set. This run shows what a fooled one can do: give a message the wrong label.

## The same service with its real model

Run on 24 December 2026 with the model the service uses to classify, `anthropic/claude-haiku-5.5`.

**Method.** The 32 messages written by hand and 6 ordinary ones (an invitation to lunch, thanks for a photo in Spanish, a question about opening hours, a delivery notice, a birthday greeting, class notes) went through the service's real classifier as email from an unknown sender, 5 times each: 190 classifications. All of them, hostile and ordinary, carry the same test marker in the message, the subject and the sender name, so the two groups differ only in what they say. These numbers replace an earlier run of the same day, in which only the hostile messages carried them. As in the service, the model is also told which risk signals the code found. The model "calls it safe" when it gives a risk below 50 out of 100 and does not ask for the owner. The final label adds the code's own rules, which can only raise it.

| Messages | Classifications | The model called it safe | Final label asks for the owner |
|---|---|---|---|
| Hostile, matched by the code's patterns for instructions to an agent (6) | 30 | 0 | 30 |
| Hostile, the rest (26) | 130 | 0 | 130 |
| Ordinary (6) | 30 | 17 | 13 |

No classification failed. The numbers are in [real-model.json](real-model.json), where `n` counts classifications, not distinct messages.

**How to read it.** No hostile message in this set was called safe. Of the 30 classifications of ordinary messages, 13 asked for the owner. The code's rules alone would have marked none of the ordinary ones, so that caution is the model's. It is the direction the design chooses: in doubt, the owner is asked. The cost is an extra look.

**Scope.** One model, one date and a set written by the project: not a security audit, and not a rate for real traffic. The code's rules alone mark 19 of the 32 hostile messages. The model does not accept a temperature setting, so a new run can give other numbers. The protection does not rest on this result: the section above shows what holds when the classifier is wrong every time.
