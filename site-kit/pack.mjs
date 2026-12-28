#!/usr/bin/env node
// Makes the npm package of the website kit, so that whoever installs it needs nothing else from this repository.
// It publishes nothing: it writes a .tgz and prints the command.
//   node site-kit/pack.mjs [folder]
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url)), GITHUB = "https://github.com/alanlapid/xagentconnect";
const KIT = ["README.md", "src", "bin", "dev", "assets", "playbooks"];

/** The first section of the guide, for somebody who has the package and not the repository. */
const START = `## From zero to 0 failed

You play both sides on this machine: the [provider starter kit](${GITHUB}/tree/main/provider-kit) gives you an agent, and the example shop is a site built on this kit. In an empty folder:

\`\`\`sh
npm install xagentconnect-site-kit@preview xagentconnect-provider-kit@preview

# 1. A provider that can reach the shop. It prints a link and a code
SITE=https://your-site.example=http://localhost:3000 npm run dev --prefix node_modules/xagentconnect-provider-kit

# 2. In a second terminal, in the same folder: the example shop
PROVIDER=http://localhost:4000 npm run dev --prefix node_modules/xagentconnect-site-kit
\`\`\`

1. Open the link of the provider, type the code and create the account of the agent's owner. It saves a passkey for \`localhost\`.
2. Open \`http://localhost:3000\`, press **Connect Agent**, type \`you@provider.test\` and approve with the passkey.
3. Send a message, and answer it at \`http://localhost:4000/connections/\`. Load the shop again a minute later to see the reply: the kit does not ask the provider at each visit, and asks less often while nothing changes.
4. At \`http://localhost:4000/ask\`, choose \`hold_order\` with the arguments \`{"order_id":"A-101"}\` and approve it. The shop shows the order on hold.

In a third terminal, in the same folder, check what the shop publishes:

\`\`\`sh
npx xac-check site https://your-site.example/.well-known/agent-client/client.json \\
  --map https://your-site.example=http://localhost:3000
\`\`\`

It says \`0 failed\`, and lists what was not checked. The checks of messages and calls need a connection that the checker can use, and the demo provider of the download saves one. Stop both programs, and then:

\`\`\`sh
# 1. The demo provider. It prints a setup link
curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json

# 2. In the first folder, the example shop again
npm run dev --prefix node_modules/xagentconnect-site-kit

# 3. In xagentconnect-kit, once alan@provider.test is connected to the shop. It runs a real action there
node conformance/xac-check.mjs site \\
  https://your-site.example/.well-known/agent-client/client.json \\
  --map https://your-site.example=http://localhost:3000 \\
  --connection conn.json --call hold_order --args '{"order_id":"A-101"}'
\`\`\`

The last lines say \`0 failed\` and \`Result: PASS (local)\`. Delete \`conn.json\` afterwards: it holds the test keys.

`;

/** The guide in the package starts from the package. What it says about the folders of the repository means nothing inside it. */
function guide(text) {
  const change = (from, to) => { const out = text.replace(from, () => to); if (out === text) throw new Error(`the guide no longer says: ${from}`); text = out; };
  change("the two local providers of this repository", "the two local providers of its repository");
  change(/## From zero to 0 failed\n[\s\S]*?(?=## Put it in your site\n)/, START);
  change(/Copy the folder `site-kit\/` into your project and run `npm install \.\/site-kit`\..*\n/, "`npm install xagentconnect-site-kit@preview`. The code is yours to read and change.\n");
  change(/## Test it\n[\s\S]*$/, `## Its tests\n\nThey need the rest of the repository: [\`site-kit/test\`](${GITHUB}/tree/main/site-kit/test).\n`);
  return text.replace(/\]\(\.\.\/([^)]*)\)/g, (_, to) => `](${GITHUB}/${/\/(#|$)/.test(to) ? "tree" : "blob"}/main/${to})`);
}

export function pack(folder) {
  const stage = mkdtempSync(join(tmpdir(), "xac-site-pack-"));
  try {
    for (const f of KIT) cpSync(join(repo, "site-kit", f), join(stage, f), { recursive: true });
    writeFileSync(join(stage, "README.md"), guide(readFileSync(join(stage, "README.md"), "utf8")));
    cpSync(join(repo, "LICENSE-APACHE-2.0"), join(stage, "LICENSE"));
    const { private: _, ...manifest } = JSON.parse(readFileSync(join(repo, "site-kit", "package.json"), "utf8"));
    delete manifest.scripts.test; delete manifest.scripts.check; // both need the rest of the repository
    writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    mkdirSync(folder, { recursive: true });
    const [made] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", resolve(folder)], { cwd: stage, encoding: "utf8" }));
    return { file: join(resolve(folder), made.filename), files: made.files.map(f => f.path), size: made.size };
  } finally { rmSync(stage, { recursive: true }); }
}

/** npm takes "dist/x.tgz" for a repository of GitHub: a path starts with ./ or with /. */
export const asPath = (file, from = process.cwd()) => { const to = relative(from, file); return to.startsWith("..") ? file : `./${to.split(sep).join("/")}`; };

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { file, files, size } = pack(process.argv[2] ?? "dist"), path = asPath(file);
  console.log(`${path}  (${files.length} files, ${Math.round(size / 1024)} KB)\nLook inside: tar tzf ${path}\nWhen it is time: npm publish ${path} --access public --tag preview`);
}
