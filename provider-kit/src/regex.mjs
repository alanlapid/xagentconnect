// Regular expressions written by strangers (section 8.1): a matcher whose time grows with the length of the text and
// nothing else. It takes the usual part of the syntax. For anything beyond it, compile() throws and the tool is dropped.
const LIMIT = 1000; // states
const STEPS = 5000; // of construction, for one pattern: a repeated empty group makes no states, and still costs time
const RANGES = { d: [[48, 57]], w: [[48, 57], [65, 90], [95, 95], [97, 122]], s: [[9, 13], [32, 32], [160, 160], [5760, 5760], [8192, 8202], [8232, 8233], [8239, 8239], [8287, 8287], [12288, 12288], [65279, 65279]] };
const CONTROL = { n: 10, r: 13, t: 9, f: 12, v: 11, 0: 0 };
const fail = () => { throw new Error("unsupported pattern"); };
/** ranges: sorted and apart from each other. */
const inside = (ranges, c) => { let lo = 0, hi = ranges.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, [a, b] = ranges[m]; if (c < a) hi = m - 1; else if (c > b) lo = m + 1; else return true; } return false; };
const invert = ranges => { const out = []; let next = 0; for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) { if (a > next) out.push([next, a - 1]); next = Math.max(next, b + 1); } if (next <= 0x10ffff) out.push([next, 0x10ffff]); return out; };

