// Runs somebody's program, in any language, over vectors: it starts once for each case, reads it as JSON on standard input
// and writes its answer as JSON on standard output. It is never told what is expected.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { printable } from "./context.mjs";

export const stop = why => { console.error(printable(why)); process.exit(2); };
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);

/** The file of the vectors, with at least one case, and in each one something to compare. Anything else is exit code 2. */
export function readVectors(file) {
  let v; try { v = JSON.parse(readFileSync(file, "utf8")); } catch (e) { stop(`the vectors cannot be read: ${e.message}`); }
  if (!isObject(v) || !Array.isArray(v.cases) || !v.cases.length) stop("these are not vectors: there are no cases");
  if (!v.cases.every(c => isObject(c) && isObject(c.expected) && Object.keys(c.expected).length)) stop("these are not vectors: a case does not say what is expected");
  return v;
}

const CANNOT = { ENOENT: "there is no program", EACCES: "this may not be run as a program:", EPERM: "this may not be run as a program:", ENOTDIR: "there is no program" };
/** cases: [{ id, name, input, expected }]. Only the members of `expected` are compared. Answers the exit code: 0 if all agree, 1 if one does not. */
export function runProgram(command, cases) {
  if (!cases.length) stop("there are no cases to run"); // nothing that was compared is no agreement
  let failed = 0;
  for (const { id, name, input, expected } of cases) {
    // SIGKILL: a program that ignores a polite signal would hold the run for ever.
    const run = spawnSync(command[0], command.slice(1), { input: JSON.stringify(input), encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 }), code = run.error?.code;
    if (CANNOT[code]) stop(`${CANNOT[code]} ${command[0]}`);
    let said, why; const last = run.stderr?.trim() ? `: ${run.stderr.trim().split("\n").at(-1)}` : "";
    if (code === "ETIMEDOUT") why = "it did not end within 30 seconds"; else if (code === "ENOBUFS") why = "it wrote more than 1 MB";
    else if (run.status !== 0) why = `it ended with ${run.signal ? `the signal ${run.signal}` : `exit code ${run.status}`}${last}`;
    if (!why) try { said = JSON.parse(run.stdout); } catch { why = `it did not answer with JSON${last}`; }
    if (!why && !isObject(said)) why = "it did not answer with a JSON object";
    if (!why) why = Object.keys(expected).filter(k => !isDeepStrictEqual(said[k], expected[k])).map(k => `${k} is ${JSON.stringify(said[k])}, expected ${JSON.stringify(expected[k])}`).join("; ");
    if (why) failed++; console.log(`${why ? "FAIL" : "PASS"} ${printable(id)} ${printable(name)}${why ? `\n     ${printable(why)}` : ""}`);
  }
  console.log(`\n${cases.length - failed} of ${cases.length} cases agree.`); return failed ? 1 : 0;
}
