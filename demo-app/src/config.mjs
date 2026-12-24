export const CALLBACK_PATH = "/twoyoo/callback";
export const MCP_PATH = "/api/twoyoo";
/** this site's own setup server (src/setup): public, no sign-in */
export const SETUP_PATH = "/api/mcp";
export const TWOYOO = "https://twoyoo.com";

/**
 * Secrets come from the environment only: TWOYOO_CLIENT_ID, TWOYOO_CLIENT_SECRET. SITE_ORIGIN is the
 * address the site is served from; the redirect URI registered at twoyoo is built from it. Without it,
 * Vercel's own production address is used, so that a test deployment does not take itself for
 * xagentconnect.com and refuse its own pages.
 */
export function configFromEnv(env = process.env) {
  return {
    origin: (env.SITE_ORIGIN || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://xagentconnect.com")).replace(/\/+$/, ""),
    clientId: env.TWOYOO_CLIENT_ID || "",
    clientSecret: env.TWOYOO_CLIENT_SECRET || "",
    /** step 3 (agent:act) needs twoyoo's AI features: off until DEMO_ACT=on */
    act: env.DEMO_ACT === "on",
  };
}

export const isConfigured = (c) => /^tyc_[a-z2-7]{16}$/.test(c.clientId) && c.clientSecret.length >= 32;
