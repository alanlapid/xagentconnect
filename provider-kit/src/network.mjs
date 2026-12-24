// Who a visitor is, for limits by address. One household or machine usually has a whole IPv6 /64, so that counts as one.
import { isIP } from "node:net";

/** An IPv4 address as it is, an IPv6 one as its network: "2001:db8:1:2::/64". Anything else is one visitor called "unknown". */
export function network(ip, bits = 64) {
  const address = String(ip ?? "").trim().replace(/^\[|\]$/g, "").replace(/%.*$/, ""), v = isIP(address);
  if (v !== 6) return v ? address : "unknown";
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::"), left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right], n = all.map(x => parseInt(x, 16));
  if (n.slice(0, 5).every(x => x === 0) && n[5] === 0xffff) return [n[6] >> 8, n[6] & 255, n[7] >> 8, n[7] & 255].join("."); // IPv4 written as IPv6
  return `${all.slice(0, bits / 16).join(":")}::/${bits}`;
}
