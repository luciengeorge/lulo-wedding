import { describe, expect, it } from "vitest";

import type { ContactParty, FilterableParty, LatestInvite, RsvpGuest, RsvpParty, TrackedParty } from "./party-filters";

import {
  deriveRsvp,
  foldForSearch,
  matchesAny,
  matchesInvitedTo,
  matchesInvitedVia,
  partySearchText,
  statusOf,
  tabOf,
} from "./party-filters";

const party: FilterableParty = {
  displayName: "Rae & Cherif",
  surname: "Abou Jaoudé",
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: false,
};

describe("foldForSearch", () => {
  it("strips accents so a plain-ASCII search still finds the family", () => {
    expect(foldForSearch("Abou Jaoudé")).toBe("abou jaoude");
  });

  it("collapses whitespace and case", () => {
    expect(foldForSearch("  Rae   &  CHERIF ")).toBe("rae & cherif");
  });
});

describe("partySearchText", () => {
  it("joins the name and surname so either word hits", () => {
    const haystack = partySearchText(party);
    expect(haystack).toContain("cherif");
    expect(haystack).toContain("jaoude");
  });

  it("is a substring haystack, not a fuzzy one", () => {
    expect(partySearchText(party).includes("rae & cherif")).toBe(true);
    expect(partySearchText(party).includes("jaoude rae")).toBe(false);
  });
});

describe("matchesAny", () => {
  it("treats an empty selection as no filter, never as match-nothing", () => {
    expect(matchesAny("tier1", [])).toBe(true);
  });

  it("is an OR across the selected values", () => {
    expect(matchesAny("tier1", ["tier1"])).toBe(true);
    expect(matchesAny("tier1", ["tier2"])).toBe(false);
    expect(matchesAny("tier1", ["tier1", "tier2"])).toBe(true);
    expect(matchesAny("tier3", ["tier1", "tier2"])).toBe(false);
  });
});

describe("matchesInvitedTo", () => {
  it("passes everything when nothing is selected", () => {
    expect(matchesInvitedTo(party, [])).toBe(true);
  });

  it("narrows on a single event", () => {
    expect(matchesInvitedTo(party, ["wedding"])).toBe(true);
    expect(matchesInvitedTo(party, ["preWedding"])).toBe(false);
    expect(matchesInvitedTo(party, ["brunch"])).toBe(false);
  });

  it("ORs several events together", () => {
    expect(matchesInvitedTo(party, ["brunch", "wedding"])).toBe(true);
    expect(matchesInvitedTo(party, ["brunch", "preWedding"])).toBe(false);
  });

  it("finds the parties invited to nothing yet", () => {
    expect(matchesInvitedTo(party, ["none"])).toBe(false);
    expect(matchesInvitedTo({ ...party, invitedToWedding: false }, ["none"])).toBe(true);
  });

  it("mixes 'none' with a real event as an either/or", () => {
    const uninvited = { ...party, invitedToWedding: false };
    expect(matchesInvitedTo(party, ["wedding", "none"])).toBe(true);
    expect(matchesInvitedTo(uninvited, ["wedding", "none"])).toBe(true);
    expect(matchesInvitedTo({ ...party, invitedToWedding: false, invitedToBrunch: true }, ["wedding", "none"])).toBe(
      false,
    );
  });
});

const invited: RsvpParty = {
  earlyDecline: false,
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: false,
};

function guest(overrides: Partial<RsvpGuest> = {}): RsvpGuest {
  return { preWedding: "pending", wedding: "pending", brunch: "pending", isPlusOne: false, ...overrides };
}

describe("deriveRsvp", () => {
  it("is awaiting a reply when the party is invited and nobody has answered", () => {
    expect(deriveRsvp(invited, [])).toEqual({ state: "awaiting", attending: 0, guestCount: 0, seatsNamed: 0 });
  });

  it("is not yet invited when no event flag is set", () => {
    expect(deriveRsvp({ ...invited, invitedToWedding: false }, []).state).toBe("notInvited");
  });

  it("counts only guests who said yes to an event the party is invited to", () => {
    const guests = [guest({ wedding: "yes" }), guest({ brunch: "yes" }), guest({ wedding: "no" })];
    expect(deriveRsvp(invited, guests)).toEqual({ state: "attending", attending: 1, guestCount: 3, seatsNamed: 3 });
  });

  it("counts the brunch once the party is actually invited to it", () => {
    expect(deriveRsvp({ ...invited, invitedToBrunch: true }, [guest({ brunch: "yes" })]).attending).toBe(1);
  });

  it("declines when guest rows exist but nobody is coming", () => {
    expect(deriveRsvp(invited, [guest({ wedding: "no" })]).state).toBe("declined");
  });

  it("lets an early decline from the sheet win, with no guest rows to carry it", () => {
    expect(deriveRsvp({ ...invited, earlyDecline: true }, []).state).toBe("declined");
  });

  it("lets a later online reply win over the sheet's early decline", () => {
    const changedMind = { ...invited, earlyDecline: true, respondedAt: 10, declined: false };
    expect(deriveRsvp(changedMind, [guest({ wedding: "yes" })])).toEqual({
      state: "attending",
      attending: 1,
      guestCount: 1,
      seatsNamed: 1,
    });
  });

  it("declines on an online decline, even with no guest rows to carry it", () => {
    expect(deriveRsvp({ ...invited, respondedAt: 10, declined: true }, []).state).toBe("declined");
    expect(deriveRsvp({ ...invited, earlyDecline: true, respondedAt: 10, declined: true }, []).state).toBe("declined");
  });

  it("is still awaiting when the only rows are people the couple named", () => {
    expect(deriveRsvp(invited, [guest(), guest()])).toEqual({
      state: "awaiting",
      attending: 0,
      guestCount: 0,
      seatsNamed: 0,
    });
  });

  it("counts a brunch yes from someone the couple asked to the brunch", () => {
    const own = { preWedding: false, wedding: false, brunch: true };
    expect(deriveRsvp(invited, [guest({ brunch: "yes", invitedTo: own })]).attending).toBe(1);
    expect(deriveRsvp({ ...invited, invitedToWedding: false }, [guest({ invitedTo: own })]).state).toBe("awaiting");
  });
});

