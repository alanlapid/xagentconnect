// A passkey in software, for the tests and the demo: what a browser and its authenticator answer. Never for real people.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { approvalChallenge } from "./org.mjs";

export function authenticator(rpId, origin = `https://${rpId}`) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("base64url");
  /** flags: 0x05 is "a person was present and was verified". */
  const approve = (statement, { flags = 0x05, at = origin, challenge = approvalChallenge(statement) } = {}) => {
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: at, crossOrigin: false }));
    const authData = Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags, 0, 0, 0, 1])]);
    const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(clientData).digest()]), privateKey);
    return JSON.stringify({ id, clientDataJSON: clientData.toString("base64url"), authenticatorData: authData.toString("base64url"), signature: signature.toString("base64url") });
  };
  return { passkey: { id, publicKey: publicKey.export({ format: "jwk" }) }, approve };
}
