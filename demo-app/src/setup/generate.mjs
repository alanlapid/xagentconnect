/**
 * Code from a validated rules file. The code is constant: the owner's answers only ever appear in
 * connect-rules.json (JSON) and, as names checked against [a-z0-9_], in the action stubs.
 */
import { readFileSync } from "node:fs";

/** What the generated code was tested with (test/setup.test.mjs): exact, so that a later release never arrives unreviewed. */
export const VERSIONS = { "@twoyoo/connect": "0.1.1", zod: "4.6.7", express: "5.3.0" };
export const installCommand = (stack) =>
  `npm install --save-exact ${Object.entries(VERSIONS).filter(([name]) => name !== "express" || stack === "express").map(([name, v]) => `${name}@${v}`).join(" ")}`;

const template = (name) => readFileSync(new URL(`./templates/${name}`, import.meta.url), "utf8");

function stubs(rules) {
  const action = (a) =>
    a.confirm_on_site
      ? `  // Store a pending request and return its reference. Change nothing until the person confirms on your site.
  "${a.name}": async (input, ctx) => {
    throw new Error("write ${a.name}");
    // return { status: "needs_confirmation", reference: "R-1" };
  },`
      : `  // Authorize ctx.sub yourself, then return exactly the output fields in connect-rules.json.
  "${a.name}": async (input, ctx) => {
    throw new Error("write ${a.name}");
  },`;
  const first = rules.messages[0];
  const sample = Object.keys(first.fields).length
    ? `  // await notify(sub, "${first.type}", { /* its typed fields */ });`
    : `  await notify(sub, "${first.type}");`;
  return `// Your code. Link sub to your user here; it is stable for your site. The handle is for display.
export async function onConnected({ sub, handle, notify }) {
${sample}
}

export const handlers = {
${rules.actions.map(action).join("\n")}
};
`;
}

const NEXT_ROUTE = (up) => `import { handle } from "${up}connect-agent.mjs";

export const dynamic = "force-dynamic";
export const GET = handle;
export const POST = handle;
`;

export function generate(rules) {
  const next = rules.stack === "nextjs";
  const files = {
    "connect-rules.json": JSON.stringify(rules, null, 2) + "\n",
    "connect-agent.mjs": template("connect-agent.mjs"),
    "connect-actions.mjs": stubs(rules),
    "public/connect-button.js": template("connect-button.js"),
    ".env.example": "# From https://twoyoo.com/developers. The person fills these; never commit or paste them in a chat.\nTWOYOO_CLIENT_ID=\nTWOYOO_CLIENT_SECRET=\n",
  };
  if (next) {
    files["app/api/connect/[step]/route.js"] = NEXT_ROUTE("../../../../");
    files["app/api/twoyoo/route.js"] = NEXT_ROUTE("../../../");
    files["app/.well-known/twoyoo-client.json/route.js"] = NEXT_ROUTE("../../../");
  } else {
    files["server.mjs"] = template(`server-${rules.stack}.mjs`);
  }
  return {
    files,
    install: installCommand(rules.stack),
    run: next ? 'add <span id="connect-agent"></span> and <script src="/connect-button.js" defer></script> (next/script) to a page, then npm run dev' : "node --env-file=.env server.mjs",
    registration: {
      where: "https://twoyoo.com/developers (a person does this; twoyoo is in beta)",
      website: rules.site.origin.startsWith("https:") ? rules.site.origin : "your site's https address",
      redirect_uri: `${rules.site.origin}/api/connect/callback`,
      client_type: "Confidential",
      mcp_server: rules.actions.length && rules.site.origin.startsWith("https:") ? `${rules.site.origin}/api/twoyoo` : "leave empty",
    },
    content_security_policy: "script-src 'self' https://twoyoo.com; style-src-elem 'self' 'unsafe-inline'; connect-src 'self'",
    done_when: `The page at ${rules.site.origin} shows the Link twoyoo button and, after the person confirms with a passkey, reads "Connected as @name".`,
    notes: [
      ...(rules.actions.length && !rules.site.origin.startsWith("https:") ? ["Actions are requested only from a public https address: on localhost the button asks for messages only."] : []),
      "Before going public, prove the domain: the /.well-known/twoyoo-client.json route serves the proof; then press Check domains on your app.",
      "Message limits are counted in memory: use a shared store if you run more than one instance.",
    ],
  };
}
