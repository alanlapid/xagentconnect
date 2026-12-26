// The adapter that fits any agent: two addresses of your own, usually on the same machine.
//
//   XAC_NOTIFY_URL   receives { type, at, url, ...identifiers } when something waits for you. No text of a site, ever:
//                    you can hand it to an agent that has tools. `url` is the page where YOU decide.
//   XAC_DRAFT_URL    optional. Receives { untrustedText } when you press "Suggest a reply", and answers { text }.
//                    It MUST be a model call with no tools, no private data and no memory, because a stranger wrote that text.
//                    Never point it at your agent's normal chat.
//   XAC_PROPOSE_URL  optional, for actions. Receives { instruction, untrustedTools }: your words and the actions of that one
//                    site, which the site describes. Answers { tool, args }. The same rule: no tools, no private data, no memory.
//   XAC_ADAPTER_TOKEN  sent to all of them as a bearer token.
const post = async (url, body) => {
  const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(60_000), body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(process.env.XAC_ADAPTER_TOKEN ? { authorization: `Bearer ${process.env.XAC_ADAPTER_TOKEN}` } : {}) } });
  if (!r.ok) throw new Error(`the adapter's address answered ${r.status}`);
  return r;
};

export const notify = process.env.XAC_NOTIFY_URL ? async event => { await post(process.env.XAC_NOTIFY_URL, event); } : undefined;
export const draft = process.env.XAC_DRAFT_URL ? async ({ untrustedText }) => {
  const { text } = await (await post(process.env.XAC_DRAFT_URL, { untrustedText })).json();
  if (typeof text !== "string") throw new Error("the draft address must answer { text }");
  return text;
} : undefined;
export const propose = process.env.XAC_PROPOSE_URL ? async ({ instruction, untrustedTools }) => (await post(process.env.XAC_PROPOSE_URL, { instruction, untrustedTools })).json() : undefined;
