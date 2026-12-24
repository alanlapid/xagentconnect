/** Names and domains that could be taken for another one. Deterministic: folding, a small table of look-alike letters and one edit of distance. */
import { domainToUnicode } from "node:url";
import { readFileSync } from "node:fs";

export const RULES = JSON.parse(readFileSync(new URL("../rules.json", import.meta.url), "utf8"));

// Cyrillic, Greek and other letters that are drawn like a Latin one
const LOOKS = new Map(Object.entries({
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ј: "j", ѕ: "s", һ: "h", ԁ: "d", ԛ: "q", ԝ: "w", ӏ: "l", ѵ: "v", ɡ: "g", к: "k", ո: "n", ս: "u", օ: "o",
  А: "a", В: "b", Е: "e", Н: "h", К: "k", М: "m", О: "o", Р: "p", С: "c", Т: "t", У: "y", Х: "x", І: "i", Ј: "j", Ѕ: "s", Ԛ: "q", Ԝ: "w",
  α: "a", ο: "o", ν: "v", ρ: "p", υ: "u", ι: "i", κ: "k", χ: "x", γ: "y", ω: "w",
  Α: "a", Β: "b", Ε: "e", Ζ: "z", Η: "h", Ι: "i", Κ: "k", Μ: "m", Ν: "n", Ο: "o", Ρ: "p", Τ: "t", Υ: "y", Χ: "x",
  ı: "i", ł: "l", ø: "o", đ: "d", ħ: "h", ß: "ss", æ: "ae", œ: "oe", Ł: "l", Ø: "o", Đ: "d",
}));

/** Every letter as the Latin one it looks like, without accents, in lower case. */
export const latin = (text) => [...text.normalize("NFKD").replace(/\p{M}/gu, "")].map((c) => LOOKS.get(c) ?? c).join("").toLowerCase();
/** What a hurried eye keeps of a word. Two words with one skeleton look alike. */
export const skeleton = (text) => latin(text).replace(/[^\p{L}\p{N}]/gu, "").replace(/0/g, "o").replace(/[1i]/g, "l").replace(/5/g, "s").replace(/rn/g, "m").replace(/vv/g, "w");

/** Letters of another alphabet used to draw a Latin word, or mixed with Latin ones. */
export function deceptive(text) {
  const other = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}]/u;
  if (!other.test(text)) return false;
  return /\p{Script=Latin}/u.test(text) || !other.test(latin(text));
}

/** At most one letter added, dropped, changed or swapped with its neighbour. */
export function near(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0]);
}

export const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);
/** The domain as a person reads it, without the part that belongs to a hosting platform. */
const shown = (domain) => {
  const platform = RULES.hosting.find((h) => domain.endsWith(`.${h}`));
  return domainToUnicode(platform ? `${domain.slice(0, -platform.length - 1)}.${platform.split(".").at(-1)}` : domain) || domain;
};
/** An international domain that draws Latin letters with another alphabet. */
export const deceptiveDomain = (domain) => shown(domain).split(".").some(deceptive);
/** the domain without its last label: acme.example and acme.test look alike */
const stem = (domain) => skeleton(shown(domain).split(".").slice(0, -1).join("."));
const alike = (a, b) => a === b || (Math.min(a.length, b.length) >= 6 && near(a, b));

/** The protected name that this name or domain uses without being its owner, if any. */
export function protectedName(name, domain, rules = RULES) {
  const words = [...name.split(/[^\p{L}\p{N}]+/u), ...shown(domain).split(/[.-]/)].filter(Boolean).map(skeleton);
  const wholes = [skeleton(name), stem(domain)];
  for (const [mark, owners] of Object.entries(rules.protected)) {
    if (owners.some((o) => within(domain, o))) continue;
    const s = skeleton(mark);
    if (words.includes(s) || (mark.length >= 6 && wholes.some((w) => w.includes(s)))) return mark;
  }
}

/** The listed provider that this one could be taken for, if any. distinct: pairs the owner has decided are different. */
export function lookalike({ name, domain }, listed, distinct = []) {
  const cleared = (other) => distinct.some((p) => p.includes(domain) && p.includes(other));
  return listed.find((e) => e.domain !== domain && !cleared(e.domain) &&
    (alike(skeleton(name), skeleton(e.name)) || alike(stem(domain), stem(e.domain))))?.domain;
}
