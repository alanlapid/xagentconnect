// Runs somebody's program, in any language, over vectors: it starts once for each case, reads it as JSON on standard input
// and writes its answer as JSON on standard output. It is never told what is expected.
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { printable } from "./context.mjs";

export const stop = why => { console.error(why); process.exit(2); };

/** cases: [{ id, name, input, expected }]. Only the members of `expected` are compared. Answers the exit code: 0 if all agree, 1 if one does not. */
export function runProgram(command, cases) {
  let failed = 0;
  for (const { id, name, input, expected } of cases) {
    const run = spawnSync(command[0], command.slice(1), { input: JSON.stringify(input), encoding: "utf8", timeout: 30_000, maxBuffer: 1024 * 1024 });
    if (run.error?.code === "ENOENT") stop(`there is no program ${command[0]}`);
    let said, why; try { said = JSON.parse(run.stdout); } catch { why = `it did not answer with JSON${run.stderr ? `: ${run.stderr.trim().split("\n").at(-1)}` : ""}`; }
    if (!why && (said === null || typeof said !== "object")) why = "it did not answer with a JSON object";
    if (!why) why = Object.keys(expected).filter(k => !isDeepStrictEqual(said[k], expected[k])).map(k => `${k} is ${JSON.stringify(said[k])}, expected ${JSON.stringify(expected[k])}`).join("; ");
    if (why) failed++; console.log(`${why ? "FAIL" : "PASS"} ${id} ${printable(name)}${why ? `\n     ${printable(why)}` : ""}`);
  }
  console.log(`\n${cases.length - failed} of ${cases.length} cases agree.`); return failed ? 1 : 0;
}
