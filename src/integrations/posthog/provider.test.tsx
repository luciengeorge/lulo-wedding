import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { createClient, useSession, identify, reset } = vi.hoisted(() => ({
  createClient: vi.fn(),
  useSession: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
}));

vi.mock("@posthog/react", () => ({ PostHogProvider: ({ children }: React.PropsWithChildren) => children }));
vi.mock("posthog-js", () => ({
  default: { init: vi.fn(), register: vi.fn(), identify, reset, get_property: () => "sample" },
}));
vi.mock("better-auth/react", () => ({
  createAuthClient: createClient.mockReturnValue({ useSession, signOut: async () => ({ error: null }) }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("keeps analytics on guest pages without mounting a session listener", async () => {
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_POSTHOG_KEY", "sample");
  const { default: Provider } = await import("./provider");
  const view = render(<Provider>Invitation</Provider>);
  expect(createClient).not.toHaveBeenCalled();
  expect(useSession).not.toHaveBeenCalled();

  const { PostHogSessionSync } = await import("./session-sync");
  const { signOut } = await import("@/lib/auth-client");
  useSession.mockReturnValue({ data: { user: { id: "sample" } }, isPending: false });
  view.rerender(
    <Provider>
      <PostHogSessionSync />
    </Provider>,
  );
  expect(identify).toHaveBeenCalledWith("sample", expect.any(Object));

  view.rerender(<Provider>Invitation</Provider>);
  await signOut();
  expect(reset).toHaveBeenCalledOnce();
});
