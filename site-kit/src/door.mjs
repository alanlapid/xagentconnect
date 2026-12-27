// The agent door (draft, experimental.door; not part of v0.1): a public file that says a person's agent can connect
// here. It grants nothing and starts nothing: the connection is section 6, unchanged.
export const DOOR_PATH = "/.well-known/xagentconnect.json";
export const DOOR_EXTENSION = "xagentconnect.com/door";

/**
 * The page with the button is always this path. The door cannot name another: an assistant shows the address to a
 * person, and a path chosen by the site could carry words to it.
 */
export const CONNECT_PATH = "/agent/connect";

/** Both forms from one input, so they cannot disagree. `extension` goes into the "extensions" of a PAP poppy.json. */
export function doorFor({ origin, clientId }) {
  const shared = { client_id: clientId, profile_versions: ["0.1"] };
  return { door: { version: "1", domain: new URL(origin).host, ...shared }, extension: { [DOOR_EXTENSION]: [{ version: "1", ...shared }] } };
}
