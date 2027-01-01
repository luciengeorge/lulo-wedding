// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "./_generated/dataModel";

import { SEND_SPACING_MS } from "../src/lib/email-campaign";
import { api, internal } from "./_generated/api";
import {
  invitationMessage,
  invitedEventLines,
  inviteName,
  numberSkipReason,
  planSlots,
  replyByDate,
  skipReasonFor,
  whatsAppCap,
  whatsAppInviteParams,
} from "./campaigns";
import { ART_VERSION } from "./cards/store";
import schema from "./schema";

const ADMIN_EMAIL = "laura@example.com";
vi.mock("./lib/adminAuth", () => ({
  requireAdmin: vi.fn(async () => ({ email: "laura@example.com", emailVerified: true })),
  isAdmin: vi.fn(async () => false),
}));

const modules = import.meta.glob("./**/*.ts");
const setup = () => convexTest(schema, modules);
type T = ReturnType<typeof setup>;

type PartyFields = Omit<Doc<"parties">, "_id" | "_creationTime">;
const PARTY: PartyFields = {
  importKey: "rae|haddad",
  displayName: "Rae & Cherif",
  surname: "Haddad",
  token: "token-haddad",
  headCount: 2,
  plusOneAllowed: false,
  link: "family",
  who: "laura",
  wave: "tier2",
  under50: true,
  whereFrom: "Work",
  note: "Seat far from the bar",
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: false,
  saveTheDateSent: true,
  earlyDecline: false,
  contactEmail: "rae@example.com",
};

let count = 0;
async function insertParty(t: T, overrides: Partial<PartyFields> = {}): Promise<Id<"parties">> {
  count++;
  return await t.run((ctx) =>
    ctx.db.insert("parties", { ...PARTY, importKey: `k${count}`, token: `token-${count}`, ...overrides }),
  );
}

async function insertSend(t: T, partyId: Id<"parties">, overrides: Partial<Doc<"sends">> = {}) {
  return await t.run((ctx) =>
    ctx.db.insert("sends", {
      partyId,
      channel: "email",
      kind: "invite",
      to: "rae@example.com",
      status: "sent",
      sentAt: Date.now(),
      openCount: 0,
      clickCount: 0,
      ...overrides,
    }),
  );
}

const jobs = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
const sendsTable = (t: T) => t.run((ctx) => ctx.db.query("sends").collect());

