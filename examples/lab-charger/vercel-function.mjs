// The one function of the deployment. It needs no secret of its own: the signing key is made on the first start and stays in the
// store (signing-key.mjs). Nothing has a default that would let it run half configured.
import * as blob from "@vercel/blob";
import { waitUntil } from "@vercel/functions";
import { createBlobStore, vercelBucket } from "./blob-store.mjs";
import { siteKeys, whenReady } from "./signing-key.mjs";
import { createLab } from "./site.mjs";

const { VERCEL_ENV, VERCEL_URL, LAB_ORIGIN } = process.env;
if (!["production", "preview"].includes(VERCEL_ENV)) throw new Error("VERCEL_ENV: production or preview");
process.env.VERCEL_BLOB_RETRIES ??= "2";
// A preview is another site, at its own address. Records and key of previews are kept apart from those of production.
const origin = VERCEL_ENV === "production" ? LAB_ORIGIN : `https://${VERCEL_URL}`, bucket = vercelBucket(blob, VERCEL_ENV);
export default whenReady(async () => createLab({ origin, keys: await siteKeys(bucket), background: waitUntil, store: createBlobStore(bucket) }).listener);
