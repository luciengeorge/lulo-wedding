import { afterEach, describe, expect, it, vi } from "vitest";

import { cleanupPreview } from "./cleanup-preview";

const env = { CONVEX_PROJECT_ID: "42", CONVEX_PREVIEW_DEPLOY_KEY: "preview:fixture", GH_TOKEN: "fixture" };
const event = {
  action: "closed",
  repository: { id: 1, full_name: "owner/site", default_branch: "main" },
  pull_request: { closed_at: "2026-02-01T12:00:00Z", head: { ref: "feature/a+b", repo: { id: 1 } } },
};
const preview = {
  id: 123,
  projectId: 42,
  deploymentType: "preview",
  previewIdentifier: "feature/a+b",
  name: "test-branch-123",
  createTime: Date.parse("2026-02-01T10:00:00Z"),
  lastDeployTime: null,
};
const other = [
  { ...preview, deploymentType: "prod" },
  { ...preview, deploymentType: "dev" },
  { ...preview, projectId: 43 },
  { ...preview, previewIdentifier: "feature-a+b" },
];

function mockApi(deployments: unknown[], open: unknown[] = []) {
  const mock = vi.fn().mockResolvedValueOnce(Response.json(deployments)).mockResolvedValueOnce(Response.json(open));
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe("Convex preview cleanup", () => {
  it("deletes only the exact preview after checking all open PRs for the branch", async () => {
    const mock = mockApi([...other, preview])
      .mockResolvedValueOnce(Response.json([preview]))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response());
    await cleanupPreview(event, env);
    expect(mock).toHaveBeenCalledTimes(5);
    expect(mock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/repos/owner/site/pulls?state=open&head=owner%3Afeature%2Fa%2Bb&per_page=1",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer fixture" }) }),
    );
    expect(mock.mock.calls[3]).toEqual(mock.mock.calls[1]);
    expect(mock).toHaveBeenNthCalledWith(
      5,
      "https://api.convex.dev/v1/deployments/test-branch-123/delete",
      expect.objectContaining({
        method: "POST",
        body: "{}",
        headers: expect.objectContaining({ Authorization: "Bearer preview:fixture" }),
      }),
    );
  });

  it("ignores forks, deleted forks and the default branch", async () => {
    const mock = mockApi([preview]);
    for (const head of [
      { ref: "feature/a+b", repo: { id: 2 } },
      { ref: "feature/a+b", repo: null },
      { ref: "main", repo: { id: 1 } },
    ]) {
      await cleanupPreview({ ...event, pull_request: { ...event.pull_request, head } }, env);
    }
    expect(mock).not.toHaveBeenCalled();
  });

  it("does nothing when the preview expired or never existed", async () => {
    const mock = mockApi(other);
    await cleanupPreview(event, env);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("keeps a preview if the PR reopened or another PR uses the branch", async () => {
    const mock = mockApi([preview], [{ number: 2 }]);
    await cleanupPreview(event, env);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("keeps the unchanged preview if a PR opens during the second Convex lookup", async () => {
    const mock = mockApi([preview])
      .mockResolvedValueOnce(Response.json([preview]))
      .mockResolvedValueOnce(Response.json([{ number: 2 }]));
    await expect(cleanupPreview(event, env)).resolves.toBe("Preview still in use");
    expect(mock).toHaveBeenCalledTimes(4);
    expect(mock.mock.calls[3]).toEqual(mock.mock.calls[1]);
  });

  it("keeps newer deployments when an old job is retried", async () => {
    const mock = mockApi([{ ...preview, lastDeployTime: Date.parse(event.pull_request.closed_at) + 60_000 }]);
    await cleanupPreview(event, env);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { latest: [{ ...preview, lastDeployTime: Date.parse(event.pull_request.closed_at) + 1 }] },
    { latest: [{ ...preview, id: 456 }] },
    { latest: [] },
  ])("skips a preview changed during the GitHub request", async ({ latest }) => {
    const mock = mockApi([preview]).mockResolvedValueOnce(Response.json(latest));
    await expect(cleanupPreview(event, env)).resolves.toBe("Preview changed during cleanup");
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it("refuses ambiguous matches", async () => {
    const mock = mockApi([preview, preview]);
    await expect(cleanupPreview(event, env)).rejects.toThrow("Ambiguous");
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("stops if it cannot check GitHub", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(Response.json([preview]))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", mock);
    await expect(cleanupPreview(event, env)).rejects.toThrow("403");
    expect(mock).toHaveBeenCalledTimes(2);
  });
});
