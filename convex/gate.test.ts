// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "app-server-secret-for-tests";
/** Made up for these tests. The real one is only ever in the deployment's env. */
const RIGHT = "Olive2027";

function setup() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  return t;
}

describe("verifyGuestPassword", () => {
  const verify = (t: ReturnType<typeof setup>, password: string, serverSecret = SECRET, clientKey = "1.2.3.4") =>
    t.mutation(api.rsvp.verifyGuestPassword, { password, clientKey, serverSecret });

  beforeEach(() => {
    process.env.GUEST_PASSWORD = RIGHT;
    process.env.APP_SERVER_SECRET = SECRET;
  });
  afterEach(() => {
    delete process.env.GUEST_PASSWORD;
    delete process.env.APP_SERVER_SECRET;
  });

  it("lets the right password through and refuses a wrong one", async () => {
    const t = setup();
    expect(await verify(t, RIGHT)).toEqual({ ok: true });
    expect(await verify(t, "Olive2028")).toEqual({ ok: false, reason: "wrong" });
    expect(await verify(t, "")).toEqual({ ok: false, reason: "wrong" });
  });

  it("does not mind capitals, or spaces around it, the way a phone types them", async () => {
    const t = setup();
    expect(await verify(t, "olive2027")).toEqual({ ok: true });
    expect(await verify(t, "  OLIVE2027 ")).toEqual({ ok: true });
    expect(await verify(t, "olive 2027")).toEqual({ ok: false, reason: "wrong" });
  });

  it("stops answering one address after twenty tries, right password or not", async () => {
    const t = setup();
    for (let attempt = 0; attempt < 20; attempt++) {
      expect(await verify(t, "a-guess")).toEqual({ ok: false, reason: "wrong" });
    }
    expect(await verify(t, RIGHT)).toMatchObject({ ok: false, reason: "rateLimited" });
    // Another address is not held back by it.
    expect(await verify(t, RIGHT, SECRET, "5.6.7.8")).toEqual({ ok: true });
  });

  it("refuses a caller without the app server's secret, even with the right password", async () => {
    const t = setup();
    await expect(verify(t, RIGHT, "")).rejects.toThrow(/Only the app server/);
    await expect(verify(t, RIGHT, "guessed")).rejects.toThrow(/Only the app server/);
  });

  it("fails loudly when no password is set, and lets nobody in", async () => {
    delete process.env.GUEST_PASSWORD;
    const t = setup();
    await expect(verify(t, "")).rejects.toThrow(/GUEST_PASSWORD is not set/);
    await expect(verify(t, "anything")).rejects.toThrow(/GUEST_PASSWORD is not set/);
  });
});
