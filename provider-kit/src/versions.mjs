// The versions of the specification that this kit speaks, and what depends on the one a connection was made under (2.1).
// "0.2" is v0.1 plus optional modules, and is a draft: proposal 0013.

/**
 * What a provider announces and accepts. 0.2 only when a module that needs it is on: 0.2 by itself adds nothing, and a
 * connection should not carry the number of a draft that it does not use.
 */
export const versionsFor = ({ playbook, bell, standing, starts } = {}) => playbook || bell || standing || starts ? ["0.1", "0.2"] : ["0.1"];

/** The versions in which each module may work. A later version is added here on purpose, never by being higher. */
const MODULES = { playbook: ["0.2"], bell: ["0.2"], standing: ["0.2"], starts: ["0.2"], messageProofs: ["0.2"] };
/**
 * May this module work on this connection? 0007, 0009, 0002 and 0005 relax a rule of v0.1, so only under a version that says so.
 * The version belongs to the grant: a person who connected before has to connect that site again. 0001, 0003 and 0004
 * relax none and do not ask. 0011 refuses a message for its proof only under 0.2, and announces no version by itself.
 * 0010 relaxes none either. A record without a version is of v0.1.
 */
export const allows = (connection, module) => MODULES[module].includes(connection?.version);
