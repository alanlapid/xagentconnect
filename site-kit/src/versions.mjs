// The versions of the specification that this kit speaks (2.1). "0.2" is v0.1 plus optional modules, and is a draft.
export const VERSIONS = ["0.1", "0.2"];

const parts = v => v.split(".").map(Number);
/** Number by number, so 0.10 is higher than 0.9. */
export const higher = (a, b) => { const [x, y] = [parts(a), parts(b)]; return x[0] - y[0] || x[1] - y[1]; };

/** The highest version that both speak, or undefined: then no connection starts. offered: whatever the provider published. */
export const highestCommon = (offered, mine = VERSIONS) => Array.isArray(offered) ? mine.filter(v => offered.includes(v)).sort(higher).at(-1) : undefined;

/**
 * Was this connection made under 0.2? The proposals that relax a rule of v0.1 (0007 and 0009 here) work only then. The
 * version belongs to the connection, so one made before has to be made again.
 */
export const isV02 = connection => connection?.version === "0.2";
