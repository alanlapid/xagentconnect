// A finite model of an approved call in xAgentConnect 0.1 (sections 6.5, 8.2, 8.3, 8.5 and 9), explored exhaustively.
// Every order of the steps below is tried, within the bounds, and the properties are checked in every state reached.
// It models the rules, not the code. Signatures and hashes are ideal: nobody forges or finds collisions. Only calls are
// covered: not discovery, OAuth, messages, key rotation or what a model or a person decides.
//
// Time runs in ticks. L: how long a call token is accepted (60 s and 30 s of clock difference). R: how long the provider
// retries (15 minutes). D: how long the site keeps its record (24 hours). What matters is their order: R + L <= D.

export const BASE = { proposals: 2, sends: 2, ticks: 4, L: 1, R: 1, D: 2,
  thief: false,     // somebody holds a copy of every token that was sent, and can send it again and change the content
  otherSite: false, // the second proposal belongs to another, hostile site that forwards what it receives to this one
  forger: false, forged: 1,    // somebody signs calls with the provider's key: a stolen key, or a dishonest provider
  proof: false,     // proposal 0001: a call needs the owner's signature over this approval and content
  // Rules of the text. A mutant switches one off, to see that the property depends on it.
  jti: true, record: true, atomic: true, body: true, audience: true, sameApproval: true, keepStuck: true, recheckTool: true, stopOnRevoke: true, expiry: true,
  honestUnknown: true, // after a request without an answer, a refused repeat is reported as "unknown" (8.5)
};

const clone = s => ({ ...s, p: s.p.map(q => ({ ...q })), w: s.w.slice(), jt: s.jt.slice(), r: Object.fromEntries(Object.entries(s.r).map(([k, v]) => [k, { ...v }])), chk: s.chk.slice(), e: { ...s.e }, bad: s.bad.slice() });
/** Forgets what can no longer make a difference, so that equal futures are one state. */
function tidy(x, c) {
  if (c.expiry) x.w = x.w.filter(w => x.t <= w.i + c.L || x.p.some(q => q.cur === w.j) || x.chk.some(q => q.j === w.j) || Object.values(x.r).some(r => r.s === 1 && r.j === w.j));
  if (x.w.length > 1) x.w.sort((a, b) => a.j < b.j ? -1 : 1);
  x.jt = x.jt.filter(j => x.w.some(w => w.j === j));
  for (const q of x.p) { if (q.fin && !c.proof) q.at = -1; if (q.k || q.fin || q.s === 3) q.v = 0; }
  if (x.rev >= 0 && x.t > x.rev + c.L) x.rev = -2; // -2: long ago
  if (x.p.every(q => q.k || q.fin || q.s === 3)) x.tool = 1;
  return x;
}
const text = s => JSON.stringify([s.t, s.fg, s.grant, s.rev, s.link, s.cut, s.tool, s.p.map(q => Object.values(q)), s.w.map(w => Object.values(w)), s.jt, Object.entries(s.r).sort().map(([k, v]) => [k, ...Object.values(v)]), s.chk, Object.entries(s.e).sort(), s.bad]);
export function initial(c) {
  return { t: 0, fg: 0, grant: 1, rev: -1, link: 1, cut: -1, tool: 0,
    p: Array.from({ length: c.proposals }, () => ({ s: 0, v: 0, at: -1, k: 0, cur: "", fin: "" })), // s: 0 none, 1 shown, 2 approved, 3 refused
    w: [],      // tokens sent: j, a (approval), c (content), i (issued), x (audience: 0 this site)
    jt: [], r: {}, chk: [],
    e: {}, bad: [] };
}
const FORGED = 9;