/** budget: { left }, shared by the patterns of one tool list, so that many costly ones cannot add up. */
export function compile(source, budget = { left: STEPS }) {
  const p = [...source]; let i = 0, size = 0, steps = 0;
  if (p.length > 1000) fail();
  const node = n => { if (++size > LIMIT) fail(); return n; };
  const escape = inClass => {
    const c = p[i++];
    if (c === undefined) fail();
    if (RANGES[c]) return RANGES[c];
    if (RANGES[c.toLowerCase()]) return invert(RANGES[c.toLowerCase()]);
    if (c === "0" && /\d/.test(p[i] ?? "")) fail();
    if (Object.hasOwn(CONTROL, c)) return [[CONTROL[c], CONTROL[c]]];
    if (c === "x" || c === "u") {
      let hex;
      if (c === "u" && p[i] === "{") { const end = p.indexOf("}", i); hex = p.slice(i + 1, end).join(""); i = end + 1; } else { const n = c === "x" ? 2 : 4; hex = p.slice(i, i += n).join(""); if (hex.length !== n) fail(); }
      if (!/^[0-9a-fA-F]{1,6}$/.test(hex) || parseInt(hex, 16) > 0x10ffff) fail();
      return [[parseInt(hex, 16), parseInt(hex, 16)]];
    }
    if (/[\^$\\.*+?()[\]{}|/]/.test(c) || (inClass && c === "-")) return [[c.codePointAt(0), c.codePointAt(0)]];
    return fail(); // \b, \p{...}, back references and the rest
  };
  const charClass = () => {
    const not = p[i] === "^" && !!++i, ranges = [];
    for (;;) {
      if (i >= p.length) fail();
      if (p[i] === "]") { i++; break; }
      const one = () => p[i] === "\\" ? (i++, escape(true)) : (c => [[c, c]])(p[i++].codePointAt(0));
      const a = one();
      if (p[i] === "-" && p[i + 1] !== "]" && p[i + 1] !== undefined) {
        i++; const b = one();
        if (a.length !== 1 || b.length !== 1 || a[0][0] !== a[0][1] || b[0][0] !== b[0][1] || a[0][0] > b[0][0]) fail();
        ranges.push([a[0][0], b[0][0]]);
      } else ranges.push(...a);
    }
    const outside = invert(ranges);
    return { set: not ? outside : invert(outside) }; // sorted and merged
  };
  const atom = depth => {
    const c = p[i++];
    if (c === "(") {
      if (depth > 20) fail();
      if (p[i] === "?") { if (p[i + 1] !== ":") fail(); i += 2; }
      const inner = either(depth + 1);
      if (p[i++] !== ")") fail();
      return inner;
    }
    if (c === "[") return charClass();
    if (c === ".") return { set: invert([[10, 10], [13, 13], [8232, 8233]]) };
    if (c === "^" || c === "$") return { edge: c };
    if (c === "\\") return { set: escape(false) };
    if (/[*+?{}\])]/.test(c)) fail();
    return { set: [[c.codePointAt(0), c.codePointAt(0)]] };
  };
  const sequence = depth => {
    const list = [];
    while (i < p.length && p[i] !== "|" && p[i] !== ")") {
      let a = node(atom(depth));
      const q = p[i];
      if (q === "*" || q === "+" || q === "?" || q === "{") {
        if (a.edge) fail();
        i++;
        let [min, max] = q === "*" ? [0, Infinity] : q === "+" ? [1, Infinity] : [0, 1];
        if (q === "{") {
          const end = p.indexOf("}", i), m = /^(\d{1,4})(,(\d{0,4}))?$/.exec(end < 0 ? "" : p.slice(i, end).join(""));
          if (!m) fail();
          i = end + 1; min = Number(m[1]); max = m[2] === undefined ? min : m[3] === "" ? Infinity : Number(m[3]);
          if (max < min) fail();
        }
        if (p[i] === "?") i++; // lazy: the same answer to "does it match"
        if (/[*+?{]/.test(p[i] ?? "")) fail();
        a = { repeat: a, min, max };
      }
      list.push(a);
    }
    return { list };
  };
  const either = depth => { const options = [sequence(depth)]; while (p[i] === "|") { i++; options.push(sequence(depth)); } return options.length === 1 ? options[0] : { options }; };
  const tree = either(0);
  if (i !== p.length) fail();

  // Thompson's construction: each state is { set, to } or { to: [...] } (free moves), or an edge condition.
  const states = [], state = s => { if (states.length >= LIMIT) fail(); return states.push(s) - 1; };
  const build = (n, next) => {
    if (++steps > STEPS || --budget.left < 0) fail();
    if (n.set) return state({ set: n.set, to: next });
    if (n.edge) return state({ edge: n.edge, free: [next] });
    if (n.options) return state({ free: n.options.map(o => build(o, next)) });
    if (n.list) return n.list.reduceRight((to, x) => build(x, to), next);
    let to = next;
    if (n.max === Infinity) { const loop = state({ free: [] }); states[loop].free.push(build(n.repeat, loop), next); to = loop; }
    else for (let k = n.min; k < n.max; k++) to = state({ free: [build(n.repeat, to), next] });
    for (let k = 0; k < n.min; k++) to = build(n.repeat, to);
    return to;
  };
  const end = state({ end: true }), start = build(tree, end);

  /** Does the pattern match anywhere in the text? */
  const matches = text => {
    const chars = [...text]; let current = new Set();
    const add = (s, at, into) => {
      const stack = [s];
      while (stack.length) {
        const k = stack.pop(), x = states[k];
        if (into.has(k) || (x.edge === "^" && at !== 0) || (x.edge === "$" && at !== chars.length)) continue;
        into.add(k);
        if (x.free) stack.push(...x.free);
      }
    };
    for (let at = 0; ; at++) {
      add(start, at, current);
      if (current.has(end)) return true;
      if (at === chars.length) return false;
      const c = chars[at].codePointAt(0), next = new Set();
      for (const k of current) if (states[k].set && inside(states[k].set, c)) add(states[k].to, at + 1, next);
      current = next;
    }
  };
  // What one character can cost: every state and free move once, and a search in each set.
  const cost = states.reduce((sum, s) => sum + 1 + (s.free?.length ?? 0) + (s.set ? Math.log2(s.set.length + 1) : 0), 0);
  return Object.assign(matches, { cost: Math.ceil(cost) });
}
