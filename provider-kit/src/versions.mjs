// The versions of the specification that this kit speaks, and what depends on the one a connection was made under (2.1).
// "0.2" is v0.1 plus optional modules. It is a draft: its text is the proposals.
export const VERSIONS = ["0.1", "0.2"];

/**
 * Was this connection made under 0.2? The proposals that relax a rule of v0.1 (0002, 0005, 0007 and 0009) work only then.
 * The version belongs to the grant, so a person who connected before has to connect that site again. 0001, 0003 and 0004
 * break no rule of v0.1 and do not ask. A record without a version is of v0.1.
 */
export const isV02 = connection => connection?.version === "0.2";
