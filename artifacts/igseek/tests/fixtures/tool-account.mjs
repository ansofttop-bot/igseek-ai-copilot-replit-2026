// Ephemeral local authority. Exercise the same signed-in path used by the app.
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
const {privateKey, publicKey} = generateKeyPairSync("rsa", {modulusLength:2048});
const project = process.env.FIREBASE_PROJECT_ID = "tool-chain-test";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const kid = "fixture-" + randomUUID();
export const owner = "tools-" + randomUUID();
export function accountHeaders() {
  const now = Math.floor(Date.now()/1000);
  const bytes = encode({alg:"RS256",kid}) + "." + encode({
    sub:owner,iat:now,exp:now+600,aud:project,iss:"https://securetoken.google.com/"+project,
    firebase:{sign_in_provider:"password"},
  });
  const token = bytes + "." + sign("RSA-SHA256", Buffer.from(bytes), privateKey).toString("base64url");
  return {authorization:"Bearer "+token};
}
export function localAuthority(url) {
  if (String(url).endsWith("/jwk/securetoken@system.gserviceaccount.com"))
    return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid,alg:"RS256",use:"sig"}]});
  if (String(url).startsWith("https://firestore.googleapis.com/")) return Response.json({}, {status:404});
}
