/** Entry of the single Vercel function (Node launcher: (req, res)). build.mjs fills in __XAC_DEMO_KEY__. */
import { toNodeHandler } from "@twoyoo/connect";
import { createApp } from "./app.mjs";
import { configFromEnv } from "./config.mjs";

export default toNodeHandler(createApp(configFromEnv(process.env), { demoKey: __XAC_DEMO_KEY__ }).handler);
