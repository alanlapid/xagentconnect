// The agent door (proposal 0012, a draft for v0.2; experimental.door): a public file that says a person's agent can connect
// here. It grants nothing and starts nothing: the connection is section 6, unchanged.

export const DOOR_PATH = "/.well-known/agent-client/door.json";
/** PAP asks for a domain as prefix: the one place where the name of the project is in an identifier of the door. */
export const DOOR_EXTENSION = "xagentconnect.com/door";

/**
 * Where a door leads is always this path, under the prefix that every site already keeps for its public client files (5).
 * It sends the person on to the page with the button. The door cannot name another: an assistant shows the address to a
 * person, and a path chosen by the site could carry words to it.
 */
export const CONNECT_PATH = "/.well-known/agent-client/connect";

/** Both forms from one input, so they cannot disagree. `extension` goes into the "extensions" of a PAP poppy.json. */
export function doorFor({ origin, clientId, versions }) {
  const shared = { client_id: clientId, profile_versions: [...versions] };
  return { door: { version: "1", domain: new URL(origin).host, ...shared }, extension: { [DOOR_EXTENSION]: [{ version: "1", ...shared }] } };
}