/** All states one step away: [name, state]. */
export function next(s, c) {
  const out = []; const go = (name, f) => { const x = clone(s); f(x); out.push([name, x]); };
  const flag = (x, p) => { if (!x.bad.includes(p)) x.bad.push(p); };
  const accepted = tk => !c.expiry || s.t <= tk.i + c.L;

  if (s.t < c.ticks) go("time passes", x => { x.t++;
    for (const [a, r] of Object.entries(x.r)) if (r.s === 2 && x.t > r.at + c.D) delete x.r[a]; });
  if (s.tool === 0) go("the site changes the tool", x => { x.tool = 1; });
  if (s.grant) go("the owner revokes at the provider", x => { x.grant = 0; x.rev = x.t; });
  if (s.link && !s.grant) go("the site learns of the revocation", x => { x.link = 0; });
  if (s.link) go("the owner disconnects at the site", x => { x.link = 0; x.cut = 0; });

  s.p.forEach((p, i) => {
    const site = c.otherSite && i === 1 ? 1 : 0;
    if (p.s === 0 && s.grant) go(`the owner asks for ${i}; it is shown`, x => { x.p[i].s = 1; x.p[i].v = x.tool; });
    if (p.s === 1 && s.grant) { go(`the owner approves ${i}`, x => { x.p[i].s = 2; x.p[i].at = x.t; }); go(`the owner refuses ${i}`, x => { x.p[i].s = 3; }); }
    if (p.s === 2 && !p.fin && p.k < c.sends && s.t <= p.at + c.R && (s.grant || !c.stopOnRevoke)) {
      if (!p.k && c.recheckTool && p.v !== s.tool) go(`${i} is cancelled: the tool changed`, x => { x.p[i].fin = "cancelled"; });
      else go(`the provider sends ${i}`, x => { const q = x.p[i];
        if (!q.k && q.v !== x.tool) flag(x, "toolUnchanged");
        if (!x.grant) flag(x, "noSendAfterRevocation");
        const a = c.sameApproval ? `${i}` : `${i}.${q.k}`;
        q.cur = `${i}${q.k++}`; x.w.push({ j: q.cur, a, c: i, i: x.t, x: site, f: 0 }); });
    }
    if (p.s === 2 && !p.fin && p.k && (s.t > p.at + c.R || p.k >= c.sends || !s.grant)) go(`the provider gives up on ${i}: outcome unknown`, x => { x.p[i].fin = "unknown"; x.p[i].cur = ""; });
  });
  if (c.forger && s.fg < c.forged) for (let k = 0; k < c.proposals; k++) for (const a of [`${FORGED}`, `${k}`])
    go(`a call is forged: content ${k}, approval ${a}`, x => { x.w.push({ j: `f${x.fg++}`, a, c: k, i: x.t, x: 0, f: 1 }); });

  /** The answer to the request with token tk: it arrives or it is lost. */
  const answers = (x, tk, what, name) => {
    const i = x.p.findIndex(q => q.cur === tk.j && !q.fin); if (i < 0) return out.push([name, x]);
    const y = clone(x), q = y.p[i]; q.cur = ""; out.push([`${name}; the answer is lost`, y]);
    const z = clone(x), r = z.p[i]; r.cur = "";
    if (what === "result") r.fin = "done";
    if (what === "refused") r.fin = c.honestUnknown && r.k > 1 ? "unknown" : "refused";
    out.push([`${name}; the answer arrives`, z]);
  };
  const start = (x, tk, content) => {
    x.r[tk.a] = { c: content, s: 1, at: x.t, j: tk.j, };
    const own = x.p[content], approved = !tk.x && own?.s === 2 && (tk.a === `${content}` || tk.a.startsWith(`${content}.`));
    if (!approved) flag(x, "onlyApproved");
    if (x.rev === -2 || (x.rev >= 0 && x.t > x.rev + c.L)) flag(x, "nothingLongAfterRevocation");
    if (x.cut >= 0) flag(x, "nothingAfterSiteDisconnect");
  };
  for (const tk of s.w) {
    const waiting = s.p.some(q => q.cur === tk.j); // the provider's own request, still under way
    if (tk.x && !c.thief && !c.otherSite) continue;
    if (!waiting && !c.thief && !tk.f && !(tk.x && c.otherSite)) continue;
    if (!c.thief && s.jt.includes(tk.j)) continue; // without a thief, a request arrives once
    const contents = c.thief ? s.p.map((_, k) => k) : [tk.c];
    for (const content of contents) {
      const name = `the site receives token ${tk.j} with content ${content}`, x = clone(s);
      const proofOk = !c.proof || (s.p[content]?.s === 2 && tk.a === `${content}` && s.t <= s.p[content].at + c.R);
      if (!s.link || !accepted(tk) || (c.jti && s.jt.includes(tk.j)) || (c.body && content !== tk.c) || (c.audience && tk.x) || !proofOk) { answers(x, tk, "refused", name); continue; }
      if (!x.jt.includes(tk.j)) { x.jt.push(tk.j); x.jt.sort(); }
      const rec = c.record ? x.r[tk.a] : undefined;
      if (rec) { answers(x, tk, rec.c !== content ? "refused" : rec.s === 2 ? "result" : "again", name); continue; }
      if (!c.atomic) { if (!x.chk.some(q => q.j === tk.j && q.c === content)) x.chk.push({ j: tk.j, c: content }); out.push([`${name}: no record found`, x]); continue; }
      start(x, tk, content); out.push([`${name}: recorded, starts`, x]);
    }
  }
  s.chk.forEach((q, n) => go(`token ${q.j}: recorded, starts`, x => { x.chk.splice(n, 1); start(x, x.w.find(w => w.j === q.j), q.c); effect(x, x.w.find(w => w.j === q.j).a); }));
  /** The effect takes place. Content 1 stands for an irreversible one: it waits for the confirmation at the site (section 9). */
  function effect(x, a) { const r = x.r[a]; x.e[a] = (x.e[a] ?? 0) + 1; if (x.e[a] > 1) flag(x, "atMostOnce");
    const base = a.split(".")[0]; if (Object.entries(x.e).filter(([k]) => k.split(".")[0] === base).reduce((n, [, v]) => n + v, 0) > 1) flag(x, "atMostOnce"); r.s = 2; }
  if (c.atomic) for (const [a, r] of Object.entries(s.r)) if (r.s === 1) {
    const x = clone(s); effect(x, a); answers(x, s.w.find(w => w.j === r.j), "result", `the site runs ${a} and stores the result`);
    // It stops halfway. With the rule, the record stays in progress; without it, a repeat may run the action again.
    if (!c.keepStuck) go(`the site runs ${a}, fails before storing, and drops the record`, y => { effect(y, a); delete y.r[a]; });
  }
  for (const [, x] of out) for (const [i, q] of x.p.entries())
    if (["refused", "cancelled"].includes(q.fin) && (x.e[`${i}`] || x.r[`${i}`])) flag(x, "truthfulOutcome");
  return out;
}