beforeEach(() => {
  process.env.SITE_URL = "https://lauralucien.com";
  delete process.env.RSVP_DEADLINE;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("invitationMessage", () => {
  const party = { ...PARTY, _id: "p1" as Id<"parties">, _creationTime: 1 };

  it("lists the party's own events and any a named guest was invited to further", () => {
    const message = invitationMessage("invite", party, [
      { invitedTo: { preWedding: false, wedding: true, brunch: true } },
    ]);
    expect(message.props.events).toEqual([
      { label: "Wedding", date: "Saturday 17 July 2027" },
      { label: "Brunch", date: "Sunday 18 July 2027" },
    ]);
  });

  it("includes the wedding date only when someone in the party is invited to the wedding", () => {
    const brunch = { ...party, invitedToWedding: false, invitedToBrunch: true };
    const message = invitationMessage("invite", brunch, []);
    expect(message.subject).toBe("You are invited: Laura & Lucien");
    expect(message.props.events).toEqual([{ label: "Brunch", date: "Sunday 18 July 2027" }]);

    const guest = { invitedTo: { preWedding: false, wedding: true, brunch: true } };
    expect(invitationMessage("invite", brunch, [guest]).subject).toBe("You are invited: Laura & Lucien, 17 July 2027");
  });

  it("puts the send id on the link, or marks a test copy", () => {
    const sent = invitationMessage("invite", party, [], { sendId: "s1" as Id<"sends"> });
    expect(sent.props.rsvpUrl).toBe("https://lauralucien.com/rsvp/token-haddad?s=s1&home=1");
    const test = invitationMessage("reminder", party, [], { test: true });
    expect(test.props.rsvpUrl).toBe("https://lauralucien.com/rsvp/token-haddad?test=1");
    expect(test.subject).toBe("A gentle reminder from Laura & Lucien");
  });

  it("says when to reply only once a deadline is set", () => {
    expect(invitationMessage("invite", party, []).props.replyBy).toBeUndefined();
    process.env.RSVP_DEADLINE = "2027-06-01";
    expect(invitationMessage("invite", party, []).props.replyBy).toBe("Tuesday 1 June 2027");
  });

  it("carries nothing the couple keep private about the party", () => {
    process.env.RSVP_DEADLINE = "2027-06-01";
    const everything: Doc<"parties"> = { ...party, who: "nayla" };
    const message = invitationMessage("invite", everything, []);
    expect(Object.keys(message.props).sort()).toEqual(["displayName", "events", "replyBy", "rsvpUrl"]);
    const text = JSON.stringify(message);
    for (const secret of ["tier2", "Work", "Seat far from the bar", "nayla", "under50", "family"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("drops a deadline that is not a date rather than printing it", () => {
    expect(replyByDate("soon")).toBeUndefined();
    expect(replyByDate("2027-05-20T12:00:00Z")).toBe("Thursday 20 May 2027");
  });
});

describe("skipReasonFor", () => {
  const party = { ...PARTY, _id: "p1" as Id<"parties">, _creationTime: 1 };
  const sent = (overrides: Partial<Doc<"sends">> = {}): Doc<"sends"> => ({
    _id: "s1" as Id<"sends">,
    _creationTime: 1,
    partyId: party._id,
    channel: "email",
    kind: "invite",
    status: "delivered",
    sentAt: 1,
    openCount: 0,
    clickCount: 0,
    ...overrides,
  });

  it("only reminds a party that was invited and has not replied", () => {
    expect(skipReasonFor("reminder", party, [], [])).toBe("notInvited");
    expect(skipReasonFor("reminder", party, [], [sent({ channel: "whatsapp", to: undefined })])).toBeNull();
    expect(skipReasonFor("reminder", party, [], [sent({ status: "failed" })])).toBe("notInvited");
    expect(skipReasonFor("reminder", { ...party, respondedAt: 5 }, [], [sent()])).toBe("replied");
    expect(skipReasonFor("reminder", { ...party, earlyDecline: true }, [], [sent()])).toBe("declinedEarly");
  });

  describe("a reminder, on either channel", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const now = 100 * DAY;
    const invited = sent({ sentAt: now - 20 * DAY });
    const reminded = (daysAgo: number, overrides: Partial<Doc<"sends">> = {}) =>
      sent({ kind: "reminder", sentAt: now - daysAgo * DAY, ...overrides });
    const ask = (sends: Doc<"sends">[], options: { channel?: "whatsapp"; includeAlreadySent?: boolean } = {}) =>
      skipReasonFor("reminder", party, [], sends, { now, ...options });

    it("needs an invitation that reached them first; one marked by hand counts", () => {
      expect(ask([], { channel: "whatsapp" })).toBe("notInvited");
      expect(ask([sent({ status: "bounced" })], { channel: "whatsapp" })).toBe("notInvited");
      expect(ask([sent({ channel: "whatsapp", to: undefined })], { channel: "whatsapp" })).toBeNull();
      expect(ask([invited], { channel: "whatsapp" })).toBeNull();
    });

    it("waits 7 days after any reminder that reached them, whichever channel it went on", () => {
      expect(ask([invited, reminded(3)], { channel: "whatsapp" })).toBe("remindedRecently");
      expect(ask([invited, reminded(3, { channel: "whatsapp" })])).toBe("remindedRecently");
      expect(ask([invited, reminded(7, { sentAt: now - 7 * DAY + 1 })], { channel: "whatsapp" })).toBe(
        "remindedRecently",
      );
      expect(ask([invited, reminded(7)], { channel: "whatsapp" })).toBeNull();
      expect(ask([invited, reminded(8)], { channel: "whatsapp" })).toBeNull();
      expect(ask([invited, reminded(8, { channel: "whatsapp" })])).toBeNull();
    });

    it("counts a reminder still queued, but not one that bounced, failed or was stopped", () => {
      expect(ask([invited, reminded(0, { status: "queued" })], { channel: "whatsapp" })).toBe("remindedRecently");
      for (const status of ["bounced", "failed", "cancelled"] as const) {
        expect(ask([invited, reminded(1, { status })], { channel: "whatsapp" })).toBeNull();
      }
    });

    it("lets the couple remind again within the 7 days", () => {
      expect(ask([invited, reminded(1)], { includeAlreadySent: true })).toBeNull();
      expect(ask([invited, reminded(1)], { channel: "whatsapp", includeAlreadySent: true })).toBeNull();
    });
  });

  it("does not email an invitation twice unless asked to", () => {
    expect(skipReasonFor("invite", party, [], [sent()])).toBe("alreadySent");
    expect(skipReasonFor("invite", party, [], [sent()], { includeAlreadySent: true })).toBeNull();
    // Stopped or failed: it never reached them.
    expect(skipReasonFor("invite", party, [], [sent({ status: "cancelled" }), sent({ status: "failed" })])).toBeNull();
    expect(skipReasonFor("invite", party, [], [sent({ channel: "whatsapp" })])).toBe("alreadySent");
  });

  it("needs an address and at least one event, counting named guests' invites", () => {
    expect(skipReasonFor("invite", { ...party, contactEmail: " " }, [], [])).toBe("noEmail");
    const noEvents = { ...party, invitedToWedding: false };
    expect(skipReasonFor("invite", noEvents, [], [])).toBe("noEvents");
    expect(
      skipReasonFor("invite", noEvents, [{ invitedTo: { preWedding: false, wedding: false, brunch: true } }], []),
    ).toBeNull();
  });

  it("never mails an address that bounced, for an invitation or a reminder, whoever it bounced for", () => {
    const suppression = { bounced: new Set(["rae@example.com"]), complained: new Set<string>() };
    const shouting = { ...party, contactEmail: "  Rae@Example.com " };
    const whatsapp = sent({ channel: "whatsapp", to: undefined, status: "sent" });
    expect(skipReasonFor("invite", shouting, [], [], { suppression })).toBe("bounced");
    expect(skipReasonFor("reminder", shouting, [], [whatsapp], { suppression })).toBe("bounced");
    // The party's own bounce to this address counts without the shared list.
    expect(skipReasonFor("invite", party, [], [sent({ status: "bounced", to: "RAE@example.com" })])).toBe("bounced");
    // A bounce to an address they have since replaced does not.
    expect(skipReasonFor("invite", party, [], [sent({ status: "bounced", to: "old@example.com" })])).toBeNull();
  });

  it("never mails a party, or an address, that reported us as spam", () => {
    const suppression = { bounced: new Set<string>(), complained: new Set(["rae@example.com"]) };
    expect(skipReasonFor("invite", party, [], [], { suppression })).toBe("complained");
    const reportedAtOldAddress = sent({ status: "complained", to: "old@example.com" });
    expect(skipReasonFor("reminder", party, [], [reportedAtOldAddress])).toBe("complained");
  });

  it("only reminds a party whose invitation reached them", () => {
    for (const status of ["bounced", "complained", "failed", "cancelled"] as const) {
      const missed = sent({ status, to: "old@example.com" });
      const reason = skipReasonFor("reminder", party, [], [missed]);
      expect(reason).toBe(status === "complained" ? "complained" : "notInvited");
    }
    const queued = sent({ status: "queued", channel: "whatsapp", sentAt: Date.now() + 86_400_000 });
    expect(skipReasonFor("reminder", party, [], [queued])).toBe("notInvited");
    expect(skipReasonFor("reminder", party, [], [queued], { channel: "whatsapp", includeAlreadySent: true })).toBe(
      "notInvited",
    );
    expect(skipReasonFor("reminder", party, [], [queued, sent()])).toBeNull();
  });
});

describe("prepareSend", () => {
  it("splits a selection into who gets email and grouped skips", async () => {
    const t = setup();
    const ok = await insertParty(t, { displayName: "Amal" });
    const noEmail = await insertParty(t, { displayName: "Bassam", contactEmail: undefined });
    const replied = await insertParty(t, { displayName: "Carla", respondedAt: 1 });
    const emailed = await insertParty(t, { displayName: "Dana" });
    await insertSend(t, emailed);

    const result = await t.query(api.admin.prepareSend, {
      kind: "invite",
      partyIds: [ok, noEmail, replied, emailed, ok],
    });
    expect(result.whatsApp).toEqual([]);
    expect(result.email.map((party) => [party.displayName, party.email])).toEqual([["Amal", "rae@example.com"]]);
    expect(result.skipped.map((party) => [party.displayName, party.reason, party.whatsAppReason])).toEqual([
      ["Bassam", "noEmail", "noPhone"],
      ["Carla", "replied", undefined],
      ["Dana", "alreadySent", undefined],
    ]);

    const again = await t.query(api.admin.prepareSend, {
      kind: "invite",
      partyIds: [emailed],
      includeAlreadySent: true,
    });
    expect(again.email).toHaveLength(1);
  });

  it("leaves out addresses that bounced or reported us, even for another party", async () => {
    const t = setup();
    const shared = await insertParty(t, { displayName: "Amal", contactEmail: "family@example.com" });
    const sibling = await insertParty(t, { displayName: "Bassam", contactEmail: "FAMILY@example.com" });
    const reporter = await insertParty(t, { displayName: "Carla", contactEmail: "carla@example.com" });
    await insertSend(t, sibling, { kind: "receipt", to: "family@example.com", status: "bounced" });
    await insertSend(t, reporter, { to: "carla@example.com", status: "complained" });

    for (const kind of ["invite", "reminder"] as const) {
      const result = await t.query(api.admin.prepareSend, { kind, partyIds: [shared, sibling, reporter] });
      expect(result.email).toEqual([]);
      // A reminder goes only to the invited, which none of these were.
      const expected =
        kind === "invite" ? ["bounced", "bounced", "complained"] : ["notInvited", "notInvited", "notInvited"];
      expect(result.skipped.map((party) => [party.displayName, party.reason])).toEqual(
        ["Amal", "Bassam", "Carla"].map((name, index) => [name, expected[index]]),
      );
    }
  });

  it("picks WhatsApp when a number can be messaged, email when none can", async () => {
    const t = setup();
    const phone = await insertParty(t, { displayName: "Amal", contactPhone: "+14165550101" });
    const us = await insertParty(t, { displayName: "Bassam", contactPhone: "+12025550123" });
    const both = await insertParty(t, { displayName: "Carla", contactPhone: "+12025550124, +14165550103" });

    const result = await t.query(api.admin.prepareSend, { kind: "invite", partyIds: [phone, us, both] });
    expect(result.whatsApp.map((party) => [party.displayName, party.numbers])).toEqual([
      ["Amal", ["+14165550101"]],
      ["Carla", ["+14165550103"]],
    ]);
    expect(result.email.map((party) => party.displayName)).toEqual(["Bassam"]);
    expect(result.leftOut.map((row) => [row.displayName, row.reason, row.number])).toEqual([
      ["Carla", "usNumber", "+12025550124"],
    ]);

    const emailOnly = await t.query(api.admin.prepareSend, { kind: "invite", partyIds: [phone], emailOnly: true });
    expect(emailOnly.whatsApp).toEqual([]);
    expect(emailOnly.email.map((party) => party.displayName)).toEqual(["Amal"]);
  });

  it("never sends by email an invitation a number already had, nor on WhatsApp one already emailed", async () => {
    const t = setup();
    // The number that had it is no longer on the party, so only email is left to try.
    const onWhatsApp = await insertParty(t, { displayName: "Amal", contactPhone: undefined });
    const emailed = await insertParty(t, { displayName: "Bassam", contactPhone: "+14165550102" });
    await insertSend(t, onWhatsApp, { channel: "whatsapp", to: "+14165550101", status: "read" });
    await insertSend(t, emailed, { status: "delivered" });

    const result = await t.query(api.admin.prepareSend, { kind: "invite", partyIds: [onWhatsApp, emailed] });
    expect(result.whatsApp).toEqual([]);
    expect(result.email).toEqual([]);
    expect(result.skipped.map((party) => [party.displayName, party.reason])).toEqual([
      ["Amal", "alreadySent"],
      ["Bassam", "alreadySent"],
    ]);
  });
});

describe("startCampaign", () => {
  it("writes a queued row per recipient and paces their sends", async () => {
    const t = setup();
    const a = await insertParty(t);
    const b = await insertParty(t);
    const skipped = await insertParty(t, { contactEmail: undefined });

    const { campaignId, total } = await t.mutation(api.admin.startCampaign, {
      kind: "invite",
      partyIds: [a, b, skipped],
      clientRequestId: "req-1",
    });
    expect(total).toBe(2);

    const rows = await sendsTable(t);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ campaignId, channel: "email", kind: "invite", status: "queued" });
      expect(row.scheduledId).toBeDefined();
    }

    const scheduled = (await jobs(t)).sort((x, y) => x.scheduledTime - y.scheduledTime);
    expect(scheduled.map((job) => job.name)).toEqual(["campaigns:dispatch", "campaigns:dispatch"]);
    expect(scheduled[1].scheduledTime - scheduled[0].scheduledTime).toBeGreaterThanOrEqual(SEND_SPACING_MS - 5);
  });

  it("starts one run for one request id, however many times it arrives", async () => {
    const t = setup();
    const a = await insertParty(t);
    const args = { kind: "invite" as const, partyIds: [a], clientRequestId: "double-click" };

    const first = await t.mutation(api.admin.startCampaign, args);
    const second = await t.mutation(api.admin.startCampaign, args);
    expect(second).toEqual({ ...first, duplicate: true });
    expect(await sendsTable(t)).toHaveLength(1);
    expect(await jobs(t)).toHaveLength(1);
  });

  it("takes a whole guest list of 400 in one go, spaced out", async () => {
    const t = setup();
    const ids: Id<"parties">[] = [];
    for (let index = 0; index < 400; index++) ids.push(await insertParty(t));

    const { total } = await t.mutation(api.admin.startCampaign, {
      kind: "invite",
      partyIds: ids,
      clientRequestId: "everyone",
    });
    expect(total).toBe(400);

    const times = (await jobs(t)).map((job) => job.scheduledTime).sort((x, y) => x - y);
    expect(times).toHaveLength(400);
    // About four minutes end to end: under two requests a second the whole way.
    expect(times[399] - times[0]).toBeGreaterThanOrEqual(399 * SEND_SPACING_MS - 50);
  });

  it("refuses a selection nobody in which can be sent it", async () => {
    const t = setup();
    const a = await insertParty(t, { contactEmail: undefined });
    await expect(
      t.mutation(api.admin.startCampaign, { kind: "invite", partyIds: [a], clientRequestId: "none" }),
    ).rejects.toThrow(/Nobody in this selection/);
  });
});

describe("dispatch", () => {
  it("hands the party's current email to the sender and stops waiting", async () => {
    const t = setup();
    const a = await insertParty(t);
    await insertSend(t, a, { channel: "whatsapp", to: undefined });
    await t.mutation(api.admin.startCampaign, { kind: "reminder", partyIds: [a], clientRequestId: "r" });
    const [row] = (await sendsTable(t)).filter((send) => send.kind === "reminder");

    // The party fixed its address after the run started.
    await t.run((ctx) => ctx.db.patch(a, { contactEmail: "new@example.com" }));
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

    const after = await t.run((ctx) => ctx.db.get(row._id));
    expect(after).toMatchObject({ to: "new@example.com", status: "queued" });
    expect(after?.scheduledId).toBeUndefined();

    const email = (await jobs(t)).find((job) => job.name === "email/send:sendEmail");
    expect(email).toBeDefined();
    const [args] = email!.args as [
      { to: string; template: string; subject: string; sendId: string; props: { rsvpUrl: string } },
    ];
    expect(args).toMatchObject({ to: "new@example.com", template: "reminder", sendId: row._id });
    expect(new URL(args.props.rsvpUrl).search).toBe(`?s=${row._id}`);

    // Running it twice sends once.
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });
    expect((await jobs(t)).filter((job) => job.name === "email/send:sendEmail")).toHaveLength(1);
  });

  const emailJobs = async (t: T) => (await jobs(t)).filter((job) => job.name === "email/send:sendEmail");

  async function startOne(t: T, kind: "invite" | "reminder", partyIds: Id<"parties">[], extra = {}) {
    await t.mutation(api.admin.startCampaign, { kind, partyIds, clientRequestId: `${kind}-${count}`, ...extra });
    return (await sendsTable(t)).filter((send) => send.campaignId !== undefined && send.status === "queued");
  }

  it("skips a party that replied while the run was waiting, and says why", async () => {
    const t = setup();
    const replier = await insertParty(t, { contactEmail: "replier@example.com" });
    const waiting = await insertParty(t, { contactEmail: "waiting@example.com" });
    const rows = await startOne(t, "invite", [replier, waiting]);

    await t.run((ctx) => ctx.db.patch(replier, { respondedAt: Date.now() }));
    for (const row of rows) await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

    const after = await sendsTable(t);
    expect(after.find((row) => row.partyId === replier)).toMatchObject({
      status: "cancelled",
      cancelKind: "skipped",
      skipReason: "replied",
      error: "Skipped at send time: they replied.",
    });
    expect(after.find((row) => row.partyId === replier)?.scheduledId).toBeUndefined();
    const sent = await emailJobs(t);
    expect(sent).toHaveLength(1);
    expect((sent[0].args as [{ to: string }])[0].to).toBe("waiting@example.com");

    // Counted as skipped, with who and why, not as stopped or still to go.
    const [summary] = await t.query(api.admin.campaigns, {});
    expect(summary).toMatchObject({
      status: "sending",
      stopped: 0,
      // The other one has been handed over; the action that sends it has not run here.
      remaining: 1,
      skipped: [{ displayName: "Rae & Cherif", surname: "Haddad", reason: "replied" }],
    });
    // A skipped party does not count as invited.
    const pipeline = await t.query(api.admin.pipeline, {});
    expect(pipeline.find((row) => row.partyId === replier)).not.toHaveProperty("firstInvitedAt");
  });

  it("skips an address that bounced for someone else mid-run, invite or reminder", async () => {
    for (const kind of ["invite", "reminder"] as const) {
      const t = setup();
      const a = await insertParty(t, { contactEmail: "shared@example.com" });
      const other = await insertParty(t, { contactEmail: "other@example.com" });
      if (kind === "reminder") await insertSend(t, a, { channel: "whatsapp", to: undefined });
      const [row] = await startOne(t, kind, [a]);

      await insertSend(t, other, { kind: "receipt", to: "Shared@example.com", status: "bounced" });
      await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

      expect(await t.run((ctx) => ctx.db.get(row._id))).toMatchObject({
        status: "cancelled",
        error: "Skipped at send time: their address bounced before.",
      });
      expect(await emailJobs(t)).toHaveLength(0);
    }
  });

  it("sends again to a party already emailed when the run was started to", async () => {
    const t = setup();
    const a = await insertParty(t);
    await insertSend(t, a, { status: "delivered" });
    const rows = await startOne(t, "invite", [a], { includeAlreadySent: true });
    await t.mutation(internal.campaigns.dispatch, { sendId: rows[0]._id });
    expect(await emailJobs(t)).toHaveLength(1);
  });

  it("does not count its own row as the invitation already sent", async () => {
    const t = setup();
    const a = await insertParty(t);
    const [row] = await startOne(t, "invite", [a]);
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });
    expect(await emailJobs(t)).toHaveLength(1);
  });
});

