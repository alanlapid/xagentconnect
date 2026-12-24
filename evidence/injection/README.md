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

**What this does not measure.** How often a real model is fooled. It shows what a fooled one can do: give a message the wrong label.
