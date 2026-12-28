// The versions of the specification that this kit speaks (2.1). "0.2" is v0.1 plus optional modules, and is a draft: proposal 0013.
// "0.3" is 0.2 and two modules, mandates and delegated approvers: proposals 0016 and 0014.

/**
 * What a site announces and accepts. 0.2 only when a module that needs it is on: 0.2 by itself adds nothing, and a
 * connection should not carry the number of a draft that it does not use. The same for 0.3, which always comes with the others.
 */
export const versionsFor = ({ playbook, bell, mandates, delegates } = {}) => mandates || delegates ? ["0.1", "0.2", "0.3"] : playbook || bell ? ["0.1", "0.2"] : ["0.1"];

const parts = v => v.split(".").map(Number);
/** Number by number, so 0.10 is higher than 0.9. */
export const higher = (a, b) => { const [x, y] = [parts(a), parts(b)]; return x[0] - y[0] || x[1] - y[1]; };

/** The highest version that both speak, or undefined: then no connection starts. offered: whatever the provider published. */
export const highestCommon = (offered, mine) => Array.isArray(offered) ? mine.filter(v => offered.includes(v)).sort(higher).at(-1) : undefined;

/** The versions in which each module may work. A later version is added here on purpose, never by being higher. */
const MODULES = { playbook: ["0.2", "0.3"], bell: ["0.2", "0.3"], mandates: ["0.3"], delegates: ["0.3"] };
/**
 * May this module work on this connection? It relaxes a rule of v0.1, so only under a version that says so. The version
 * belongs to the connection, so one made before has to be made again.
 */
export const allows = (connection, module) => MODULES[module].includes(connection?.version);
