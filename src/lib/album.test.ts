import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { photos } from "@/components/wedding/album/album-data";
import { getAdminSession } from "@/lib/functions/admin-session";
import { isGuestUnlocked } from "@/lib/functions/guest-gate";

import { albumConfigured, albumPhoto } from "./album.server";

vi.mock("@/lib/functions/admin-session", () => ({ getAdminSession: vi.fn() }));
vi.mock("@/lib/functions/guest-gate", () => ({ isGuestUnlocked: vi.fn() }));

const fetchObject = vi.fn<typeof fetch>();
const bucket = "https://example.r2.cloudflarestorage.com/private";
const print = "prints/" + photos[0].id + ".webp";

beforeEach(() => {
  vi.stubEnv("ALBUM_R2_BUCKET_URL", bucket + "/");
  vi.stubEnv("ALBUM_R2_ACCESS_KEY_ID", "sample-key");
  vi.stubEnv("ALBUM_R2_SECRET_ACCESS_KEY", "sample-secret");
  vi.stubGlobal("fetch", fetchObject);
  vi.mocked(isGuestUnlocked).mockResolvedValue(false);
  vi.mocked(getAdminSession).mockResolvedValue({ status: "signedOut" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("private album", () => {
  it("stays hidden without the server credentials", async () => {
    vi.stubEnv("ALBUM_R2_SECRET_ACCESS_KEY", "");
    expect(albumConfigured()).toBe(false);
    expect((await albumPhoto(print)).status).toBe(404);
    expect(fetchObject).not.toHaveBeenCalled();
  });

  it("rejects a direct link until the visitor passes the wedding gate", async () => {
    expect((await albumPhoto(print)).status).toBe(401);
    vi.mocked(getAdminSession).mockResolvedValue({ status: "forbidden" });
    expect((await albumPhoto(print)).status).toBe(401);
    expect(fetchObject).not.toHaveBeenCalled();
  });

  it("only reads the two sizes of photos in the collage", async () => {
    vi.mocked(isGuestUnlocked).mockResolvedValue(true);
    for (const path of ["", "full/0.webp", "other/" + print, print + "/extra", "prints/../" + print, "full/other"]) {
      expect((await albumPhoto(path)).status).toBe(404);
    }
    expect(fetchObject).not.toHaveBeenCalled();
  });

  it("streams a print to a guest without exposing storage headers or a public link", async () => {
    vi.mocked(isGuestUnlocked).mockResolvedValue(true);
    fetchObject.mockResolvedValueOnce(
      new Response("image", { headers: { "Cache-Control": "public", "X-Private": "hidden" } }),
    );
    expect(albumConfigured()).toBe(true);
    const response = await albumPhoto(print);
    expect(await response.text()).toBe("image");
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("x-private")).toBe(false);
    expect(response.headers.has("location")).toBe(false);
    const request = fetchObject.mock.calls[0][0] as Request;
    expect(request.url).toBe(bucket + "/" + print);
    expect(request.headers.has("authorization")).toBe(true);
    expect(getAdminSession).not.toHaveBeenCalled();
  });

  it("allows an admin without a guest session and keeps storage errors private", async () => {
    vi.mocked(getAdminSession).mockResolvedValue({ status: "ok", user: { id: "admin", name: "", email: "" } });
    fetchObject.mockResolvedValueOnce(new Response("private details", { status: 403 }));
    const response = await albumPhoto("full/" + photos[0].id + ".webp");
    expect(response.status).toBe(502);
    expect(await response.text()).toBe("");
    expect(fetchObject).toHaveBeenCalledOnce();
  });
});
