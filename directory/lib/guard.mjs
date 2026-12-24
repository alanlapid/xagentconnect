/**
 * Loaded before the conformance checker (node --import). The checker follows addresses that a stranger's server
 * chose, so here, under every connection the process opens, whatever library opens it: port 443 only, the name
 * resolved once, every answer public, and the connection made to that answer (specification, section 10.1).
 */
import dns from "node:dns";
import net from "node:net";
import { isPublicAddress } from "../../demo-app/src/setup/verify.mjs";

const MAX_CONNECTIONS = 200;
const refuse = (why) => Object.assign(new Error(`refused address: ${why}`), { code: "EREFUSED" });

/** dns.lookup that answers only with public addresses. */
export const publicLookup = (resolve = dns.lookup) => (host, options, done) => {
  if (typeof options === "function") [options, done] = [{}, options];
  resolve(host, { family: options?.family ?? 0, hints: options?.hints, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.length || !found.every((a) => isPublicAddress(a.address))) return done(refuse("not public"));
    return options?.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
};

export function install(resolve) {
  const connect = net.Socket.prototype.connect, lookup = publicLookup(resolve);
  let opened = 0;
  net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (options === null || typeof options !== "object" || options.path || typeof options.host !== "string") throw refuse("only named hosts");
    const host = options.host.replace(/^\[|\]$/g, "");
    if (Number(options.port) !== 443) throw refuse("only port 443");
    if (net.isIP(host) && !isPublicAddress(host)) throw refuse("not public");
    if (++opened > MAX_CONNECTIONS) throw refuse("too many connections");
    options.lookup = lookup;
    return connect.apply(this, args);
  };
}
