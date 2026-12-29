// The data for one task (proposal 0008), the site's side: what your server may ask for, declared beforehand, and what your code
// gets. The kit keeps no value and puts none in a URL, a log or an error.
import { DATA, DATA_VERSION, requestProblem } from "./data-rules.mjs";

const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** What goes to the provider: only the members of the proposal. */
export const requestOf = ({ task, items }) => ({ type: DATA, version: DATA_VERSION, task, items });
const isPolicy = v => { try { const u = new URL(v); return typeof v === "string" && v === u.href && u.protocol === "https:" && !u.username && !u.password && v.length <= 500; } catch { return false; } };
export const dataPolicy = o => o.experimental?.data ? { policy_uri: o.policyUri } : {};

/** What is wrong with policyUri, dataRequests, onData and transaction, in words. */
export function dataProblems(o, isPath) {
  const names = ["policyUri", "dataRequests", "onData", "transaction"], list = [];
  if (o.experimental?.data !== true) return names.filter(k => o[k] !== undefined).map(k => `${k}: it goes with experimental.data: true`);
  if (!isPolicy(o.policyUri)) list.push("policyUri: the https address of your privacy notice, written as a browser shows it");
  if (typeof o.onData !== "function") list.push("onData: a function that takes what the person gave");
  if (o.transaction !== undefined && typeof o.transaction !== "function") list.push("transaction: a function from a request to the id of the order or booking under way, or null");
  if (!isObject(o.dataRequests) || !Object.keys(o.dataRequests).length) list.push("dataRequests: at least one, { task, items, form, after }");
  else for (const [name, r] of Object.entries(o.dataRequests)) {
    const bad = !/^[a-z0-9_-]{1,40}$/.test(name) ? "its name: small letters, numbers, - and _" : !isObject(r) ? "an object" : Object.keys(r).find(k => !["task", "items", "form", "after"].includes(k)) ?? requestProblem([requestOf(r)]);
    if (bad) list.push(`dataRequests.${name}: ${bad}`);
    // The connection is never the only way (section 7).
    if (!isPath(r?.form)) list.push(`dataRequests.${name}: form: the path of your own form for the same thing, which you have to offer beside the button`);
    if (r?.after !== undefined && !isPath(r.after)) list.push(`dataRequests.${name}: after: a path of your site`);
  }
  return list;
}
/** For onData: { name: { form, value } } without a prototype, so that a name is never anything but a name. */
export const givenTo = given => Object.assign(Object.create(null), Object.fromEntries(given));
