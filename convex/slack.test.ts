// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const setup = () => convexTest(schema, modules);

const WEBHOOK = "https://hooks.slack.com/services/T000/B000/test";
const fetchMock = vi.fn();

const PARTY: Omit<Doc<"parties">, "_id" | "_creationTime"> = {
  importKey: "rae & cherif|haddad",
  displayName: "Rae & Cherif",
  surname: "Haddad",
  token: "token-haddad",
  headCount: 2,
  plusOneAllowed: false,
  link: "family",
  who: "laura",
  wave: "tier1",
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: false,
  saveTheDateSent: true,
  earlyDecline: false,
  respondedAt: 1_000,
  firstRespondedAt: 1_000,
  guestNote: "Can't wait",
};

async function seed(t: ReturnType<typeof setup>) {
  return t.run(async (ctx) => {
    const partyId = await ctx.db.insert("parties", PARTY);
    await ctx.db.insert("guests", {
      partyId,
      firstName: "Rae",
      lastName: "Haddad",
      isPlusOne: false,
      preWedding: "pending",
      wedding: "yes",
      brunch: "pending",
    });
    return partyId;
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  delete process.env.SLACK_RSVP_WEBHOOK_URL;
  vi.unstubAllGlobals();
});

describe("notifyReply", () => {
  it("posts the reply and the charts to the webhook", async () => {
    process.env.SLACK_RSVP_WEBHOOK_URL = WEBHOOK;
    fetchMock.mockResolvedValueOnce(new Response("ok"));
    const t = setup();
    const partyId = await seed(t);

    await t.action(internal.slack.notifyReply, { partyId, first: true });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(WEBHOOK);
    const body = JSON.parse(String(init.body)) as { text: string; blocks: { type: string }[] };
    expect(body.text).toBe("Rae & Cherif replied · 1 of 1 parties have replied");
    expect(JSON.stringify(body.blocks)).toContain("*Rae Haddad*\\nWedding ✅");
    expect(JSON.stringify(body.blocks)).toContain("> Can't wait");
    expect(body.blocks.filter((block) => block.type === "data_visualization")).toHaveLength(2);
  });

  it("sends nothing when no webhook is set, as in dev and the browser tests", async () => {
    const t = setup();
    const partyId = await seed(t);
    await t.action(internal.slack.notifyReply, { partyId, first: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to the headline alone when Slack refuses the blocks", async () => {
    process.env.SLACK_RSVP_WEBHOOK_URL = WEBHOOK;
    fetchMock
      .mockResolvedValueOnce(new Response("invalid_blocks", { status: 400 }))
      .mockResolvedValueOnce(new Response("ok"));
    const t = setup();
    const partyId = await seed(t);

    await expect(t.action(internal.slack.notifyReply, { partyId, first: true })).resolves.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, retry] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(retry.body))).toEqual({ text: "Rae & Cherif replied · 1 of 1 parties have replied" });
  });

  it("swallows a Slack outage rather than failing the job", async () => {
    process.env.SLACK_RSVP_WEBHOOK_URL = WEBHOOK;
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    const t = setup();
    const partyId = await seed(t);
    await expect(t.action(internal.slack.notifyReply, { partyId, first: true })).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
