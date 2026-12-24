// Stands in for conformance/xac-check.mjs: the interface that lib/checker.mjs expects.
const args = process.argv.slice(2), at = args.indexOf("--handle"), handle = at < 0 ? undefined : args.splice(at, 2)[1], [flag, domain, format] = args;
if (flag !== "--provider" || format !== "--json" || args.length !== 3) process.exit(2);
const CODE = { pass: 0, fail: 1, incomplete: 3, unreachable: 4 };
const say = (results, verdict, more = {}) => { console.log(JSON.stringify({ report: "xagentconnect-conformance", reportVersion: 1, kind: "provider", target: handle ?? domain, environment: "public", verdict, missing: handle ? ["connection"] : ["handle", "connection"], results, ...more })); process.exitCode = CODE[verdict]; };
const pass = Array.from({ length: 12 }, (_, i) => ({ status: "PASS", section: "4.1", name: `check ${i}`, detail: "" }));
const reach = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(3000) }); return "reached"; } catch (e) { return String(e.cause?.message ?? e.message); } };
if (domain === "good.example") say(pass, "incomplete");
else if (domain === "few.example") say(pass.slice(0, 3), "incomplete");
else if (domain === "holes.example") say(pass, "incomplete", { missing: ["published", "connection"] });
else if (domain === "away.example") say([...pass, { status: "FAIL", section: "4.2", name: "x", detail: "ETIMEDOUT", error: "unreachable" }], "unreachable");
else if (domain === "bad.example") say([...pass, { status: "FAIL", section: "4.2", name: "a\u001b[2Jname", detail: "```\n@somebody <img>" }], "fail");
else if (domain === "crash.example") throw new Error("boom");
else if (domain === "slow.example") setInterval(() => {}, 1000);
else if (domain === "env.example") say([{ status: "FAIL", section: "0", name: Object.keys(process.env).sort().join(","), detail: "" }], "fail");
else if (domain === "inside.example") say([{ status: "FAIL", section: "0", name: "all", detail: "" }, ...await Promise.all(["https://127.0.0.1/", "https://[::1]/", "https://localhost/", "http://169.254.169.254/metadata", "https://169.254.169.254/", "https://[::ffff:10.0.0.1]/", "https://10.0.0.1/", "https://example.com:8443/"].map(async (u) => ({ status: "FAIL", section: "10.1", name: u, detail: await reach(u) })))], "fail");