describe("cancelCampaign", () => {
  it("cancels what has not gone, leaves what has, and the counts say so", async () => {
    const t = setup();
    const ids = [await insertParty(t), await insertParty(t), await insertParty(t)];
    const { campaignId } = await t.mutation(api.admin.startCampaign, {
      kind: "invite",
      partyIds: ids,
      clientRequestId: "stop-me",
    });
    const rows = await sendsTable(t);
    await t.mutation(internal.campaigns.dispatch, { sendId: rows[0]._id });

    expect(await t.mutation(api.admin.cancelCampaign, { campaignId })).toEqual({ stopped: 2, inFlight: 0 });

    const after = await sendsTable(t);
    expect(after.map((row) => row.status).sort()).toEqual(["cancelled", "cancelled", "queued"]);
    expect(after.filter((row) => row.status === "cancelled").every((row) => row.error)).toBe(true);

    const states = (await jobs(t))
      .filter((job) => job.name === "campaigns:dispatch")
      .map((job) => job.state.kind)
      .sort();
    expect(states).toEqual(["canceled", "canceled", "pending"]);

    const [summary] = await t.query(api.admin.campaigns, {});
    expect(summary).toMatchObject({ status: "cancelled", total: 3, stopped: 2, skipped: [], remaining: 1, sent: 0 });
    expect(after.filter((row) => row.status === "cancelled").every((row) => row.cancelKind === "stopped")).toBe(true);

    // The stopped parties are not counted as invited anywhere.
    const pipeline = await t.query(api.admin.pipeline, {});
    expect(pipeline.filter((row) => row.firstInvitedAt !== undefined)).toHaveLength(1);
  });

  it("a stopped run's late job does not send", async () => {
    const t = setup();
    const a = await insertParty(t);
    const { campaignId } = await t.mutation(api.admin.startCampaign, {
      kind: "invite",
      partyIds: [a],
      clientRequestId: "late",
    });
    await t.run((ctx) => ctx.db.patch(campaignId, { status: "cancelled" }));
    const [row] = await sendsTable(t);
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

    expect((await t.run((ctx) => ctx.db.get(row._id)))?.status).toBe("cancelled");
    expect((await jobs(t)).some((job) => job.name === "email/send:sendEmail")).toBe(false);
  });
});

