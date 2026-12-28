import { readFileSync } from "node:fs";

type CloseEvent = {
  action: string;
  repository: { id: number; full_name: string; default_branch: string };
  pull_request: { closed_at: string; head: { ref: string; repo: { id: number } | null } };
};

type Deployment = {
  id: number;
  name: string;
  projectId: number;
  deploymentType: string;
  previewIdentifier: string | null;
  createTime: number;
  lastDeployTime: number | null;
};

async function request(url: string, credential: string, method = "GET") {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`${method} ${new URL(url).hostname} failed (HTTP ${response.status})`);
  return response;
}

const api = "https://api.convex.dev/v1";

async function findPreview(project: number, branch: string, key: string) {
  const list = await request(`${api}/projects/${project}/list_deployments`, key);
  const deployments: Deployment[] = await list.json();
  // Match the exact branch. Convex normalises some characters in the reference.
  const matches = deployments.filter(
    (d) => d.projectId === project && d.deploymentType === "preview" && d.previewIdentifier === branch,
  );
  if (!matches.length) return null;
  const [preview] = matches;
  if (matches.length !== 1 || !Number.isSafeInteger(preview.id) || !/^[a-z0-9-]+$/.test(preview.name)) {
    throw new Error("Ambiguous or invalid preview");
  }
  return preview;
}

async function hasOpenPullRequest(url: string, credential: string) {
  const prs = await request(url, credential);
  const open = await prs.json();
  if (!Array.isArray(open)) throw new Error("Could not verify open pull requests");
  return open.length > 0;
}

export async function cleanupPreview(event: CloseEvent, env: NodeJS.ProcessEnv) {
  const {
    repository,
    pull_request: { head, closed_at },
  } = event;
  if (
    event.action !== "closed" ||
    head.repo?.id !== repository.id ||
    !head.ref ||
    head.ref === repository.default_branch
  ) {
    return "Skipped unrelated event";
  }

  const project = Number(env.CONVEX_PROJECT_ID);
  const key = env.CONVEX_PREVIEW_DEPLOY_KEY;
  if (!Number.isSafeInteger(project) || project <= 0 || !key?.startsWith("preview:") || !env.GH_TOKEN) {
    throw new Error("Missing or invalid preview cleanup configuration");
  }

  const preview = await findPreview(project, head.ref, key);
  if (!preview) return "No matching preview";

  // A delayed run must not remove a newer deployment on a reused branch.
  const closed = Date.parse(closed_at);
  const latest = Math.max(preview.createTime, preview.lastDeployTime ?? 0);
  if (!Number.isFinite(closed) || !Number.isFinite(latest) || latest > closed) return "Skipped newer preview";

  // Includes reopened PRs and PRs targeting a different base branch.
  const owner = repository.full_name.split("/")[0];
  const query = new URLSearchParams({ state: "open", head: `${owner}:${head.ref}`, per_page: "1" });
  const pulls = `https://api.github.com/repos/${repository.full_name}/pulls?${query}`;
  if (await hasOpenPullRequest(pulls, env.GH_TOKEN)) return "Preview still in use";

  // Vercel can reuse the same preview while GitHub answers.
  const current = await findPreview(project, head.ref, key);
  if (
    !current ||
    current.id !== preview.id ||
    current.name !== preview.name ||
    current.createTime !== preview.createTime ||
    current.lastDeployTime !== preview.lastDeployTime
  ) {
    return "Preview changed during cleanup";
  }

  // Reopening a PR during the Convex lookup need not trigger a new deployment.
  if (await hasOpenPullRequest(pulls, env.GH_TOKEN)) return "Preview still in use";
  await request(`${api}/deployments/${preview.name}/delete`, key, "POST");
  return "Deleted the closed branch's Convex preview";
}

if (import.meta.main) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
  console.log(await cleanupPreview(event, process.env));
}
