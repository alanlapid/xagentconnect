#!/usr/bin/env node
// Partial conformance checker for xAgentConnect v0.1. Node 20 or later, no dependencies. See README.md.
// Run it only against systems you own or are allowed to test.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { normalizeHandle } from "./lib/handle.mjs";
import { NOT_CHECKED, notChecked, printable } from "./lib/context.mjs";
import { checkProvider, issuerOf, runProvider } from "./lib/provider.mjs";
import { checkSite, runSite } from "./lib/site.mjs";
import { exitCode, report, withoutActions } from "./lib/report.mjs";
export { normalizeHandle, NOT_CHECKED, checkProvider, checkSite, runProvider, runSite };

const USAGE = `xAgentConnect v0.1 partial conformance check

  xac-check.mjs --provider <domain> [--handle <handle>] [--connect] [options]    a provider
  xac-check.mjs --site <client_id URL> [--connection file.json [--call tool --args '{...}']] [options]    a website

--connect          makes a real connection: it starts a small website on this machine and prints a link. A person
                   approves with a passkey, answers one message and approves one action. A provider needs it for a pass.
--profile-version V  the version the connection of --connect is made with: 0.1 (the default), 0.2, or 0.3, a draft.
--mandates         with --connect and --profile-version 0.3: also a whole mandate (proposal 0016). The checker is the site
                   and the device. Your provider needs a record of the action check_reserve first: see README.md.
--data             with --connect: also one connection that gives invented data for one task (proposal 0008).
--provider-change  with --connect: also a person who comes with the list of an old provider, and one who leaves with a
                   list for another (proposal 0017). Both lists are for this check only.
--people           with --connect: also a contact between two people (proposal 0015). The checker is a second provider,
                   whose invented person asks yours, writes once and gets one answer.
--retired-handle H  an address of your provider whose account was deleted: it must not have an agent again (proposal 0013).
--listen PORT      the port of that website (4180). The provider knows it as https://site.test, sent to this machine.
--public <origin>  its https origin instead, if your proxy or tunnel leads to that port. For a provider on the internet.
--json             prints the report as JSON, and nothing else, on standard output.
--report <file>    also writes the JSON report to a file.
--map https://host=http://localhost:PORT    sends the requests for an https origin to a server of yours. Local testing only.
--connection file  describes a TEST connection. For a site: {"iss","sub","privateJwk"}, a key that your test deployment
                   trusts, "approvalKey" if the site asks for the owner's proof (0001), and "connection", the agent_connection of
                   the ID token, if it takes mandates or delegations (0016, 0014). For a provider:
                   {"inbox","accessToken"}; it sends a real message, and tests less than --connect.
                   "npm run demo -- --save conn.json" writes it when the connection is made.
XAC_ACCESS_TOKEN   with --inbox, the same for a provider without a file. The token goes only to that inbox URL.
--call             runs a real action. Use only test data.
--inbox-only       says that your site offers no actions. Then a document without agent_actions_mcp_url can get a pass, on
                   the client metadata alone. Without it the result is incomplete: a document cannot say what it leaves out.

Exit status: 0 pass, 1 at least one FAIL, 2 bad usage, 3 incomplete (nothing failed, and a part did not run), 4 out of reach.
The forms "provider <handle>" and "site <client_id URL>" also work; there, 0 means that nothing failed.`;

