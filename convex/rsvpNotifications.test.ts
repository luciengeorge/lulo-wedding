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
      { label: "Wedding", count: 1 },
      { label: "Brunch", count: 0 },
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
  expect(html).toContain('href="https://example.com/admin?tab=replied"');
  expect(html).not.toContain("on the guest list for");
  expect(html).not.toContain("/rsvp/");
  const text = await render(buildTemplate("rsvpAlert", props), { plainText: true });
  expect(text).toContain("Updated RSVP · 1 attending");
  expect(text).toContain("15 Jul 2027, 01:30 Beirut time");
  expect(text).toContain("Wedding · 1");
  expect(text).toContain("Brunch · 0");
});
