/** What the kit throws. `code` is for your program, `message` can be shown to a person, `retryAfter` is in seconds. */
export class SiteKitError extends Error {
  constructor(code, message, { status = 400, retryAfter, cause, ...more } = {}) { super(message, { cause }); Object.assign(this, { name: "SiteKitError", code, status, retryAfter, ...more }); }
}
export const refuse = (code, message, more) => new SiteKitError(code, message, more);
export const unavailable = (message = "That is not possible at the moment. Try again shortly.", retryAfter = 10, cause) => refuse("unavailable", message, { status: 503, retryAfter, cause });

/** Retry-After in seconds, from a number or a date. 0 if there is none that can be read. */
export function retryAfter(headers, now) {
  const v = headers.get("retry-after")?.trim() ?? "";
  if (/^\d{1,9}$/.test(v)) return Number(v);
  const at = Date.parse(v);
  return Number.isNaN(at) ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
}
