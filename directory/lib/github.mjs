/** The few calls to GitHub's REST API that the directory needs. No dependencies. */
import { memoryOf } from "./queue.mjs";

export function github({ repo, token, base = "https://api.github.com", fetcher = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) throw new Error("GITHUB_REPOSITORY is missing");
  const call = async (method, path, body, raw) => {
    const res = await fetcher(`${base}/repos/${repo}${path}`, { method, redirect: "error", signal: AbortSignal.timeout(20_000), ...(body && { body: JSON.stringify(body) }),
      headers: { authorization: `Bearer ${token}`, accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "xagentconnect-directory" } });
    if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status} to ${method} ${path.split("?")[0]}`), { status: res.status });
    return raw ? res.text() : res.status === 204 ? null : res.json();
  };
  const all = async (path, pages) => {
    const out = [];
    for (let page = 1; page <= pages; page++) {
      const some = await call("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
      out.push(...some);
      if (some.length < 100) break;
    }
    return out;
  };
  return {
    openIssues: () => all("/issues?state=open&sort=created&direction=asc", 10), // GitHub lists pull requests here too
    pull: async (n) => {
      const [pr, files] = [await call("GET", `/pulls/${n}`), await all(`/pulls/${n}/files`, 1)];
      return { sha: pr.head.sha, files };
    },
    /** As data, through the API: a submitter's branch is never checked out. */
    pullFile: async (n, path) => {
      const text = await call("GET", `/contents/${path}?ref=${encodeURIComponent(`refs/pull/${n}/head`)}`, undefined, true);
      if (text.length > 8 * 1024) throw new Error("too large");
      return text;
    },
    memory: async (n) => memoryOf(await all(`/issues/${n}/comments`, 5)),
    comment: (n, body, id) => (id ? call("PATCH", `/issues/comments/${id}`, { body }) : call("POST", `/issues/${n}/comments`, { body })),
    close: (n, reason, pull) => (pull ? call("PATCH", `/pulls/${n}`, { state: "closed" }) : call("PATCH", `/issues/${n}`, { state: "closed", state_reason: reason })),
  };
}
