import { signingKeys } from "./jwt.mjs";

export const publicEs256 = keys => signingKeys(keys).length > 0;
export const challenge = r => r.headers.get("www-authenticate") !== null;
export const noPrivate = keys => Array.isArray(keys) && keys.every(k => !["d", "p", "q", "k"].some(m => m in k));
