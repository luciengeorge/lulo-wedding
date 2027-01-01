import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getHomeContent } from "./home-content";

const { headers, update, preview, record, session } = vi.hoisted(() => ({
  headers: new Headers(),
  update: vi.fn(),
  preview: vi.fn(),
  record: vi.fn(),
  session: { token: "sample-invitation" as string | undefined },
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator() {
      return this;
    },
    handler: (fn: unknown) => fn,
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeaders: () => headers,
  getRequestProtocol: () => "https",
  getRequestHost: () => "example.test",
}));
vi.mock("@convex-dev/better-auth/react-start", () => ({
  convexBetterAuthReactStart: () => ({ fetchAuthQuery: preview, fetchAuthMutation: record }),
}));
vi.mock("@/lib/sealed-session.server", () => ({ useSealedSession: () => ({ data: session, update }) }));

const request = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", request);
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  vi.stubEnv("BETTER_AUTH_SECRET", "sample-secret");
  headers.set("cookie", "lulo_guest=sample");
  session.token = "sample-invitation";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("checks access and loads a guest's schedule in one query, ignoring a preview request", async () => {
  const party = {
    displayName: "Sample party",
    headCount: 1,
    invitedToWedding: true,
    defaultInvitedTo: { preWedding: false, wedding: true, brunch: false },
  };
  request.mockResolvedValueOnce(Response.json({ status: "success", value: { party, guests: [] } }));
  const home = await getHomeContent({ data: { as: "other-party" } });
  expect(home).toMatchObject({ isAdmin: false, guest: party.displayName, preview: null, events: [{ key: "wedding" }] });
  expect(home?.rsvp).toEqual({ token: session.token, test: false });
  expect(preview).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({ path: "rsvp:getByToken" });
});

it("previews only the linked party without replacing the remembered guest or granting private access", async () => {
  const party = {
    displayName: "Test invitation",
    headCount: 1,
    invitedToWedding: true,
    defaultInvitedTo: { preWedding: false, wedding: true, brunch: false },
  };
  preview.mockResolvedValueOnce({ party, guests: [] });
  const home = await getHomeContent({ data: { link: { token: "test-link", test: true } } });
  expect(home).toMatchObject({
    guest: party.displayName,
    showAlbum: false,
    showRegistry: false,
    rsvp: { token: "test-link", test: true },
    events: [{ key: "wedding" }],
  });
  expect(preview).toHaveBeenCalledWith(expect.anything(), { token: "test-link" });
  preview.mockResolvedValueOnce(null);
  expect(await getHomeContent({ data: { link: { token: "unknown", test: true } } })).toBeNull();
  expect(record).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("uses the incoming invitation even when the cookie belongs to another party", async () => {
  const party = {
    displayName: "Linked party",
    headCount: 1,
    invitedToWedding: true,
    defaultInvitedTo: { preWedding: false, wedding: true, brunch: false },
  };
  preview.mockResolvedValueOnce({ party, guests: [] });
  const home = await getHomeContent({ data: { link: { token: "new-link", s: "send-id" } } });
  expect(home).toMatchObject({ guest: party.displayName, rsvp: { token: "new-link", test: false } });
  expect(preview).toHaveBeenCalledExactlyOnceWith(expect.anything(), { token: "new-link" });
  expect(record).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    token: "new-link",
    source: "email",
    sendId: "send-id",
  });
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ token: "new-link", unlocked: true }));
  expect(request).not.toHaveBeenCalled();
});

it("returns no content or access for an unknown device", async () => {
  session.token = undefined;
  expect(await getHomeContent({ data: {} })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("sends a deleted invitation back to name search and preserves the device on a network failure", async () => {
  request.mockRejectedValueOnce(new Error("offline"));
  await expect(getHomeContent({ data: {} })).rejects.toThrow("offline");
  expect(update).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(Response.json({ status: "success", value: null }));
  expect(await getHomeContent({ data: {} })).toBeNull();
  expect(update).toHaveBeenCalledWith({ token: undefined, matches: undefined, at: undefined, unlocked: true });
});

it.each(["", "__Secure-"])("verifies the %sBetter Auth session before using an old guest cookie", async (prefix) => {
  headers.set("cookie", "lulo_guest=sample; " + prefix + "better-auth.session_token=sample");
  vi.stubEnv("ADMIN_EMAILS", "admin@example.test");
  request.mockResolvedValueOnce(Response.json({ user: { id: "sample", email: "admin@example.test" } }));
  const home = await getHomeContent({ data: {} });
  expect(home).toMatchObject({ isAdmin: true, guest: null, rsvp: null });
  expect(home?.events).toHaveLength(3);
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][0]).toBe("https://example.test/api/auth/get-session");
});
