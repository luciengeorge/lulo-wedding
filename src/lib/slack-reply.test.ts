import { describe, expect, it } from "vitest";

import type { EventSeats } from "./dashboard";
import type { Progress, ReplySummary } from "./slack-reply";

import { buildReplyMessage, progressOf, replyGuests } from "./slack-reply";

const party = {
  headCount: 2,
  earlyDecline: false,
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: true,
  plusOneAllowed: true,
  who: "laura" as const,
  link: "family" as const,
  wave: "tier1" as const,
};

const guest = (overrides: Record<string, unknown> = {}) => ({
  firstName: "Rae",
  lastName: "Haddad",
  isPlusOne: false,
  preWedding: "pending" as const,
  wedding: "yes" as const,
  brunch: "no" as const,
  ...overrides,
});

const send = (overrides: Record<string, unknown> = {}) => ({
  channel: "email" as const,
  kind: "invite" as const,
  status: "sent",
  sentAt: 1,
  openCount: 0,
  clickCount: 0,
  ...overrides,
});

const summary = (overrides: Partial<ReplySummary> = {}): ReplySummary => ({
  displayName: "Rae & Cherif",
  first: true,
  declined: false,
  guests: replyGuests(party, [guest({ isPlusOne: true, firstName: "Sami" }), guest(), guest({ firstName: "Cherif" })]),
  headCount: 2,
  plusOneAllowed: true,
  adminUrl: "https://example.com/admin",
  ...overrides,
});

const progress: Progress = {
  parties: 120,
  invited: 100,
  received: 90,
  opened: 60,
  replied: 40,
  accepted: 33,
  declined: 7,
  reminded: 12,
};

const seats: EventSeats[] = [
  { event: "preWedding", seats: 0, coming: 0, notComing: 0, noAnswer: 0, plusOnesComing: 0 },
  { event: "wedding", seats: 200, coming: 70, notComing: 10, noAnswer: 120, plusOnesComing: 4 },
  { event: "brunch", seats: 80, coming: 20, notComing: 15, noAnswer: 45, plusOnesComing: 1 },
];

type Block = { type: string; text?: { text: string }; elements?: { text: string }[]; title?: string; chart?: Chart };
type Chart = {
  series: { name: string; data: { label: string; value: number }[] }[];
  axis_config: { categories: string[] };
};
const blocksOf = (message: ReturnType<typeof buildReplyMessage>) => message.blocks as Block[];
const allText = (message: ReturnType<typeof buildReplyMessage>) =>
  blocksOf(message)
    .flatMap((block) => [block.text?.text, ...(block.elements ?? []).map((element) => element.text)])
    .join("\n");

describe("progressOf", () => {
  it("counts each party once at every step it reached", () => {
    const result = progressOf([
      // Emailed, delivered, opened the link, said yes.
      {
        party: { ...party, respondedAt: 5 },
        guests: [guest(), guest({ firstName: "Cherif" })],
        sends: [send({ deliveredAt: 2 }), send({ kind: "receipt", deliveredAt: 6 })],
        visits: [{ at: 3, source: "email" }],
      },
      // Sent a WhatsApp Meta has not delivered, then a reminder.
      {
        party,
        guests: [],
        sends: [send({ channel: "whatsapp", status: "sent", to: "+44" }), send({ kind: "reminder", deliveredAt: 9 })],
        visits: [],
      },
      // The couple marked a hand-sent WhatsApp, and the sheet already said no.
      {
        party: { ...party, earlyDecline: true },
        guests: [],
        sends: [send({ channel: "whatsapp", status: "sent" })],
        visits: [],
      },
      // Never invited.
      { party, guests: [], sends: [], visits: [] },
    ]);

    expect(result).toEqual({
      parties: 4,
      invited: 3,
      received: 3,
      opened: 1,
      replied: 2,
      accepted: 1,
      declined: 1,
      reminded: 1,
    });
  });

  it("does not count a receipt as the invitation landing", () => {
    const result = progressOf([{ party, guests: [], sends: [send({ kind: "receipt", deliveredAt: 2 })], visits: [] }]);
    expect(result.received).toBe(0);
  });
});

