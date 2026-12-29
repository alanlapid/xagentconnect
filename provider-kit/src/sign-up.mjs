// People without a handle (section 6.6): somebody presses Connect Agent, creates an agent here and connects it in the same
// visit. Off unless you pass `signUp`. SIGN-UP-THREATS.md, in the repository, says what each check is for.
//
// Nobody is signed in, so the browser is known by a cookie of its own and the limits count by network. The account is
// yours: create() makes it. The kit asks for the name, shows the consent, checks the passkey and gives the grant.
import { random, sha256 } from "./jose.mjs";
import { allowedClientId, refuse } from "./sites.mjs";
import { startOf } from "./passkey.mjs";
import { network } from "./network.mjs";

const MINUTE = 60_000, HOUR = 60 * MINUTE, REQUEST = 8 * 1024;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** Names that people take for the provider itself, and those that mail and the web give a meaning (RFC 2142). */
const RESERVED = new Set("abuse account accounts admin administrator api auth billing contact help hostmaster info login mail noc no-reply noreply owner postmaster root security signin signup staff status support system team webmaster www".split(" "));
const isFunction = v => typeof v === "function", isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

/** What is wrong with the option, in words. domains: those where you give out handles. */
export function signUpProblems(o, domains = []) {
  if (!isObject(o)) return ["signUp: an object with at and create"];
  const list = [], known = ["at", "create", "allow", "links"], other = Object.keys(o).filter(k => !known.includes(k));
  if (other.length) list.push(`signUp: ${other.join(", ")} is not one of ${known.join(", ")}`);
  if (typeof o.at !== "string" || !/^[@.]/.test(o.at) || !domains.some(d => String(d).toLowerCase() === o.at.slice(1))) list.push("signUp.at: what follows the name in a handle, \"@\" or \".\" and one of your handleDomains, for example \"@agents.example\"");
  if (!isFunction(o.create)) list.push("signUp.create: a function that makes the account");
  if (o.allow !== undefined && !isFunction(o.allow)) list.push("signUp.allow: a function that answers whether a name may be taken");
  if (o.links !== undefined && !(Array.isArray(o.links) && o.links.every(l => typeof l?.text === "string" && l.text && /^https:\/\//.test(l.url) && URL.canParse(l.url)))) list.push("signUp.links: a list of { text, url }, with https addresses, such as your terms and your privacy notice");
  return list;
}

export function createSignUp(x, { at, create: makeAccount, allow = () => true, links = [], hosts, secure }) {
  const { store, now, path, auth, agents, addresses, sites, pages, respond, limitVisitor, limits, verify, read, binding, backTo, browserUrl, finish, opened, isOpen, answered, data } = x;
  const cookie = secure ? "__Host-xac-sign-up" : "xac-sign-up", domain = at.slice(1);
  const cookieText = (value, age) => `${cookie}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  const browserOf = request => new RegExp(`(?:^|;\\s*)${cookie}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(request.headers.get("cookie") ?? "")?.[1];
  const siteOrigin = url => new URL(browserUrl(url)).origin;
  const withCookies = (answer, ...list) => { for (const c of list) answer.headers.append("set-cookie", c); return answer; };

  /** The handle that somebody typed the name of, or undefined. Only what cannot be mistaken for another alphabet or for the provider. */
  function handleOf(typed) {
    let name = String(typed ?? "").trim().replace(/[A-Z]/g, c => c.toLowerCase()).replace(/^@/, ""); if (name.endsWith(at)) name = name.slice(0, -at.length);
    return LABEL.test(name) && name.slice(2, 4) !== "--" && !hosts.includes(`${name}.${domain}`) ? name + at : undefined;
  }
  const nameOf = handle => handle.slice(0, -at.length);

  /** q: what is in the address: the request itself, or the name of one that the site pushed (proposal 0008). */
  function namePage(q, status, { typed = "", problem } = {}) {
    const site = allowedClientId(q.get("client_id") ?? ""); if (!site) throw refuse(400, "This site’s client_id is not an address the protocol allows.");
    const again = `/authorize?${q}`; if (again.length > REQUEST) throw refuse(400, "The site’s request is too long.");
    return Promise.resolve(auth.signInUrl(again)).then(signIn => respond.page(pages.chooseName({ siteHost: site.host, at, typed, problem, request: q.toString(), signIn }), status, [siteOrigin(site.href)]));
  }

  /** The first page. Whoever opens it, or is sent here by an image, makes the kit fetch nothing and keep nothing. */
  async function ask(request, q, link = q) {
    await x.closing.refuseNew();
    const given = q.get("login_hint") ?? "", hint = given.toLowerCase().endsWith(at) ? handleOf(given) : undefined, answer = await namePage(link, 200, { typed: hint && nameOf(hint) }); // a suggestion, and not looked up
    return browserOf(request) ? answer : withCookies(answer, cookieText(random(), 3600));
  }

  /** The name was typed. From here on the request is read like any other, and counts for this network. */
  async function start(request, form, ip) {
    const { q, link, pushed } = await opened(new URLSearchParams(form.get("request") ?? "")), browser = browserOf(request);
    if (q.get("prompt") !== "create") throw refuse(400, "That form is not complete. Start again at the site.");
    if (await auth.owner(request)) return respond.redirect(`/authorize?${link}`); // signed in meanwhile: 6.3 applies
    if (!browser) throw refuse(403, "Your browser did not keep the cookie of this page, so it cannot be told apart from others. Allow it, then start again at the site.");
    await x.closing.refuseNew();
    // Every name counts, before anybody looks whether it exists: "taken" is an answer about a person (6.6).
    const refused = form.get("answer") === "refuse";
    if (!refused && (!await limitVisitor("sign-up-name", ip, limits.signUpNames) || !await limitVisitor("sign-up-names", ip, limits.signUpNames * 6, HOUR))) throw Object.assign(refuse(429, "Too many names were tried from here. Wait a while."), { again: `/authorize?${link}` });
    // Also "do not connect" reads the site's document, so that the person can be sent back: that is counted too.
    if (!await limitVisitor("sign-up-site", ip, limits.signUpNames * 3)) throw refuse(429, "Too many attempts from your network. Try again in a few minutes.");
    const r = await read(q, `network ${network(ip)}`, { link, pushed }); if (r.answer) return r.answer;
    if (refused) await answered(r.pending);
    if (refused) return backTo(r.redirectUri, q.get("state"), { error: "access_denied" });
    const typed = String(form.get("name") ?? "").slice(0, 100), handle = handleOf(typed);
    if (!handle) return namePage(link, 400, { typed, problem: "That cannot be a handle. Use letters without accents, numbers and hyphens, 63 at most." });
    if (await taken(handle, ip)) return namePage(link, 409, { typed, problem: "That handle is taken. Try another." });
    const id = random(), p = { ...r.pending, handle, browser: sha256(browser), ...(r.wantsProof ? { proof: "new" } : {}) };
    await store.create("sign-up", id, p, { expiresAt: now() + 10 * MINUTE });
    if (p.data) return details(id, p, browser, (await store.get("sign-up", id)).version);
    return consentPage(id, p, browser, { host: r.s.host, claimedName: r.claimedName, act: r.act });
  }
  const consentPage = async (id, p, browser, { host, claimedName, act }, { given, ...fields } = {}) => respond.page(pages.consent({ siteHost: host, claimedName, handle: p.handle, act, proof: p.proof, replaces: false, signUp: { links }, given,
    fields: { request: id, ...fields }, options: await verify.accountOptions(browser, binding(id, p), p.handle) }), 200, [siteOrigin(p.redirectUri)]);
  /** The items of proposal 0008, before the ceremony that creates the account: it counts only for values that were on screen. */
  const details = (id, p, browser, version, form) => data.step({ id, p, form, at: { action: `${path}/sign-up/data`, refuse: `${path}/sign-up/create` }, formTo: [siteOrigin(p.redirectUri)],
    change: next => store.replace("sign-up", id, version, next, { expiresAt: now() + 10 * MINUTE }), review: (next, open, given) => consentPage(id, next, browser, p.data, { given, open }) });
  async function dataStep(request, form) {
    const id = form.get("request") ?? "", held = await store.get("sign-up", id), browser = browserOf(request);
    if (!held?.value.data || !browser || held.value.browser !== sha256(browser)) throw refuse(403, "This request was answered already, or it is too old. Start again at the site.");
    return details(id, held.value, browser, held.version, form);
  }
  /** One answer for a name that somebody has, had, or may not have. Each is looked at, so that the time does not tell them apart. */
  async function taken(handle, ip) {
    const all = await Promise.all([addresses.inUse(handle), addresses.free(handle).then(free => !free), Promise.resolve(allow({ name: nameOf(handle), handle, ip })).then(ok => ok !== true)]);
    return RESERVED.has(nameOf(handle)) || all.includes(true);
  }

  /** The passkey was made, with the handle, the host and the scopes on screen: it counts for this one grant (6.6). */
  async function create(request, form, ip) {
    const id = form.get("request") ?? "", p = (await store.get("sign-up", id))?.value, browser = browserOf(request);
    if (!p || !browser || p.browser !== sha256(browser)) throw refuse(403, "This request was answered already, or it is too old. Start again at the site.");
    if (await auth.owner(request)) { await store.take("sign-up", id); return respond.redirect(p.again); }
    if (form.get("decision") !== "approve") { await store.take("sign-up", id); await answered(p); return backTo(p.redirectUri, p.state, { error: "access_denied" }); }
    const again = e => Object.assign(e, { again: p.again });
    let passkey; try { passkey = await verify.account(browser, binding(id, p), form.get("created")); } catch (e) { throw again(e); }
    const picked = p.data && data.approved(id, p, form.get("open"));
    if (!await store.take("sign-up", id)) throw refuse(403, "This request was answered already.");
    // Everything that can still say no does so before there is an account.
    if (!await limitVisitor("sign-up", ip, limits.signUps, HOUR)) throw again(refuse(429, "Too many accounts were created from here. Try again in an hour."));
    await x.closing.refuseNew(); await sites.site(p.clientId, { by: `network ${network(ip)}` });

    if (!await isOpen(p)) throw refuse(403, "This request was answered already. No account was created. Start again at the site.");

    const hold = await addresses.hold(p.handle), gone = () => namePage(new URLSearchParams(p.again.slice(p.again.indexOf("?") + 1)), 409, { typed: nameOf(p.handle), problem: "Somebody took that handle a moment ago. No account was created. Try another." });
    if (!hold) return gone();
    if (await addresses.inUse(p.handle)) { await hold.release(); return gone(); }
    const made = await makeAccount({ handle: p.handle, passkey, ip }); // if it throws, nobody knows what was made: the hold ends by itself
    if (made === null) { await hold.release(); return gone(); }
    const owner = { id: made?.ownerId, session: made?.session }, cookies = [].concat(made?.setCookie ?? []), agent = await checked(owner, cookies, p.handle, passkey);
    if (!await hold.settle(owner.id)) throw new Error(`signUp.create took so long that ${p.handle} went to somebody else`);
    if (!await agents.byHandle(p.handle)) throw new Error(`signUp.create: ${p.handle} is not served`);

    const { browser: _, ...grant } = p;
    return withCookies(await finish(owner, { ...grant, ownerId: owner.id, session: sha256(owner.session), agentId: agent.id }, picked), ...cookies, cookieText("", 0));
  }

  /**
   * The first passkey counts only for an account that was made in this very request. In one that existed before it would be
   * a new credential, which has to wait (8.2 rule 5). So the kit looks, and grants nothing when it is not so.
   */
  async function checked(owner, cookies, handle, passkey) {
    const no = why => { throw new Error(`signUp.create: ${why}. Nothing was connected`); };
    if (typeof owner.id !== "string" || !owner.id || typeof owner.session !== "string" || !owner.session || !cookies.length || !cookies.every(c => typeof c === "string")) no("it must answer { ownerId, session, setCookie }, or null if the handle is taken");
    const [mine, keys] = [await agents.ofOwner(owner.id), await auth.passkeys(owner.id)], [agent] = mine;
    if (mine.length !== 1 || agent.handle !== handle || agent.ownerId !== owner.id || agent.discoverable === false) no("the new account must have the new agent, which can be found, and no other");
    if (keys.length !== 1 || keys[0].id !== passkey.id || startOf(keys[0].usableFrom) > now()) no("the new account must have the new passkey, usable now, and no other");
    return agent;
  }

  return { ask, start, create, dataStep };
}
