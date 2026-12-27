// What a receipt says ran (proposal 0004, section 4). Only with experimental.receipts.
export const RECEIPT = "com.xagentconnect/receipt", RECEIPT_REQUEST = "com.xagentconnect/receipt-request";
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), short = (v, n) => typeof v === "string" && v !== "" && v.length <= n;
const levels = (v, left) => v === null || typeof v !== "object" || (left > 0 && Object.values(v).every(x => levels(x, left - 1)));

/** Is it already what JSON makes of it? Else the site would sign something other than what it said. */
const isJson = v => v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v) ||
  (Array.isArray(v) ? v.every(isJson) : isObject(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)) && Object.values(v).every(isJson));

/** The executed and recipients members, from what the action says took effect. Throws if it is not enough to sign. */
export function receiptClaims(what, tool, refused, at = Math.floor(Date.now() / 1000)) {
  const { status, arguments: args, recipients, reference } = what;
  if (!(refused ? ["not_done"] : ["done", "awaiting_confirmation", "unknown"]).includes(status)) throw new Error("ran(): that status does not go with this answer");
  if (!isObject(args) || !levels(args, 32) || !isJson(args)) throw new Error("ran(): arguments must be the values the action ran with");
  if (!Array.isArray(recipients) || recipients.length > 20 || !recipients.every(x => isObject(x) && short(x.kind, 40) && short(x.value, 500))) throw new Error("ran(): recipients is a list of at most 20 { kind, value }, empty if there are none");
  if (reference !== undefined && !short(reference, 200)) throw new Error("ran(): reference has at most 200 characters");
  return { executed: { status, at, tool, arguments: args, ...(reference ? { reference } : {}) }, recipients: recipients.map(({ kind, value }) => ({ kind, value })) };
}
