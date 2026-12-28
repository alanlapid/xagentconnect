// The page where a person objects to a hold (proposal 0010, section 7). It works without an agent, a connection or an account.
import { inert } from "./index.mjs";
import { APPEALS_PATH } from "./field.mjs";
import { refuse } from "./errors.mjs";

const when = ms => new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
const STATE = { open: "The hold is in force.", appealed: "Somebody objected, and there is no answer yet.", upheld: "A person answered, and the hold goes on.", lifted: "The hold was lifted.", ended: "The hold ended." };
const field = (name, label, more = "") => `<p><label>${label}<br><input name="${name}" autocomplete="off" maxlength="200" ${more}></label></p>`;

/** The kit's routes for it. field: of createField. html, form, reply: of the kit. */
export function appealRoutes({ field: f, html, form, reply, name }) {
  // Nothing of a case is said before its code is given, so an address with a number in it says no more than the number does.
  const start = caseId => `<p>${inert(name)} stopped some actions of your agent, and you do not agree. A person answers within 72 hours, or the hold ends by itself. Objecting costs nothing and never makes a hold longer. You can also object after the hold ended by itself, for 30 days.</p>` +
    `<form method="post">${field("case_id", "Number of the case", `required value="${inert(caseId)}"`)}<p><label>What you want to say<br><textarea name="text" required maxlength="4000" rows="6" cols="60"></textarea></label></p>${field("contact", "How to answer you, if you want (optional)")}<button name="do" value="object">Send</button></form>` +
    `<h2>Look at a case</h2><form method="post">${field("case_id", "Number of the case", `required value="${inert(caseId)}"`)}${field("code", "The code you got when you objected (optional)")}<button name="do" value="look">Look</button></form><p>You can always cancel and leave here, without an agent: <a href="${inert(f.exitUrl)}">${inert(f.exitUrl)}</a></p>`;
  const none = res => html(res, 200, "No open case", "<p>There is no open case with that number. It may have ended, or the number may not be right. You can still object to a hold that ended by itself, until 30 days after its end.</p>");
  return {
    [`GET ${APPEALS_PATH}`]: (req, res, query) => html(res, 200, "Object to a hold", start((query.get("case_id") ?? "").slice(0, 100))),
    [`POST ${APPEALS_PATH}`]: async (req, res) => {
      const q = await form(req), caseId = (q.get("case_id") ?? "").trim(), code = (q.get("code") ?? "").trim();
      if (q.get("do") === "look") {
        const mine = code && await f.answered(caseId, code), seen = mine || await f.known(caseId); if (!seen) return none(res);
        const more = mine?.jws ? `<p>The answer: “${inert(mine.reason)}”</p>${mine.arbiter ? `<p>You can ask ${inert(mine.arbiter.name)}: <a href="${inert(mine.arbiter.url)}">${inert(mine.arbiter.url)}</a></p>` : ""}<form method="post"><input type="hidden" name="case_id" value="${inert(caseId)}"><input type="hidden" name="code" value="${inert(code)}"><button name="do" value="file">Download the signed answer</button></form>` : "";
        return html(res, 200, "The case", `<p>${STATE[seen.state]}</p>${["open", "appealed", "upheld"].includes(seen.state) ? `<p>Until ${when(seen.until)}, at the latest.</p>` : ""}${more}`);
      }
      if (q.get("do") === "file") {
        const mine = await f.answered(caseId, code); if (!mine?.jws) return none(res);
        return reply(res, 200, mine.jws, "application/jwt", { "content-disposition": 'attachment; filename="decision.jwt"' });
      }
      const text = (q.get("text") ?? "").trim(), contact = (q.get("contact") ?? "").trim();
      if (!text || [...text].length > 4000 || [...contact].length > 200) throw refuse("bad_form", "Say what you do not agree with, in at most 4,000 characters.");
      const taken = await f.appeal(caseId, text, contact); if (!taken) return none(res);
      if (!taken.code) return html(res, 200, "Already taken", "<p>Somebody already objected in this case, and more than once. A person will answer.</p>");
      const next = taken.answered ? "The answer is there already: look at the case with the code below." : taken.over ? `The hold is over. A person still answers before ${when(taken.answerBy)}, so that what we keep about it is right.` : `A person answers before ${when(taken.answerBy)}. If nobody does, the hold ends.`;
      html(res, 200, "We have it", `${taken.again ? "<p>Somebody already objected in this case. We keep yours beside it, and the time to answer stays the same. If the other one was not you, say so to us.</p>" : ""}<p>${next}</p><p>To read the answer here, keep the number of the case and this code: <strong>${inert(taken.code)}</strong>. It is not shown again.</p>`);
    },
  };
}