describe("campaigns", () => {
  it("reads progress off the rows and calls a run with nothing left done", async () => {
    const t = setup();
    const ids = [await insertParty(t), await insertParty(t)];
    const { campaignId } = await t.mutation(api.admin.startCampaign, {
      kind: "invite",
      partyIds: ids,
      clientRequestId: "progress",
    });
    expect((await t.query(api.admin.campaigns, {}))[0]).toMatchObject({ status: "sending", remaining: 2 });

    const rows = await sendsTable(t);
    await t.run(async (ctx) => {
      await ctx.db.patch(rows[0]._id, { status: "delivered", scheduledId: undefined });
      await ctx.db.patch(rows[1]._id, { status: "failed", scheduledId: undefined });
    });
    expect((await t.query(api.admin.campaigns, {}))[0]).toMatchObject({
      campaignId,
      status: "done",
      sent: 1,
      failed: 1,
      remaining: 0,
      createdBy: ADMIN_EMAIL,
    });
  });

  it("drops a run once every party it reached is deleted, and keeps it while any remain", async () => {
    const t = setup();
    const [a, b] = [await insertParty(t), await insertParty(t)];
    await t.mutation(api.admin.startCampaign, { kind: "invite", partyIds: [a, b], clientRequestId: "cleanup" });
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("sends").collect()) {
        await ctx.db.patch(row._id, { status: "delivered", scheduledId: undefined });
      }
    });

    await t.mutation(api.admin.deleteParty, { partyId: a });
    expect(await t.query(api.admin.campaigns, {})).toMatchObject([{ total: 2, sent: 1 }]);

    await t.mutation(api.admin.deleteParty, { partyId: b });
    expect(await t.query(api.admin.campaigns, {})).toEqual([]);
  });
});

describe("campaigns delivered and read counts", () => {
  async function run(t: T, channel: "email" | "whatsapp" | undefined, statuses: Doc<"sends">["status"][]) {
    const partyId = await insertParty(t);
    const campaignId = await t.run((ctx) =>
      ctx.db.insert("campaigns", {
        kind: "invite",
        ...(channel ? { channel } : {}),
        createdAt: Date.now(),
        createdBy: ADMIN_EMAIL,
        total: statuses.length,
        status: "sending",
        clientRequestId: `counts-${++count}`,
      }),
    );
    for (const status of statuses) {
      await insertSend(t, partyId, { campaignId, channel: channel ?? "email", status });
    }
    return campaignId;
  }

  it("counts delivered and read inside sent for a WhatsApp run", async () => {
    const t = setup();
    await run(t, "whatsapp", ["sent", "delivered", "delivered", "read", "failed", "queued"]);

    const [summary] = await t.query(api.admin.campaigns, {});

    expect(summary).toMatchObject({ channel: "whatsapp", sent: 4, delivered: 3, read: 1, failed: 1, remaining: 1 });
  });

  it("reports zero rather than leaving the fields off when nothing has been delivered", async () => {
    const t = setup();
    await run(t, "whatsapp", ["sent", "sent"]);

    const [summary] = await t.query(api.admin.campaigns, {});

    expect(summary).toMatchObject({ sent: 2, delivered: 0, read: 0 });
  });

  it("leaves delivered and read off email runs, and off runs from before channels", async () => {
    const t = setup();
    await run(t, "email", ["delivered", "read", "sent"]);
    await run(t, undefined, ["delivered", "sent"]);

    const summaries = await t.query(api.admin.campaigns, {});

    expect(summaries).toHaveLength(2);
    for (const summary of summaries) {
      expect(summary).not.toHaveProperty("delivered");
      expect(summary).not.toHaveProperty("read");
    }
    expect(summaries.map((summary) => summary.sent).sort()).toEqual([2, 3]);
  });
});

describe("sendTestEmail", () => {
  it("goes to the signed-in admin only, marked as a test, and is not a send", async () => {
    const t = setup();
    const a = await insertParty(t);

    expect(await t.mutation(api.admin.sendTestEmail, { kind: "invite", partyId: a })).toEqual({ to: ADMIN_EMAIL });

    expect(await sendsTable(t)).toHaveLength(0);
    const [job] = await jobs(t);
    const [args] = job.args as [{ to: string; subject: string; sendId?: string; props: { rsvpUrl: string } }];
    expect(args.to).toBe(ADMIN_EMAIL);
    expect(args.subject).toBe("[Test] You are invited: Laura & Lucien, 17 July 2027");
    expect(args.sendId).toBeUndefined();
    expect(args.props.rsvpUrl).toMatch(/\?test=1&home=1$/);
  });
});

