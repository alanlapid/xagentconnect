/** What changes when the site is built for the public. Used by build.mjs only. */
export const REAL_ORIGIN = "https://xagentconnect.com";

/** A public version of the real site without its publisher's details would be unlawful: these stop the build. */
export function launchProblems(env, origin) {
  if (origin !== REAL_ORIGIN || env.VERCEL_ENV !== "production") return [];
  const problems = ["LEGAL_NIF", "LEGAL_ADDRESS", "LEGAL_MAIL_PROVIDER"].filter((k) => !env[k]?.trim()).map((k) => `${k} is not set`);
  if (env.LEGAL_MAIL_PROVIDER?.includes("@")) problems.push("LEGAL_MAIL_PROVIDER is an email address: it takes the name of the company that carries the email");
  return problems;
}

/**
 * Vercel Web Analytics: a page view, no cookie (the privacy page describes it). Both scripts are served from the site's own
 * address, so the content security policy stays as it is. The second exists only on Vercel, hence only in its production builds.
 */
const INSIGHTS = '<script src="/insights.js" defer></script>\n<script src="/_vercel/insights/script.js" defer></script>\n</body>';
export const withInsights = (html, env) => (env.VERCEL_ENV === "production" ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, INSIGHTS) : html);
