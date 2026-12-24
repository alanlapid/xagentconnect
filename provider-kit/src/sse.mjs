// Event streams (specification, section 8.1), read piece by piece: each character is looked at once, however the server
// cuts its answer. The starter kit and the checker each carry this file; npm test keeps them identical.
export const isEventStream = type => /^text\/event-stream\b/i.test(type ?? "");

/**
 * A function that takes the next piece of text and answers the JSON-RPC response with this id once it has arrived.
 * Comments and notifications are skipped. Only events closed by a blank line count.
 */
export function sseReader(id) {
  let line = "", data = [], first = true, afterCr = false, found;
  const event = () => { const text = data.join("\n"); data = []; if (!text) return; let m; try { m = JSON.parse(text); } catch { return; }
    if (m && typeof m === "object" && m.id === id && (m.result !== undefined || m.error !== undefined)) found = m; };
  return piece => {
    if (found || !piece) return found;
    let at = 0;
    if (first) { first = false; if (piece[0] === "\uFEFF") at = 1; }
    if (afterCr && piece[at] === "\n") at++; // the second half of a CRLF that was cut in two
    afterCr = false;
    for (const end = /\r\n?|\n/g; !found;) {
      end.lastIndex = at; const m = end.exec(piece);
      if (!m) { line += piece.slice(at); break; }
      line += piece.slice(at, m.index); at = m.index + m[0].length;
      afterCr = m[0] === "\r" && at === piece.length;
      if (line === "") event(); else if (/^data(:|$)/.test(line)) data.push(line.slice(5).replace(/^ /, ""));
      line = "";
    }
    return found;
  };
}

/** The same for a whole body. undefined: the response did not arrive. */
export const sseResponse = (text, id) => sseReader(id)(text);
