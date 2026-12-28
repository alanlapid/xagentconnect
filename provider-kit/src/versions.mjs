// The versions of the specification that this kit speaks, and what depends on the one a connection was made under (2.1).
// "0.2" is v0.1 plus optional modules, and is a draft: proposal 0013. "0.3" is 0.2 plus mandates (0016) and delegated
// approvers (0014), and is a draft too: 0016, section 4.

/**
 * What a provider announces and accepts. 0.2 only when a module that needs it is on: 0.2 by itself adds nothing, and a
 * connection should not carry the number of a draft that it does not use. 0.3 only with one of its two modules, and then
 * the two before it as well.
 */
export const versionsFor = ({ playbook, bell, standing, starts, mandates, delegates } = {}) => mandates || delegates ? ["0.1", "0.2", "0.3"] : playbook || bell || standing || starts ? ["0.1", "0.2"] : ["0.1"];

/** The versions in which each module may work. A later version is added here on purpose, never by being higher. */
const MODULES = { playbook: ["0.2"], bell: ["0.2"], standing: ["0.2"], starts: ["0.2"], messageProofs: ["0.2"], mandates: ["0.3"], delegates: ["0.3"] };
/**
 * What the record of a new connection says about its version. This kit's 0.3 has every rule of 0.2 (0016, section 4), and the
 * record says so. The bare number "0.3" says nothing of the kind: for whoever speaks 0.2 alone it is a version that they do
 * not know, and the vectors of 0013, section 5 hold there.
 */
export const madeUnder = version => version === "0.3" ? { version, has: ["0.2"] } : { version };
/**
 * May this module work on this connection? 0007, 0009, 0002 and 0005 relax a rule of v0.1, so only under a version that says so.
 * The version belongs to the grant: a person who connected before has to connect that site again. 0001, 0003 and 0004
 * relax none and do not ask. 0011 refuses a message for its proof only from 0.2 on, and announces no version by itself.
 * 0010 relaxes none either. 0016 and 0014 work under 0.3 and no other. A record without a version is of v0.1.
 */
export const allows = (connection, module) => [connection?.version, ...(connection?.has ?? [])].some(v => MODULES[module].includes(v));
