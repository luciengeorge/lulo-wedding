import { afterEach, expect, it, vi } from "vitest";

import { loadScene } from "./geometry";

afterEach(() => vi.unstubAllGlobals());

const scene = { part: "mountain", key: "sample" };

it("retries one dropped scene download, then stops", async () => {
  const request = vi.fn().mockRejectedValue(new TypeError("Disconnected"));
  vi.stubGlobal("fetch", request);
  const { signal } = new AbortController();
  await expect(loadScene(scene, signal)).rejects.toThrow("Disconnected");
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenNthCalledWith(2, "/scenes/mountain.bin", { signal });
});

it("retries a server outage but not a missing scene", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", request);
  const { signal } = new AbortController();
  await expect(loadScene(scene, signal)).rejects.toThrow("Missing scene");
  await expect(loadScene(scene, signal)).rejects.toThrow("Missing scene");
  expect(request).toHaveBeenCalledTimes(3);
});

it("does not restart a download after the guest leaves", async () => {
  const controller = new AbortController();
  const request = vi.fn().mockRejectedValue(new TypeError("Disconnected"));
  vi.stubGlobal("fetch", request);
  const pending = loadScene(scene, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(request).toHaveBeenCalledOnce();
});