describe("buildReplyMessage", () => {
  it("names everyone, plus one last, with the days they were asked to", () => {
    const text = allText(buildReplyMessage(summary(), progress, seats));
    expect(text).toContain("*Rae Haddad*\nWedding ✅   Brunch ❌");
    expect(text.indexOf("Cherif")).toBeLessThan(text.indexOf("Sami"));
    expect(text).toContain("*Sami Haddad* _(plus one)_");
    expect(text).not.toContain("Pre-wedding ✅");
    expect(text).toContain("2 of 2 named · bringing a plus one");
  });

  it("says whether this is a first reply, a change or a decline", () => {
    const header = (overrides: Partial<ReplySummary>) =>
      blocksOf(buildReplyMessage(summary(overrides), progress, seats))[0]?.text?.text;
    expect(header({})).toBe("🎉 Rae & Cherif replied");
    expect(header({ first: false })).toBe("✏️ Rae & Cherif changed their reply");
    expect(header({ declined: true, guests: [] })).toBe("💌 Rae & Cherif can't make it");
  });

  it("quotes the note and dietary needs, with Slack markup made harmless", () => {
    const text = allText(
      buildReplyMessage(
        summary({
          guestNote: "See you <there> & then\nlove R",
          guests: replyGuests(party, [guest({ dietaryNotes: "No nuts <!channel>" })]),
        }),
        progress,
        seats,
      ),
    );
    expect(text).toContain("> See you &lt;there&gt; &amp; then\n> love R");
    expect(text).toContain("🍽 No nuts &lt;!channel&gt;");
  });

  it("cuts a note or dietary need too long for Slack, never inside an escaped character", () => {
    const long = "&".repeat(5000);
    const sections = blocksOf(
      buildReplyMessage(
        summary({ guestNote: long, guests: replyGuests(party, [guest({ dietaryNotes: long })]) }),
        progress,
        seats,
      ),
    ).filter((block) => block.type === "section");
    expect(sections).toHaveLength(2);
    for (const section of sections) {
      const text = section.text?.text ?? "";
      expect(text.length).toBeLessThanOrEqual(3000);
      expect(text).toMatch(/&amp;…$/);
    }
  });

  it("draws the progress and the seats per event, leaving out events nobody is asked to", () => {
    const charts = blocksOf(buildReplyMessage(summary(), progress, seats)).filter(
      (block) => block.type === "data_visualization",
    );
    expect(charts.map((chart) => chart.title)).toEqual(["All 120 parties so far", "Seats by event"]);
    expect(charts[0]?.chart?.series[0]?.data.map((point) => point.value)).toEqual([100, 90, 60, 40, 33, 7, 12]);
    expect(charts[1]?.chart?.axis_config.categories).toEqual(["Wedding", "Brunch"]);
    expect(charts[1]?.chart?.series.map((series) => [series.name, series.data.map((point) => point.value)])).toEqual([
      ["Coming", [74, 21]],
      ["Not coming", [10, 15]],
      ["No answer", [120, 45]],
    ]);
  });

  it("stays inside Slack's chart limits", () => {
    const charts = blocksOf(buildReplyMessage(summary(), progress, seats)).filter(
      (block) => block.type === "data_visualization",
    );
    expect(charts.length).toBeLessThanOrEqual(2);
    for (const chart of charts) {
      expect(chart.title?.length).toBeLessThanOrEqual(50);
      for (const category of chart.chart?.axis_config.categories ?? []) expect(category.length).toBeLessThanOrEqual(20);
      for (const series of chart.chart?.series ?? []) {
        expect(series.name.length).toBeLessThanOrEqual(20);
        expect(series.data.map((point) => point.label)).toEqual(chart.chart?.axis_config.categories);
      }
    }
  });

  it("puts the headline and reply count in the notification text", () => {
    expect(buildReplyMessage(summary(), progress, seats).text).toBe(
      "Rae & Cherif replied · 40 of 120 parties have replied",
    );
  });
});
