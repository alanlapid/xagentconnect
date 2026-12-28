/** JSON of an object in which no object has a key twice. Two readers could take the two values. */
export function parseStrict(text) {
  const value = JSON.parse(text), stack = [], need = (ok, why) => { if (!ok) throw new Error(why); };
  for (const [t] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const top = stack.at(-1);
    if (t === "{") stack.push({ keys: new Set(), key: true }); else if (t === "[") stack.push({}); else if (t === "}" || t === "]") stack.pop();
    else if (t === ",") { if (top.keys) top.key = true; } else if (t === ":") top.key = false;
    else if (top?.keys && top.key) { const k = JSON.parse(t); need(!top.keys.has(k), "an object has the same key twice"); top.keys.add(k); }
  }
  need(value !== null && typeof value === "object" && !Array.isArray(value), "not an object"); return value;
}
