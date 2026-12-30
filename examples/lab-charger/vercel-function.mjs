// The one function of the deployment. What it needs comes from the environment of the project, and nothing has a default that
// would let it run half configured.
import { readFileSync } from "node:fs";
import * as blob from "@vercel/blob";
import { createBlobStore, vercelBucket } from "./blob-store.mjs";
import { createLab } from "./site.mjs";

const { VERCEL_ENV, VERCEL_URL, LAB_ORIGIN } = process.env;
if (!["production", "preview"].includes(VERCEL_ENV)) throw new Error("VERCEL_ENV: production or preview");
process.env.VERCEL_BLOB_RETRIES ??= "2";
// A preview is another site, at its own address and with records of its own. If the environment has no keys for previews, it uses
// those that its build made for it alone (build.mjs). Production never does.
const { LAB_KEYS, CRON_SECRET } = VERCEL_ENV === "preview" && !process.env.LAB_KEYS ? JSON.parse(readFileSync(new URL("./throwaway.json", import.meta.url), "utf8")) : process.env;
if (!LAB_KEYS) throw new Error("LAB_KEYS: the keys file of the site");
const origin = VERCEL_ENV === "production" ? LAB_ORIGIN : `https://${VERCEL_URL}`;
export default createLab({ origin, keys: JSON.parse(LAB_KEYS).keys, cronSecret: CRON_SECRET, store: createBlobStore(vercelBucket(blob, VERCEL_ENV)) }).listener;
