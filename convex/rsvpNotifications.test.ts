/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { render } from "react-email";
import { afterEach, expect, it, vi } from "vitest";

import { internal } from "./_generated/api";
import { buildTemplate } from "./email/send";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

afterEach(() => vi.unstubAllEnvs());

it("links the planning team to admin replies without guest links or guest footer copy", async () => {
  vi.stubEnv("SITE_URL", "https://example.com/");
  vi.stubEnv("E2E_CAPTURE_EMAILS", "1");
  const t = convexTest(schema, modules);
  const props = {
    title: "Updated RSVP · 1 attending",
    displayName: "Alex & Jamie",
    submittedAt: Date.UTC(2027, 6, 14, 22, 30),
    events: [
      { label: "Wedding", names: ["Alex Taylor"] },
      { label: "Brunch", names: [] },
    ],
  };
  await t.action(internal.email.send.sendEmail, {
    to: "team@example.com",
    subject: props.title,
    template: "rsvpAlert",
    props,
  });
  const captured = await t.run((ctx) => ctx.db.query("capturedEmails").unique());
  expect(captured).toMatchObject({ to: "team@example.com", template: "rsvpAlert" });
  const html = captured!.html;
  expect(html).toContain("Alex &amp; Jamie");
  expect(html).toContain("Alex Taylor");
  expect(html).toContain('href="https://example.com/admin?tab=replied"');
  expect(html).not.toContain("on the guest list for");
  expect(html).not.toContain("/rsvp/");
  const text = await render(buildTemplate("rsvpAlert", props), { plainText: true });
  expect(text).toContain("Updated RSVP · 1 attending");
  expect(text).toContain("15 Jul 2027, 01:30 Beirut time");
  expect(text).toContain("Wedding · 1");
  expect(text).toContain("Brunch · 0");
  expect(text).toContain("No one attending");
});

it("shows party totals separately from the names in this reply", async () => {
  const props = {
    title: "New RSVP · 2 attending",
    displayName: "Alex & Jamie",
    submittedAt: 0,
    events: [{ label: "Wedding", names: ["Alex Taylor", "Jamie Morgan"] }],
    overview: { total: 12, replied: 7, declined: 2, waiting: 3, problems: 1, needInviting: 1 },
  };
  const text = await render(buildTemplate("rsvpAlert", props), { plainText: true });
  expect(text).toContain("Wedding · 2");
  expect(text).toContain("Alex Taylor, Jamie Morgan");
  expect(text).toContain("7 of 12 parties replied");
  expect(text).toMatch(/Attending\s+5/);
  expect(text).toMatch(/Declined\s+2/);
  expect(text).toMatch(/Waiting for a reply\s+3/);
  expect(text).toMatch(/Delivery problems\s+1/);
  expect(text).toMatch(/Still to invite\s+1/);
});