describe("matchesInvitedTo with per-guest invites", () => {
  it("filters on the effective invite when the row carries one", () => {
    const row = { ...party, invitedTo: { preWedding: false, wedding: true, brunch: true } };
    expect(matchesInvitedTo(row, ["brunch"])).toBe(true);
    expect(matchesInvitedTo(party, ["brunch"])).toBe(false);
  });
});

describe("the Invited via filter", () => {
  const none: TrackedParty = { earlyDecline: false, invitationArrived: false, inviteFailed: false };
  const whatsApp: TrackedParty = { ...none, invitedVia: "whatsapp" };
  const both: TrackedParty = { ...none, invitedVia: "both" };

  it("counts a party invited both ways under either channel", () => {
    expect(matchesInvitedVia(both, ["email"])).toBe(true);
    expect(matchesInvitedVia(both, ["whatsapp"])).toBe(true);
    expect(matchesInvitedVia(whatsApp, ["email"])).toBe(false);
  });

  it("finds the uninvited", () => {
    expect([none, whatsApp, both].filter((row) => matchesInvitedVia(row, ["none"]))).toEqual([none]);
  });
});

const NOW = Date.UTC(2026, 11, 8, 12);
const DAY = 24 * 60 * 60 * 1000;

const notInvited: TrackedParty = { earlyDecline: false, invitationArrived: false, inviteFailed: false };

function invitedWith(invite: Partial<LatestInvite>, extra: Partial<TrackedParty> = {}): TrackedParty {
  return {
    ...notInvited,
    invitationArrived: true,
    latestInvite: { channel: "whatsapp", status: "sent", at: NOW - 2 * DAY, sentBy: "Sam", ...invite },
    ...extra,
  };
}

function failedWith(invite: Partial<LatestInvite>): TrackedParty {
  return {
    ...notInvited,
    inviteFailed: true,
    latestInvite: { channel: "email", status: "bounced", at: NOW - DAY, ...invite },
  };
}

describe("tabOf", () => {
  const rows: TrackedParty[] = [
    notInvited,
    { ...notInvited, lastVisitAt: NOW },
    failedWith({}),
    invitedWith({}),
    invitedWith({ status: "read" }, { lastVisitAt: NOW }),
    { ...notInvited, respondedAt: NOW },
    { ...invitedWith({}), earlyDecline: true },
  ];

  it("puts every party in exactly one of the four tabs, so the counts add up to Everyone", () => {
    const counts = { needInviting: 0, waiting: 0, problems: 0, replied: 0 };
    for (const row of rows) counts[tabOf(row)]++;
    expect(counts).toEqual({ needInviting: 2, waiting: 2, problems: 1, replied: 2 });
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(rows.length);
  });

  it("leaves a party who visited without an invitation in Need inviting", () => {
    expect(tabOf({ ...notInvited, lastVisitAt: NOW })).toBe("needInviting");
  });

  it("clears Problems once a resend goes out", () => {
    const bounced = failedWith({});
    expect(tabOf(bounced)).toBe("problems");
    expect(tabOf({ ...bounced, invitationArrived: true, inviteFailed: false })).toBe("waiting");
  });

  it("puts a bounced email with a WhatsApp that went out in Waiting, not Problems", () => {
    expect(tabOf(invitedWith({ otherFailed: true }))).toBe("waiting");
  });

  it("counts the sheet's early No as replied", () => {
    expect(tabOf({ ...notInvited, earlyDecline: true })).toBe("replied");
  });
});