const NOW = Date.parse("2026-10-01T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY_AND_MARGIN = 24 * HOUR + 5 * 60 * 1000;
const num = (index: number) => `+44207946${String(index).padStart(4, "0")}`;
const US_NUMBER = { e164: "+12025550123", country: "US" } as const;
const CA_NUMBER = { e164: "+14165550123", country: "CA" } as const;
const GB_NUMBER = { e164: num(123), country: "GB" } as const;

const waRow = (overrides: Partial<Doc<"sends">> = {}): Doc<"sends"> => ({
  _id: "s1" as Id<"sends">,
  _creationTime: 1,
  partyId: "p1" as Id<"parties">,
  channel: "whatsapp",
  kind: "invite",
  to: GB_NUMBER.e164,
  status: "sent",
  sentAt: NOW,
  openCount: 0,
  clickCount: 0,
  ...overrides,
});

describe("numberSkipReason", () => {
  const party = "p1" as Id<"parties">;

  it("leaves out a US number but not a Canadian one", () => {
    expect(numberSkipReason("invite", US_NUMBER, party, [])).toBe("usNumber");
    expect(numberSkipReason("invite", CA_NUMBER, party, [])).toBeNull();
    expect(numberSkipReason("invite", GB_NUMBER, party, [])).toBeNull();
  });

  it("leaves out a number Meta said is not on WhatsApp, whoever it was tried for, even when told to send again", () => {
    const failed = waRow({ partyId: "other" as Id<"parties">, status: "failed", errorCode: 131026 });
    expect(numberSkipReason("invite", GB_NUMBER, party, [failed])).toBe("notOnWhatsApp");
    expect(numberSkipReason("invite", GB_NUMBER, party, [failed], { includeAlreadySent: true })).toBe("notOnWhatsApp");
  });

  it("does not send an invitation twice to a number, unless told to", () => {
    for (const status of ["sent", "delivered", "read", "delivery_delayed", "queued"] as const) {
      const rows = [waRow({ status })];
      expect(numberSkipReason("invite", GB_NUMBER, party, rows)).toBe("alreadySent");
      expect(numberSkipReason("invite", GB_NUMBER, party, rows, { includeAlreadySent: true })).toBeNull();
    }
  });

  it("counts an uncertain row as reached", () => {
    expect(numberSkipReason("invite", GB_NUMBER, party, [waRow({ status: "sent", uncertain: true })])).toBe(
      "alreadySent",
    );
  });

  it("tries again a number that failed for another reason, or was cancelled", () => {
    expect(numberSkipReason("invite", GB_NUMBER, party, [waRow({ status: "failed", errorCode: 131000 })])).toBeNull();
    expect(numberSkipReason("invite", GB_NUMBER, party, [waRow({ status: "failed" })])).toBeNull();
    expect(numberSkipReason("invite", GB_NUMBER, party, [waRow({ status: "cancelled" })])).toBeNull();
  });

  it("only counts what was sent for this party, so a shared number still reaches each party", () => {
    const other = waRow({ partyId: "other" as Id<"parties"> });
    expect(numberSkipReason("invite", GB_NUMBER, party, [other])).toBeNull();
  });

  it("never calls a reminder already sent, but still leaves out US numbers and numbers not on WhatsApp", () => {
    const rows = [waRow(), waRow({ kind: "reminder" })];
    expect(numberSkipReason("reminder", GB_NUMBER, party, rows)).toBeNull();
    expect(numberSkipReason("reminder", US_NUMBER, party, [])).toBe("usNumber");
    expect(numberSkipReason("reminder", GB_NUMBER, party, [waRow({ status: "failed", errorCode: 131026 })])).toBe(
      "notOnWhatsApp",
    );
  });
});

describe("skipReasonFor on WhatsApp", () => {
  const party = { ...PARTY, _id: "p1" as Id<"parties">, _creationTime: 1 };
  const handMarked = waRow({ to: undefined });

  it("treats a party the couple marked as invited by hand as already sent, unless told to", () => {
    expect(skipReasonFor("invite", party, [], [handMarked], { channel: "whatsapp" })).toBe("alreadySent");
    expect(
      skipReasonFor("invite", party, [], [handMarked], { channel: "whatsapp", includeAlreadySent: true }),
    ).toBeNull();
  });

  it("does not take a run's own WhatsApp row for a hand-marked one", () => {
    const fromRun = waRow({ campaignId: "c1" as Id<"campaigns"> });
    expect(skipReasonFor("invite", party, [], [fromRun], { channel: "whatsapp" })).toBeNull();
    expect(skipReasonFor("invite", party, [], [waRow()], { channel: "whatsapp" })).toBeNull();
  });

  it("switches the email checks off, but not the party rules", () => {
    const noEmail = { ...party, contactEmail: undefined };
    expect(skipReasonFor("invite", noEmail, [], [], { channel: "whatsapp" })).toBeNull();
    expect(skipReasonFor("invite", noEmail, [], [])).toBe("noEmail");

    const emailed = waRow({ channel: "email", to: "rae@example.com" });
    expect(skipReasonFor("invite", party, [], [emailed], { channel: "whatsapp" })).toBe("alreadySent");
    expect(skipReasonFor("invite", party, [], [emailed])).toBe("alreadySent");

    expect(skipReasonFor("invite", { ...party, respondedAt: 1 }, [], [], { channel: "whatsapp" })).toBe("replied");
    expect(skipReasonFor("invite", { ...party, earlyDecline: true }, [], [], { channel: "whatsapp" })).toBe(
      "declinedEarly",
    );
    expect(skipReasonFor("invite", { ...party, invitedToWedding: false }, [], [], { channel: "whatsapp" })).toBe(
      "noEvents",
    );
  });
});

describe("whatsAppInviteParams", () => {
  const party = { ...PARTY, _id: "p1" as Id<"parties">, _creationTime: 1 };
  const keyOf = (flags: Partial<typeof PARTY>) => whatsAppInviteParams("invite", { ...party, ...flags }, []).eventsKey;
  const linesOf = (flags: Partial<typeof PARTY>) => invitedEventLines({ ...party, ...flags }, []);

  it("keys the template by the party's events, in date order", () => {
    expect(keyOf({})).toBe("w");
    expect(keyOf({ invitedToPreWedding: true })).toBe("pw");
    expect(keyOf({ invitedToBrunch: true })).toBe("wb");
    expect(keyOf({ invitedToPreWedding: true, invitedToBrunch: true })).toBe("pwb");
  });

  it("names each event with its date, as the email heads it", () => {
    expect(linesOf({})).toEqual(["the Wedding on Saturday 17 July 2027"]);
    expect(linesOf({ invitedToPreWedding: true, invitedToBrunch: true })).toEqual([
      "the Pre-wedding on Thursday 15 July 2027",
      "the Wedding on Saturday 17 July 2027",
      "the Brunch on Sunday 18 July 2027",
    ]);
  });

  it("counts events a named guest was invited to further", () => {
    const guests = [{ invitedTo: { preWedding: false, wedding: true, brunch: true } }];
    expect(whatsAppInviteParams("invite", party, guests).eventsKey).toBe("wb");
    expect(invitedEventLines(party, guests)).toEqual([
      "the Wedding on Saturday 17 July 2027",
      "the Brunch on Sunday 18 July 2027",
    ]);
  });

  it("asks for a reply by the deadline, or whenever once there is none", () => {
    expect(whatsAppInviteParams("invite", party, []).replyBy).toBe("Please reply when you can.");
    expect(whatsAppInviteParams("invite", party, [], {}, { deadline: "2027-06-01" }).replyBy).toBe(
      "Please reply by Tuesday 1 June 2027.",
    );
    expect(whatsAppInviteParams("invite", party, [], {}, { deadline: "soon" }).replyBy).toBe(
      "Please reply when you can.",
    );
    process.env.RSVP_DEADLINE = "2027-06-01";
    expect(whatsAppInviteParams("invite", party, []).replyBy).toBe("Please reply by Tuesday 1 June 2027.");
  });

  it("never puts a new line, tab or run of spaces in a parameter", () => {
    process.env.RSVP_DEADLINE = "2027-06-01";
    const messy = whatsAppInviteParams("invite", { ...party, displayName: "Rae\n&\r\n  Cherif\t Haddad \n" }, [], {
      sendId: "s1" as Id<"sends">,
    });
    expect(messy.displayName).toBe("Rae & Cherif Haddad");
    for (const value of Object.values(messy)) {
      expect(value).not.toMatch(/[\r\n\t]/);
      expect(value).not.toMatch(/ {4}/);
      expect(value.length).toBeGreaterThan(0);
    }
  });

  it("ends the link with the party's token, and the send id or test mark", () => {
    expect(whatsAppInviteParams("invite", party, [], { sendId: "s1" as Id<"sends"> }).button).toBe(
      "token-haddad?s=s1&home=1",
    );
    expect(whatsAppInviteParams("invite", party, [], { test: true }).button).toBe("token-haddad?test=1&home=1");
    expect(whatsAppInviteParams("invite", party, []).button).toBe("token-haddad?home=1");
    expect(whatsAppInviteParams("reminder", party, [], { test: true }).button).toBe("token-haddad?test=1");
  });

  it("carries nothing the couple keep private about the party", () => {
    const params = whatsAppInviteParams("invite", { ...party, who: "nayla" } as Doc<"parties">, []);
    expect(Object.keys(params).sort()).toEqual(["button", "displayName", "eventsKey", "replyBy"]);
    const text = JSON.stringify(params);
    for (const secret of ["tier2", "Work", "Seat far from the bar", "nayla", "family"]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("planSlots", () => {
  const LIMIT = 12;

  it("starts now and goes two seconds apart when nothing has been sent", () => {
    expect(planSlots({ now: NOW, recent: [], count: 3 })).toEqual([NOW, NOW + 2000, NOW + 4000]);
    expect(planSlots({ now: NOW, recent: [], count: 0 })).toEqual([]);
  });

  it("keeps ten places spare under Meta's limit", () => {
    expect(whatsAppCap(250)).toBe(240);
    expect(whatsAppCap()).toBe(240);
    const slots = planSlots({ now: NOW, limit: 250, recent: [], count: 241 });
    expect(slots[239]).toBe(NOW + 239 * 2000);
    expect(slots[240]).toBe(NOW + DAY_AND_MARGIN);
  });

  it("never lets the cap reach zero", () => {
    expect(whatsAppCap(10)).toBe(1);
    expect(whatsAppCap(0)).toBe(1);
    expect(planSlots({ now: NOW, limit: 5, recent: [], count: 2 })).toEqual([NOW, NOW + DAY_AND_MARGIN]);
  });

  it("fills what room is left, then waits for the oldest number of the day to drop out", () => {
    const recent = [NOW - 3 * HOUR];
    expect(planSlots({ now: NOW, limit: LIMIT, recent, count: 3 })).toEqual([
      NOW,
      NOW - 3 * HOUR + DAY_AND_MARGIN,
      NOW + DAY_AND_MARGIN,
    ]);
  });

  it("waits for a full window's oldest number, whatever order recent comes in", () => {
    const slots = planSlots({ now: NOW, limit: LIMIT, recent: [NOW - HOUR, NOW - 5 * HOUR], count: 1 });
    expect(slots).toEqual([NOW - 5 * HOUR + DAY_AND_MARGIN]);
  });

  it("spreads an overflow run across more than two days", () => {
    const slots = planSlots({ now: NOW, limit: LIMIT, recent: [], count: 6 });
    expect(slots).toEqual([
      NOW,
      NOW + 2000,
      NOW + DAY_AND_MARGIN,
      NOW + DAY_AND_MARGIN + 2000,
      NOW + 2 * DAY_AND_MARGIN,
      NOW + 2 * DAY_AND_MARGIN + 2000,
    ]);
    expect(slots).toEqual([...slots].sort((a, b) => a - b));
  });

  it("does not change the list it was given", () => {
    const recent = [NOW - HOUR, NOW - 2 * HOUR];
    planSlots({ now: NOW, limit: LIMIT, recent, count: 3 });
    expect(recent).toEqual([NOW - HOUR, NOW - 2 * HOUR]);
  });
});

describe("WhatsApp runs", () => {
  const KEYS = ["SUPPORT_EMAIL", "RSVP_DEADLINE", "WHATSAPP_REMINDER_TEMPLATE"];
  let saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    process.env.SUPPORT_EMAIL = "support@example.com";
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  let runs = 0;
  const startWa = (t: T, partyIds: Id<"parties">[], limit = 250, clientRequestId = `wa-${++runs}`, extra = {}) =>
    t.mutation(internal.admin.startWhatsAppRun, { kind: "invite", partyIds, clientRequestId, limit, ...extra });

  const drawCards = (t: T, ids: Id<"parties">[]) =>
    t.run(async (ctx) => {
      for (const id of ids) {
        const party = await ctx.db.get(id);
        const storageId = await ctx.storage.store(new Blob(["card"], { type: "image/png" }));
        await ctx.db.patch(id, { card: { storageId, name: inviteName(party!.displayName), art: ART_VERSION } });
      }
    });

  async function phoneParties(t: T, howMany: number) {
    const ids: Id<"parties">[] = [];
    for (let index = 0; index < howMany; index++) ids.push(await insertParty(t, { contactPhone: num(index + 1) }));
    await drawCards(t, ids);
    return ids;
  }

  const dispatchJobs = async (t: T) => (await jobs(t)).filter((job) => job.name === "campaigns:dispatch");
  const inviteJobs = async (t: T) => (await jobs(t)).filter((job) => job.name === "whatsapp/send:sendInvite");
  const alertJobs = async (t: T) => (await jobs(t)).filter((job) => job.name === "email/send:sendEmail");
  const byTime = async (t: T) => (await sendsTable(t)).sort((a, b) => a.sentAt - b.sentAt);
  const prepare = (t: T, args: { kind: "invite"; partyIds: Id<"parties">[]; emailOnly?: boolean; limit?: number }) =>
    t.query(api.admin.prepareSend, args);
  const failWith = (t: T, sendId: Id<"sends">, errorCode: number) =>
    t.mutation(internal.sends.markFailed, { sendId, error: "Meta said no", errorCode });

  it("writes a row per number: some go now, the rest wait for later days", async () => {
    const t = setup();
    const ids = await phoneParties(t, 5);

    const { campaignId, total, duplicate } = await startWa(t, ids, 12);

    expect({ total, duplicate }).toEqual({ total: 5, duplicate: false });
    expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({
      channel: "whatsapp",
      total: 5,
      status: "sending",
    });
    const rows = await byTime(t);
    expect(rows.map((row) => row.to)).toEqual([1, 2, 3, 4, 5].map(num));
    for (const row of rows) {
      expect(row).toMatchObject({ campaignId, channel: "whatsapp", kind: "invite", status: "queued" });
      expect(row.scheduledId).toBeDefined();
    }
    const slots = [NOW, NOW + 2000, NOW + DAY_AND_MARGIN, NOW + DAY_AND_MARGIN + 2000, NOW + 2 * DAY_AND_MARGIN];
    expect(rows.map((row) => row.sentAt)).toEqual(slots);

    const scheduled = (await dispatchJobs(t)).sort((x, y) => x.scheduledTime - y.scheduledTime);
    expect(scheduled.map((job) => job.scheduledTime)).toEqual(slots);
    expect(scheduled[0].args).toEqual([{ sendId: rows[0]._id, limit: 12 }]);
  });

  it("shows the split of an overflow run before it starts, and none of it for email", async () => {
    const t = setup();
    const ids = await phoneParties(t, 5);
    const args = { kind: "invite" as const, partyIds: ids };

    const overflow = await prepare(t, { ...args, limit: 12 });
    expect(overflow.split).toEqual({
      now: 2,
      later: 3,
      firstLaterAt: NOW + DAY_AND_MARGIN,
      lastAt: NOW + 2 * DAY_AND_MARGIN,
    });
    expect(overflow.whatsApp).toHaveLength(5);
    expect(overflow.whatsApp[0].numbers).toEqual([num(1)]);
    expect(overflow.refusal).toBeUndefined();

    expect((await prepare(t, { ...args, limit: 250 })).split).toEqual({ now: 5, later: 0 });
    const email = await prepare(t, { ...args, emailOnly: true });
    expect(email.split).toBeUndefined();
  });

  it("starts one run for one request id, however many times it arrives", async () => {
    const t = setup();
    const ids = await phoneParties(t, 2);

    const first = await startWa(t, ids, 250, "double-click");
    const second = await startWa(t, ids, 250, "double-click");

    expect(second).toEqual({ ...first, duplicate: true });
    expect(await sendsTable(t)).toHaveLength(2);
    expect(await dispatchJobs(t)).toHaveLength(2);
    expect(await t.run((ctx) => ctx.db.query("campaigns").collect())).toHaveLength(1);
  });

  it("refuses to start while a card is missing or out of date, and says so up front", async () => {
    const t = setup();
    const [drawn, renamed] = await phoneParties(t, 2);
    const blank = await insertParty(t, { contactPhone: num(3) });
    await t.run((ctx) => ctx.db.patch(renamed, { displayName: "Rae and Cherif" }));
    const ids = [drawn, renamed, blank];

    await expect(startWa(t, ids)).rejects.toThrow("2 cards not ready");
    expect(await sendsTable(t)).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("campaigns").collect())).toHaveLength(0);

    const prepared = await prepare(t, { kind: "invite", partyIds: ids });
    expect(prepared.refusal).toMatch(/^2 cards not ready/);
    expect(prepared.cardsNotReady).toBe(2);

    await drawCards(t, [renamed, blank]);
    expect((await prepare(t, { kind: "invite", partyIds: ids })).cardsNotReady).toBeUndefined();
    expect((await startWa(t, ids)).total).toBe(3);
  });

  it("refuses a run to more than 500 numbers before writing anything", async () => {
    const t = setup();
    const ids: Id<"parties">[] = [];
    for (let index = 0; index < 251; index++) {
      ids.push(await insertParty(t, { contactPhone: `${num(2 * index + 1)}, ${num(2 * index + 2)}` }));
    }

    await expect(startWa(t, ids)).rejects.toThrow("That is 502 numbers, and one run sends to 500 at most");
    expect(await sendsTable(t)).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("campaigns").collect())).toHaveLength(0);
    expect(await dispatchJobs(t)).toHaveLength(0);
  });

  const remindWa = (t: T, partyIds: Id<"parties">[], clientRequestId = `rem-${++runs}`) =>
    t.mutation(internal.admin.startWhatsAppRun, { kind: "reminder", partyIds, clientRequestId, limit: 250 });

  it("refuses WhatsApp reminders until the reminder template is set, and email starts never take the WhatsApp channel", async () => {
    const t = setup();
    const ids = await phoneParties(t, 1);
    await insertSend(t, ids[0], { channel: "whatsapp", to: undefined });

    delete process.env.WHATSAPP_REMINDER_TEMPLATE;
    await expect(remindWa(t, ids)).rejects.toThrow(/Reminders on WhatsApp are not set up yet/);
    expect((await sendsTable(t)).filter((row) => row.kind === "reminder")).toHaveLength(0);
    await expect(
      t.mutation(api.admin.startCampaign, { kind: "invite", partyIds: ids, clientRequestId: "x", channel: "whatsapp" }),
    ).rejects.toThrow(/WhatsApp/);
  });

  it("plans reminders by email, and says why, until the reminder template is set", async () => {
    const t = setup();
    const [withEmail] = await phoneParties(t, 1);
    const phoneOnly = await insertParty(t, { contactPhone: num(2), contactEmail: undefined });
    for (const id of [withEmail, phoneOnly]) await insertSend(t, id, { channel: "whatsapp", to: undefined });
    const remind = () => t.query(api.admin.prepareSend, { kind: "reminder", partyIds: [withEmail, phoneOnly] });

    delete process.env.WHATSAPP_REMINDER_TEMPLATE;
    const off = await remind();
    expect(off.whatsApp).toEqual([]);
    expect(off.email.map((row) => row.partyId)).toEqual([withEmail]);
    expect(off.skipped.map((row) => [row.partyId, row.reason])).toEqual([[phoneOnly, "noEmail"]]);
    expect(off.notice).toMatch(/so these go by email/);
    expect(off.refusal).toBeUndefined();

    process.env.WHATSAPP_REMINDER_TEMPLATE = "wedding_reminder";
    const on = await remind();
    expect(on.whatsApp.map((row) => row.partyId)).toEqual([withEmail, phoneOnly]);
    expect(on.notice).toBeUndefined();
  });

  it("leaves out US numbers, bad numbers and parties without one, each with its own reason", async () => {
    const t = setup();
    const withUs = await insertParty(t, { contactPhone: "+12025550123" });
    const unreadable = await insertParty(t, { contactPhone: "07123 456789" });
    const none = await insertParty(t, { contactPhone: undefined });
    const canada = await insertParty(t, { contactPhone: "+14165550123" });

    const prepared = await t.query(api.admin.prepareSend, {
      kind: "invite",
      partyIds: [withUs, unreadable, none, canada],
    });

    expect(prepared.whatsApp.map((row) => row.numbers)).toEqual([["+14165550123"]]);
    // With no number to message, each falls back to its email, and says why.
    expect(prepared.email).toHaveLength(3);
    const none2 = await insertParty(t, { contactPhone: "+12025550125", contactEmail: undefined });
    const unreachable = await t.query(api.admin.prepareSend, { kind: "invite", partyIds: [none2] });
    expect(unreachable.skipped.map((row) => [row.reason, row.whatsAppReason])).toEqual([["noEmail", "usNumber"]]);
  });

  it("stops the whole run, today's rows and every later day's, and calls the jobs back", async () => {
    const t = setup();
    const ids = await phoneParties(t, 5);
    const { campaignId } = await startWa(t, ids, 12);
    const rows = await byTime(t);
    await t.mutation(internal.campaigns.dispatch, { sendId: rows[0]._id, limit: 12 });
    expect((await inviteJobs(t)).length).toBe(1);

    expect(await t.mutation(api.admin.cancelCampaign, { campaignId })).toEqual({ stopped: 5, inFlight: 0 });

    const after = await sendsTable(t);
    for (const row of after) {
      expect(row).toMatchObject({ status: "cancelled", cancelKind: "stopped" });
      expect(row.scheduledId).toBeUndefined();
    }
    const states = (await dispatchJobs(t)).map((job) => job.state.kind).sort();
    expect(states).toEqual(["canceled", "canceled", "canceled", "canceled", "pending"]);
    expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "cancelled" });
    expect((await t.query(api.admin.campaigns, {}))[0]).toMatchObject({
      status: "cancelled",
      stopped: 5,
      remaining: 0,
    });
    expect(await alertJobs(t)).toHaveLength(0);
  });

  it.each(["email", "whatsapp"])("blocks a stale plan once %s reserves the invitation", async (first) => {
    const t = setup();
    const partyIds = await phoneParties(t, 1);
    const email = () => t.mutation(api.admin.startCampaign, { kind: "invite", partyIds, clientRequestId: "email" });
    const whatsapp = () => startWa(t, partyIds);
    const [start, stale] = first === "email" ? [email, whatsapp] : [whatsapp, email];

    await start();
    await expect(stale()).rejects.toThrow("Nobody in this selection");
    expect(await sendsTable(t)).toHaveLength(1);
  });

  it("rejects an email reminder while the only invitation is queued on WhatsApp", async () => {
    const t = setup();
    const [partyId] = await phoneParties(t, 1);
    await startWa(t, [partyId]);
    await t.run((ctx) => ctx.db.patch(partyId, { contactPhone: undefined }));
    const args = { kind: "reminder" as const, partyIds: [partyId] };
    const plan = await t.query(api.admin.prepareSend, args);
    expect(plan.skipped[0]?.reason).toBe("notInvited");
    await expect(t.mutation(api.admin.startCampaign, { ...args, clientRequestId: "early" })).rejects.toThrow(
      "Nobody in this selection",
    );
  });

  it.each(["email", "whatsapp"])("checks for a reply after dispatch on %s", async (channel) => {
    const t = setup();
    process.env.WHATSAPP_REMINDER_TEMPLATE = "wedding_reminder";
    const [partyId] = await phoneParties(t, 1);
    await insertSend(t, partyId);
    if (channel === "whatsapp") await remindWa(t, [partyId]);
    else await t.mutation(api.admin.startCampaign, { kind: "reminder", partyIds: [partyId], clientRequestId: "late" });
    const row = (await sendsTable(t)).find((send) => send.kind === "reminder")!;
    const args = { sendId: row._id };
    await t.mutation(internal.campaigns.dispatch, args);
    expect((await t.run((ctx) => ctx.db.get(row._id)))?.scheduledId).toBeUndefined();
    await t.run((ctx) => ctx.db.patch(partyId, { respondedAt: Date.now() }));

    const claim = channel === "whatsapp" ? internal.whatsapp.send.claimAttempt : internal.campaigns.checkEmailReminder;
    expect(await t.mutation(claim, args)).toBe(false);
    expect(await t.run((ctx) => ctx.db.get(row._id))).toMatchObject({ status: "cancelled", skipReason: "replied" });
  });

  it("reminds every number of an invited party, without a card, and tells the sender it is a reminder", async () => {
    const t = setup();
    process.env.WHATSAPP_REMINDER_TEMPLATE = "wedding_reminder";
    const party = await insertParty(t, { contactPhone: `${num(1)}, ${num(2)}` });
    await insertSend(t, party, { channel: "whatsapp", to: undefined });

    expect((await remindWa(t, [party])).total).toBe(2);
    const rows = (await byTime(t)).filter((row) => row.kind === "reminder");
    // Both rows are this run's, so the first one going does not make the second "recent".
    for (const row of rows) await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 250 });

    const sent = await inviteJobs(t);
    expect(sent.map((job) => job.args[0])).toEqual([
      expect.objectContaining({ to: num(1), kind: "reminder" }),
      expect.objectContaining({ to: num(2), kind: "reminder" }),
    ]);
  });

  it("skips a WhatsApp reminder at send time when an email reminder reached the party since the run started", async () => {
    const t = setup();
    process.env.WHATSAPP_REMINDER_TEMPLATE = "wedding_reminder";
    const party = await insertParty(t, { contactPhone: num(1) });
    await insertSend(t, party, { channel: "whatsapp", to: undefined });
    await remindWa(t, [party]);
    const [row] = (await sendsTable(t)).filter((send) => send.kind === "reminder");

    await insertSend(t, party, { kind: "reminder" });
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 250 });

    expect(await t.run((ctx) => ctx.db.get(row._id))).toMatchObject({
      status: "cancelled",
      skipReason: "remindedRecently",
      error: "Skipped at send time: they were reminded in the last 7 days.",
    });
    expect(await inviteJobs(t)).toHaveLength(0);
  });

  it("hands a message to Meta's sender with the party's current words and the row's own link", async () => {
    const t = setup();
    const [a] = await phoneParties(t, 1);
    await startWa(t, [a]);
    const [row] = await sendsTable(t);

    await t.run((ctx) => ctx.db.patch(a, { displayName: "Rae and Cherif" }));
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 250 });

    const after = await t.run((ctx) => ctx.db.get(row._id));
    expect(after).toMatchObject({ status: "queued", sentAt: NOW });
    expect(after?.scheduledId).toBeUndefined();
    const [job] = await inviteJobs(t);
    expect(job.args).toEqual([
      {
        sendId: row._id,
        to: num(1),
        params: {
          displayName: "Rae and Cherif",
          eventsKey: "w",
          replyBy: "Please reply when you can.",
          button: `${(await t.run((ctx) => ctx.db.get(a)))?.token}?s=${row._id}&home=1`,
        },
        kind: "invite",
      },
    ]);

    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 250 });
    expect(await inviteJobs(t)).toHaveLength(1);
  });

  it("moves a message to the next free slot when the 24 hour window is full, and sends it once there is room", async () => {
    const t = setup();
    const [a] = await phoneParties(t, 1);
    const earlier = await insertParty(t);
    await insertSend(t, earlier, { channel: "whatsapp", to: num(901), status: "delivered", sentAt: NOW - 3 * HOUR });
    await insertSend(t, earlier, { channel: "whatsapp", to: num(902), status: "sent", sentAt: NOW - HOUR });
    await startWa(t, [a], 250);
    const [row] = (await sendsTable(t)).filter((send) => send.campaignId !== undefined);

    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 12 });

    const slot = NOW - 3 * HOUR + DAY_AND_MARGIN;
    const moved = await t.run((ctx) => ctx.db.get(row._id));
    expect(moved).toMatchObject({ status: "queued", sentAt: slot });
    expect(moved?.scheduledId).toBeDefined();
    expect(await inviteJobs(t)).toHaveLength(0);
    const pending = (await dispatchJobs(t)).filter((job) => job.state.kind === "pending");
    expect(pending.map((job) => job.scheduledTime)).toContain(slot);
    expect(pending.find((job) => job.scheduledTime === slot)?.args).toEqual([{ sendId: row._id, limit: 12 }]);

    vi.setSystemTime(slot);
    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 12 });
    const sent = await t.run((ctx) => ctx.db.get(row._id));
    expect(sent).toMatchObject({ status: "queued", sentAt: slot });
    expect(sent?.scheduledId).toBeUndefined();
    expect(await inviteJobs(t)).toHaveLength(1);
  });

  it("does not count a number already reached today a second time", async () => {
    const t = setup();
    const [a] = await phoneParties(t, 1);
    const earlier = await insertParty(t);
    await insertSend(t, earlier, { channel: "whatsapp", to: num(1), status: "delivered", sentAt: NOW - 3 * HOUR });
    await insertSend(t, earlier, { channel: "whatsapp", to: num(902), status: "sent", sentAt: NOW - HOUR });
    await startWa(t, [a], 250);
    const [row] = (await sendsTable(t)).filter((send) => send.campaignId !== undefined);

    await t.mutation(internal.campaigns.dispatch, { sendId: row._id, limit: 12 });

    expect(await inviteJobs(t)).toHaveLength(1);
  });

  it("does not count rows still waiting for their slot against the window", async () => {
    const t = setup();
    const [a, b, c] = await phoneParties(t, 3);
    await startWa(t, [a, b], 250);
    await startWa(t, [c], 250);
    const rows = await byTime(t);
    const third = rows.find((row) => row.partyId === c)!;

    await t.mutation(internal.campaigns.dispatch, { sendId: third._id, limit: 12 });

    expect(await inviteJobs(t)).toHaveLength(1);
  });

  it("skips at send time a number Meta has since said is not on WhatsApp", async () => {
    const t = setup();
    const [a] = await phoneParties(t, 1);
    await startWa(t, [a]);
    const [row] = await sendsTable(t);
    const other = await insertParty(t);
    await insertSend(t, other, { channel: "whatsapp", to: num(1), status: "failed", errorCode: 131026 });

    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

    expect(await t.run((ctx) => ctx.db.get(row._id))).toMatchObject({
      status: "cancelled",
      cancelKind: "skipped",
      skipReason: "notOnWhatsApp",
      error: "Skipped at send time: the number is not on WhatsApp.",
    });
    expect(await inviteJobs(t)).toHaveLength(0);
  });

  it("skips at send time a party the couple marked as invited by hand", async () => {
    const t = setup();
    const [a] = await phoneParties(t, 1);
    await startWa(t, [a]);
    const [row] = await sendsTable(t);
    await insertSend(t, a, { channel: "whatsapp", to: undefined, status: "sent" });

    await t.mutation(internal.campaigns.dispatch, { sendId: row._id });

    expect(await t.run((ctx) => ctx.db.get(row._id))).toMatchObject({
      status: "cancelled",
      skipReason: "alreadySent",
      error: "Skipped at send time: this invitation was already queued or sent.",
    });
  });

  it("retries only the number that failed when a two-number party is run again", async () => {
    const t = setup();
    const a = await insertParty(t, { contactPhone: `${num(1)}, ${num(2)}` });
    await drawCards(t, [a]);
    await startWa(t, [a]);
    const [first, second] = await byTime(t);
    expect([first.to, second.to]).toEqual([num(1), num(2)]);

    await failWith(t, first._id, 131000);
    await t.run((ctx) => ctx.db.patch(second._id, { status: "delivered", scheduledId: undefined }));

    const prepared = await t.query(api.admin.prepareSend, { kind: "invite", partyIds: [a] });
    expect(prepared.whatsApp.map((row) => row.numbers)).toEqual([[num(1)]]);
    expect(prepared.leftOut.map((row) => [row.reason, row.number])).toEqual([["alreadySent", num(2)]]);

    const rerun = await startWa(t, [a]);
    expect(rerun.total).toBe(1);
    const fresh = (await sendsTable(t)).filter((row) => row.campaignId === rerun.campaignId);
    expect(fresh.map((row) => row.to)).toEqual([num(1)]);
  });

  describe("the spam brake", () => {
    it("stops every open run after three spam refusals in a row, and emails the couple once", async () => {
      const t = setup();
      const ids = await phoneParties(t, 5);
      const { campaignId } = await startWa(t, ids);
      const rows = await byTime(t);

      await failWith(t, rows[0]._id, 131049);
      await failWith(t, rows[1]._id, 131048);
      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
      expect(await alertJobs(t)).toHaveLength(0);
      await failWith(t, rows[2]._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "cancelled", stopReason: "spam" });
      const after = await byTime(t);
      expect(after.slice(3).map((row) => [row.status, row.cancelKind])).toEqual([
        ["cancelled", "stopped"],
        ["cancelled", "stopped"],
      ]);
      const alerts = await alertJobs(t);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].args).toMatchObject([{ to: "support@example.com", template: "whatsappAlert" }]);

      await failWith(t, rows[3]._id, 131049);
      await failWith(t, rows[4]._id, 131049);
      expect(await alertJobs(t)).toHaveLength(1);
    });

    it("starts counting again after a delivered or read message in between", async () => {
      const t = setup();
      const ids = await phoneParties(t, 7);
      const { campaignId } = await startWa(t, ids);
      const rows = await byTime(t);
      const settle = (index: number, status: "delivered" | "read") =>
        t.run((ctx) => ctx.db.patch(rows[index]._id, { status, scheduledId: undefined }));

      await failWith(t, rows[0]._id, 131049);
      await failWith(t, rows[1]._id, 131049);
      await settle(2, "delivered");
      await failWith(t, rows[3]._id, 131049);
      await failWith(t, rows[4]._id, 131049);
      await settle(5, "read");
      await failWith(t, rows[6]._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
      expect(await alertJobs(t)).toHaveLength(0);
    });

    it("finds a streak even when a later message's outcome arrived first", async () => {
      const t = setup();
      const ids = await phoneParties(t, 4);
      const { campaignId } = await startWa(t, ids);
      const rows = await byTime(t);

      await t.run((ctx) => ctx.db.patch(rows[3]._id, { status: "delivered", scheduledId: undefined }));
      await failWith(t, rows[0]._id, 131049);
      await failWith(t, rows[1]._id, 131049);
      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
      await failWith(t, rows[2]._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "cancelled", stopReason: "spam" });
      expect(await alertJobs(t)).toHaveLength(1);
    });

    it("does not count a message Meta only accepted as an outcome", async () => {
      const t = setup();
      const ids = await phoneParties(t, 4);
      const { campaignId } = await startWa(t, ids);
      const rows = await byTime(t);

      await failWith(t, rows[0]._id, 131049);
      await failWith(t, rows[1]._id, 131049);
      await t.run((ctx) => ctx.db.patch(rows[2]._id, { status: "sent", scheduledId: undefined }));
      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
      await failWith(t, rows[3]._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ stopReason: "spam" });
    });

    it("ignores refusals for other reasons", async () => {
      const t = setup();
      const ids = await phoneParties(t, 4);
      const { campaignId } = await startWa(t, ids);
      const rows = await byTime(t);

      for (const row of rows.slice(0, 3)) await failWith(t, row._id, 131026);
      await failWith(t, rows[3]._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
      expect(await alertJobs(t)).toHaveLength(0);
    });

    it("never stops an email run", async () => {
      const t = setup();
      const ids = [await insertParty(t), await insertParty(t), await insertParty(t)];
      const { campaignId } = await t.mutation(api.admin.startCampaign, {
        kind: "invite",
        partyIds: ids,
        clientRequestId: "email-run",
      });
      for (const row of await sendsTable(t)) await failWith(t, row._id, 131049);

      expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "sending" });
    });
  });
});