export const PROPERTIES = {
  onlyApproved: "what the site starts is exactly what the owner approved, for this site",
  atMostOnce: "one approval has at most one effect",
  toolUnchanged: "no call is first sent after the provider could see that the tool changed",
  noSendAfterRevocation: "the provider sends nothing after the owner revokes",
  nothingLongAfterRevocation: "nothing starts later than one token life after the owner revokes",
  nothingAfterSiteDisconnect: "nothing starts after the owner disconnects at the site",
  truthfulOutcome: "the owner is never told \"refused\" about an action that the site started",
};

/** Breadth first, so a counterexample is one of the shortest. Stops at the first state that breaks one of `wanted`. */
export function explore(config = {}, wanted = Object.keys(PROPERTIES), trace = false) {
  const c = { ...BASE, ...config }, s0 = initial(c), seen = trace ? new Map([[text(s0), null]]) : new Set([text(s0)]);
  let level = [s0], steps = 0, depth = 0;
  while (level.length) {
    const more = [];
    for (const s of level) { const from = trace && text(s);
      for (const [name, x] of next(s, c)) { steps++;
        tidy(x, c); x.bad = x.bad.filter(b => wanted.includes(b)); const key = text(x);
        if (seen.has(key)) continue; trace ? seen.set(key, [from, name]) : seen.add(key);
        if (x.bad.length) { if (!trace) return explore(config, wanted, true); const way = []; for (let k = key; seen.get(k); k = seen.get(k)[0]) way.unshift(seen.get(k)[1]); return { holds: false, broken: x.bad[0], trace: way, states: seen.size, steps }; }
        more.push(x); } }
    if (more.length) depth++;
    level = more;
  }
  return { holds: true, states: seen.size, steps, depth };
}
