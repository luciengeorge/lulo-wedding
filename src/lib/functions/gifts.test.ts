import { beforeEach, expect, it, vi } from "vitest";

import { api } from "@/../convex/_generated/api";

import { getGiftAccount, getGiftLabels } from "./gifts";

const { admin, guest, session, status } = vi.hoisted(() => ({
  admin: vi.fn(),
  guest: vi.fn(),
  session: vi.fn(),
  status: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator() {
      return this;
    },
    handler: (fn: unknown) => fn,
  }),
}));
vi.mock("@/lib/auth-server", () => ({ fetchAuthQuery: admin, guestClient: () => ({ query: guest }) }));
vi.mock("@/lib/guest-session.server", () => ({ useGuestSession: session }));
vi.mock("./admin-session", () => ({ getAdminSession: status }));

beforeEach(() => {
  vi.resetAllMocks();
  status.mockResolvedValue({ status: "signedOut" });
});

it("requires a party even after the password gate", async () => {
  session.mockResolvedValue({ data: { unlocked: true } });
  await expect(getGiftLabels()).rejects.toThrow("Invitation unavailable");
  await expect(getGiftAccount({ data: { id: "example" } })).rejects.toThrow("Invitation unavailable");
  expect(guest).not.toHaveBeenCalled();
  expect(admin).not.toHaveBeenCalled();
});

it("uses the current cookie for each request", async () => {
  session.mockResolvedValueOnce({ data: { token: "first" } }).mockResolvedValueOnce({ data: { token: "second" } });
  await getGiftLabels();
  await getGiftAccount({ data: { id: "example" } });
  expect(guest).toHaveBeenNthCalledWith(1, api.admin.giftLabels, { token: "first" });
  expect(guest).toHaveBeenNthCalledWith(2, api.admin.publishedGift, { token: "second", id: "example" });
});

it("uses authenticated Convex queries for the admin preview", async () => {
  status.mockResolvedValue({ status: "ok" });
  await getGiftLabels();
  await getGiftAccount({ data: { id: "example" } });
  expect(admin).toHaveBeenNthCalledWith(1, api.admin.giftLabels, {});
  expect(admin).toHaveBeenNthCalledWith(2, api.admin.publishedGift, { id: "example" });
  expect(session).not.toHaveBeenCalled();
});
