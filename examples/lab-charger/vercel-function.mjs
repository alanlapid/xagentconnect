// The one function of the deployment. It needs no secret of its own: the signing key is made on the first start and stays in the
// store (signing-key.mjs). Nothing has a default that would let it run half configured.
import * as blob from "@vercel/blob";
import { waitUntil } from "@vercel/functions";
import { createBudget, gated } from "./budget.mjs";
import { createBlobStore, vercelBucket } from "./blob-store.mjs";
import { siteKeys, whenReady } from "./signing-key.mjs";
import { createDeliveries, hourlyErase } from "./delivery.mjs";
import { createLab, modulesOf } from "./site.mjs";

const { VERCEL_ENV, VERCEL_URL, LAB_ORIGIN } = process.env;
if (!["production", "preview"].includes(VERCEL_ENV)) throw new Error("VERCEL_ENV: production or preview");
// The client would try again by itself, and those operations would not be counted.
process.env.VERCEL_BLOB_RETRIES = "0";
// A preview is another site, at its own address. Records and key of previews are kept apart from those of production.
const origin = VERCEL_ENV === "production" ? LAB_ORIGIN : `https://${VERCEL_URL}`, budget = createBudget(vercelBucket(blob, VERCEL_ENV));
const bucket = vercelBucket(budget.metered(blob, ["get", "put", "del", "list"]), VERCEL_ENV), store = createBlobStore(bucket), modules = modulesOf(process.env), onError = (e, where) => console.error(`[lab] ${where}: ${e.message}`);
// While the site is closed for the day it is not even started, and this still goes on.
const erase = modules.data ? hourlyErase({ deliveries: createDeliveries({ store, now: Date.now, onError }), background: waitUntil, onError }) : undefined;
export default gated(budget, whenReady(async () => createLab({ origin, keys: await siteKeys(bucket), background: waitUntil, modules, store, onError }).listener), erase);