/** The command line. A program can use it too: say(line) gets the progress of --connect, hooks go to the connection. */
export async function main(argv, { say = line => console.error(line), hooks } = {}) {
  const options = { map: {}, token: process.env.XAC_ACCESS_TOKEN, maxTime: 90_000 }, startedAt = Date.now();
  const short = ["provider", "site"].includes(argv[0]) && argv[1] !== undefined;
  let kind = short ? argv[0] : undefined, target = short ? argv[1] : undefined, asJson = false, connect = false, mandates = false, data = false, change = false, people = false, inboxOnly = false, profileVersion, port = 4180, file, at, made;
  const args = short ? argv.slice(2) : argv;
  try {
    for (let i = 0; i < args.length; i++) {
      const name = args[i], value = () => { if (args[i + 1] === undefined) throw new Error(`${name} needs a value`); return args[++i]; };
      if (name === "--help" || name === "-h") { console.log(USAGE); return 0; }
      if (name === "--json") asJson = true;
      else if (name === "--connect") connect = true;
      else if (name === "--profile-version") { profileVersion = value(); if (!["0.1", "0.2", "0.3"].includes(profileVersion)) throw new Error("--profile-version is 0.1, 0.2 or 0.3"); }
      else if (name === "--mandates") mandates = true;
      else if (name === "--data") data = true;
      else if (name === "--provider-change") change = true;
      else if (name === "--people") people = true;
      else if (name === "--report") file = value();
      else if (name === "--provider" && !short) { kind = "provider"; options.provider = issuerOf(value()); }
      else if (name === "--handle" && !short) target = value();
      else if (name === "--retired-handle") options.retired = normalizeHandle(value()).handle;
      else if (name === "--site" && !short) { kind = "site"; target = value(); }
      else if (name === "--listen") { port = Number(value()); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--listen needs a port"); }
      else if (name === "--public") { at = new URL(value()); if (at.protocol !== "https:" || at.pathname !== "/") throw new Error("--public needs an https origin"); }
      else if (name === "--map") { const [from, to] = value().split("="); options.map[new URL(from).origin] = new URL(to).origin; }
      else if (name === "--inbox") options.inbox = value();
      else if (name === "--connection") options.connection = JSON.parse(readFileSync(value(), "utf8"));
      else if (name === "--inbox-only") inboxOnly = options.inboxOnly = true;
      else if (name === "--call") options.call = value();
      else if (name === "--args") options.args = JSON.parse(value());
      else throw new Error(`unknown option ${name}`);
    }
    if (!kind) { console.log(USAGE); return 2; }
    if (kind === "site") new URL(target); else if (target !== undefined) normalizeHandle(target);
    if (options.retired && kind !== "provider") throw new Error("--retired-handle is for a provider");
    if (inboxOnly && (kind !== "site" || options.connection || options.call)) throw new Error("--inbox-only is for a site, without --connection and --call");
    if (profileVersion && !connect) throw new Error("--profile-version needs --connect");
    if (mandates && profileVersion !== "0.3") throw new Error("--mandates needs --connect and --profile-version 0.3");
    for (const [name, on] of [["--data", data], ["--provider-change", change], ["--people", people]]) if (on && !connect) throw new Error(`${name} needs --connect`);
    if (connect) {
      if (!options.provider || !target) throw new Error("--connect needs --provider and --handle");
      if (!at && !options.map[options.provider]) throw new Error("a provider on the internet cannot reach this machine. Pass --public with an https origin that leads to the port of --listen, or --map for a provider on this machine");
      options.maxTime = undefined; // a person takes part
      options.connect = { site: at?.origin ?? "https://site.test", browser: at?.origin ?? `http://localhost:${port}`, port, say, profileVersion: profileVersion ?? "0.1", mandates, data, change, people, ...hooks,
        browserOf: url => { const u = new URL(url), to = options.map[u.origin]; return to ? to + u.pathname + u.search : url; } };
    }
    made = await (kind === "provider" ? runProvider : runSite)(target, options);
  } catch (e) { console.error(printable(e.message)); return 2; }

  const issuer = options.provider ?? made.found?.issuer;
  const r = report({ inboxOnly, profileVersion: connect ? profileVersion ?? "0.1" : undefined, kind, target: target ?? new URL(options.provider).host, provider: typeof issuer === "string" && issuer.startsWith("https://") ? printable(issuer) : undefined,
    results: made.results, missing: made.missing, notChecked: notChecked(kind, made.missing, made.results), map: options.map, startedAt });
  if (file) writeFileSync(file, JSON.stringify(r, null, 2) + "\n");
  if (asJson) console.log(JSON.stringify(r, null, 2));
  else {
    for (const x of r.results) console.log(`${x.status.padEnd(4)}  ${x.section.padEnd(4)} ${x.name}${x.detail ? `: ${x.detail}` : ""}`);
    console.log(`\n${r.counts.pass} passed, ${r.counts.fail} failed, ${r.counts.warn} warnings, ${r.counts.skip} skipped`);
    console.log(`\nResult: ${r.verdict.toUpperCase()}${r.environment === "local" ? " (local)" : ""}. ${r.statement}`);
    if (r.missing.length) console.log(`Did not run: ${r.missing.join(", ")}.`);
    if (r.missing.includes("connection") && !options.connection && !options.token) console.log("\nNO CONNECTION WAS TESTED. This run covers only what your side publishes.");
    if (withoutActions(kind, r.results)) console.log("\nNO CONNECTION WAS TESTED. The document has no agent_actions_mcp_url, so this run covers only the client metadata." + (inboxOnly ? "" : " If your site offers no actions, say so with --inbox-only."));
    console.log("\nNOT CHECKED by this run. Review it by hand:");
    for (const n of r.notChecked) console.log(`  - ${n}`);
  }
  return short ? (r.counts.fail ? 1 : 0) : exitCode(r);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