describe("statusOf", () => {
  const cases: [string, TrackedParty & ContactParty, string, string, string[]][] = [
    ["replied", invitedWith({}, { respondedAt: NOW }), "Replied", "none", ["done", "done", "done", "done"]],
    [
      "email bounced",
      failedWith({ channel: "email", status: "bounced" }),
      "Didn't arrive (email bounced)",
      "fixEmail",
      ["done", "failed", "notYet", "notYet"],
    ],
    [
      "WhatsApp failed",
      failedWith({ channel: "whatsapp", status: "failed" }),
      "Couldn't send on WhatsApp",
      "tryEmail",
      ["done", "failed", "notYet", "notYet"],
    ],
    [
      "not sent",
      { ...notInvited, contactPhone: "+44 7700 900123" },
      "Not sent yet",
      "sendInvitation",
      ["notYet", "notYet", "notYet", "notYet"],
    ],
    ["not sent, no phone or email", notInvited, "Not sent yet", "addContact", ["notYet", "notYet", "notYet", "notYet"]],
    [
      "reminded",
      invitedWith({ status: "read" }, { latestReminder: { channel: "whatsapp", at: NOW - 2 * DAY } }),
      "Reminded, no reply yet",
      "remindFrom",
      ["done", "done", "done", "waiting"],
    ],
    [
      "opened the website",
      invitedWith({ status: "sent" }, { lastVisitAt: NOW - DAY }),
      "Opened the website, no reply yet",
      "sendReminder",
      ["done", "done", "done", "waiting"],
    ],
    [
      "read on WhatsApp",
      invitedWith({ status: "read" }),
      "Read it, no reply yet",
      "sendReminder",
      ["done", "done", "done", "waiting"],
    ],
    [
      "opened the email",
      invitedWith({ channel: "email", status: "delivered", opened: true }),
      "Read it, no reply yet",
      "sendReminder",
      ["done", "done", "done", "waiting"],
    ],
    [
      "delivered",
      invitedWith({ status: "delivered" }),
      "Arrived, not read yet",
      "sendReminder",
      ["done", "done", "waiting", "notYet"],
    ],
    [
      "marked sent by hand",
      invitedWith({ handMarked: true }),
      "Arrived, not read yet",
      "sendReminder",
      ["done", "done", "waiting", "notYet"],
    ],
    [
      "sent days ago",
      invitedWith({ status: "sent" }),
      "Sent, not arrived yet",
      "checkContact",
      ["done", "waiting", "notYet", "notYet"],
    ],
    [
      "sent an hour ago",
      invitedWith({ at: NOW - 60 * 60 * 1000 }),
      "Sending now",
      "none",
      ["pending", "notYet", "notYet", "notYet"],
    ],
    [
      "queued for a later slot",
      invitedWith({ status: "queued", at: NOW + DAY }),
      "Sending now",
      "none",
      ["pending", "notYet", "notYet", "notYet"],
    ],
  ];

  it.each(cases)("%s: says %s, with its button and dots", (_name, party, label, next, dots) => {
    const status = statusOf(party, NOW);
    expect(status.label).toBe(label);
    expect(status.next.kind).toBe(next);
    expect(status.dots).toEqual(dots);
  });

  it("keeps the tab and the colour in step", () => {
    const tones = { replied: "green", problems: "red", needInviting: "grey", waiting: "" };
    for (const [, party] of cases) {
      const tone = statusOf(party, NOW).tone;
      const expected = tones[tabOf(party)];
      if (expected) expect(tone).toBe(expected);
      else expect(["amber", "grey"]).toContain(tone);
    }
  });

  it("asks for a phone or email first, from any phone a guest of the party has", () => {
    expect(statusOf(notInvited, NOW).next).toEqual({ kind: "addContact" });
    expect(statusOf({ ...notInvited, contactEmail: "  " }, NOW).next).toEqual({ kind: "addContact" });
    expect(statusOf({ ...notInvited, contactEmail: "sam@example.com" }, NOW).next).toEqual({ kind: "sendInvitation" });
    expect(statusOf({ ...notInvited, guestPhones: [{ phone: "+44 7700 900123" }] }, NOW).next).toEqual({
      kind: "sendInvitation",
    });
    expect(tabOf(notInvited)).toBe("needInviting");
  });

  it("checks the email address, not a number, for an email that never arrived", () => {
    expect(statusOf(invitedWith({ channel: "email" }), NOW).next).toEqual({ kind: "checkContact", channel: "email" });
  });

  it("turns Sending now into Sent, not arrived yet a day after it went", () => {
    const party = invitedWith({ at: NOW - DAY + 1000 });
    expect(statusOf(party, NOW).key).toBe("sending");
    expect(statusOf(party, NOW + 1000).key).toBe("notArrived");
  });

  it("says when they can be reminded again: 7 days after the last reminder", () => {
    const at = NOW - 2 * DAY;
    const party = invitedWith({ status: "delivered" }, { latestReminder: { channel: "email", at } });
    expect(statusOf(party, NOW).next).toEqual({ kind: "remindFrom", at: at + 7 * DAY });
    expect(statusOf(party, at + 7 * DAY + 1).key).toBe("arrived");
  });

  it("puts a bounced email first when both channels failed", () => {
    expect(statusOf(failedWith({ channel: "email", otherFailed: true }), NOW).key).toBe("emailBounced");
  });
});
