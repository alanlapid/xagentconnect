// JSON that two readers understand alike (RFC 7493), and its one canonical form (RFC 8785): what proposal 0011 signs, and
// how the rules file of proposal 0010 is read. This file is the same in both starter kits; a test compares them.

const fits = (v, left) => {
  if (typeof v === "string") return v.isWellFormed();
  if (typeof v === "number") return Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v));
  if (v === null || typeof v !== "object") return true;
  return left > 0 && Object.entries(v).every(([k, x]) => k.isWellFormed() && fits(x, left - 1));
};
/** Is this value plain JSON that everybody reads alike: no lone surrogate, no inexact integer, at most so many levels? */
export const isIJson = (v, levels = 64) => v !== undefined && fits(v, levels);

/** Reads a JSON text. Throws if an object has a key twice, which JSON.parse hides, or if isIJson says no. */
export function parseIJson(text, levels = 64) {
  const value = JSON.parse(text), stack = [];
  for (const [t] of String(text).matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const top = stack.at(-1);
    if (t === "{") stack.push({ keys: new Set(), key: true });
    else if (t === "[") stack.push({});
    else if (t === "}" || t === "]") stack.pop();
    else if (t === ",") { if (top.keys) top.key = true; }
    else if (t === ":") top.key = false;
    else if (top?.keys && top.key) { const k = JSON.parse(t); if (top.keys.has(k)) throw new Error("an object has the same key twice"); top.keys.add(k); }
  }
  if (!isIJson(value, levels)) throw new Error("a text or a number that not everybody reads alike, or too many levels");
  return value;
}

/** RFC 8785: the members in the order of their UTF-16 code units, and texts and numbers as ECMAScript writes them. Only for what isIJson accepts. */
export const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
  : v !== null && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);

/** What a message says, as proposal 0011 signs it: its parts, and its move if it has one. */
export const messageContent = ({ parts, metadata }) => canonical({ parts, ...(metadata?.agent_move !== undefined ? { agent_move: metadata.agent_move } : {}) });
export const MESSAGE_PROOF = "agent_message_proof", MESSAGE_TYPE = "agent-message+jwt", MESSAGE_1 = "message-1", MAX_PROOF = 4 * 1024;
