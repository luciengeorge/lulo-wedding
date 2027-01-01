import type { Page } from "@playwright/test";

import {
  ADMIN_EMAIL,
  ADMIN_STATE,
  backend,
  expect,
  holdToSend,
  invitedDetail,
  linkFromEmail,
  openAdmin,
  party,
  showLane,
  test,
  waitForEmail,
  waitForHydration,
} from "../fixtures";

test.use({ storageState: ADMIN_STATE });

/**
 * Invitations and reminders emailed from /admin, end to end on the throwaway
 * backend: the composer, the paced run, the captured emails, and the link in
 * each one moving its party along the pipeline. Nothing reaches Resend: the
 * backend captures every email instead.
 */

const AMAL = { token: "e2e-amal", email: "amal@example.com" };
const BASSAM = { token: "e2e-bassam", email: "bassam@example.com" };
const INVITE_SUBJECT = "You are invited: Laura & Lucien, 17 July 2027";
const REMINDER_SUBJECT = "A gentle reminder from Laura & Lucien";
/**
 * A phone's mail app: no cookies at all. A bare `browser.newContext()` would
 * inherit this file's signed-in admin, whose visits are never counted.
 */
const MAIL_APP = { storageState: { cookies: [], origins: [] } };
/** Long enough a run (about 12 seconds at 600 ms each) that Stop lands mid-run on a slow machine. */
const RUN = 20;

async function select(page: Page, name: string) {
  await page.getByRole("checkbox", { name: `Select ${name}` }).click();
}

async function openComposer(page: Page) {
  await page
    .getByRole("group", { name: "Selection" })
    .getByRole("button", { name: /^Review invitations? for \d+$/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /^Review invitations? for \d+ part(y|ies)$/ })).toBeVisible();
  return dialog;
}

async function openPreviews(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "See exactly what they'll get" }).click();
}

function previewFrame(page: Page) {
  return page.frameLocator('iframe[title="Email preview"]');
}

test.describe("emailing invitations", () => {
  test("previews per party, sends a test to the admin only, then sends each party its own link", async ({
    page,
    browser,
  }) => {
    await backend.seed([
      party({ token: AMAL.token, displayName: "Amal", surname: "Khalil", contactEmail: AMAL.email }),
      party({ token: BASSAM.token, displayName: "Bassam", surname: "Aoun", contactEmail: BASSAM.email }),
      party({ token: "e2e-chadi", displayName: "Chadi", surname: "Mrad" }),
    ]);
    // Amal's mother is asked to the brunch as well, so Amal's email lists it.
    await backend.seedGuests(AMAL.token, [
      {
        firstName: "Hoda",
        lastName: "Khalil",
        addedByCouple: true,
        invitedTo: { preWedding: false, wedding: true, brunch: true },
      },
    ]);

    await openAdmin(page);
    await page.getByRole("checkbox", { name: "Select all 3 matching parties" }).click();
    const dialog = await openComposer(page);

    const summary = dialog.getByRole("region", { name: "What will happen" });
    await expect(summary).toContainText("2By email");
    await expect(summary).toContainText("Skipped: no phone or emailChadi Mrad.");

    await openPreviews(page);
    const preview = previewFrame(page);
    await expect(preview.getByText("Dear Amal,")).toBeVisible();
    await expect(preview.getByText("Brunch")).toBeVisible();
    await expect(preview.getByText("Saturday 17 July 2027")).toBeVisible();
    await expect(dialog.getByText(INVITE_SUBJECT)).toBeVisible();

    await dialog.getByRole("combobox", { name: "Preview for" }).click();
    await page.getByRole("option", { name: "Bassam Aoun" }).click();
    await expect(preview.getByText("Dear Bassam,")).toBeVisible();
    await expect(preview.getByText("Brunch")).toHaveCount(0);

    // The test goes to the signed-in admin, not to Bassam, and is not a send.
    await dialog.getByRole("button", { name: "Send me a test" }).click();
    await expect(page.getByText(`Test sent to ${ADMIN_EMAIL}`)).toBeVisible();
    await expect.poll(async () => (await backend.latestEmail(ADMIN_EMAIL))?.subject).toBe(`[Test] ${INVITE_SUBJECT}`);
    const testCopy = await backend.latestEmail(ADMIN_EMAIL);
    expect(testCopy?.html).toContain("Dear Bassam,");
    expect(await backend.emailCount(BASSAM.email)).toBe(0);
    expect((await backend.activity(BASSAM.token)).sends).toHaveLength(0);

    // Opening the test copy does not count as Bassam seeing his invitation.
    const testLink = linkFromEmail(testCopy?.html ?? "", `/rsvp/${BASSAM.token}`);
    expect(new URL(testLink).searchParams.get("test")).toBe("1");
    const outsider = await browser.newContext(MAIL_APP);
    const phone = await outsider.newPage();
    await phone.goto(testLink);
    await waitForHydration(phone);
    await expect(phone.getByText("Welcome, Bassam")).toBeVisible();
    await phone.getByRole("link", { name: "RSVP", exact: true }).last().click();
    await expect(phone).toHaveURL(`/rsvp/${BASSAM.token}?test=1`);
    await expect(phone.getByRole("button", { name: /^SEND (OUR|MY) REPLY$/ })).toBeVisible();
    await phone.goto("/rsvp");
    await expect(phone).toHaveURL(/\/enter\?redirect=%2Frsvp$/);
    await outsider.close();
    expect((await backend.activity(BASSAM.token)).visits).toHaveLength(0);

    const sendButton = dialog.getByRole("button", { name: "Hold to send 2 invitations" });
    await sendButton.dblclick();
    await expect(sendButton).toBeEnabled();
    const alternative = dialog.getByRole("button", { name: "Can’t hold? Open confirmation" });
    await alternative.click();
    const confirmation = page.getByRole("dialog", { name: "Send 2 invitations?" });
    const cancel = confirmation.getByRole("button", { name: "Cancel" });
    await expect(cancel).toBeFocused();
    await cancel.click();
    await expect(alternative).toBeFocused();
    expect(await backend.emailCount(AMAL.email)).toBe(0);
    await holdToSend(dialog, "2 invitations");

    const progress = dialog.getByRole("region", { name: "Progress" });
    await expect(progress.getByRole("heading", { name: "All sent" })).toBeVisible();
    await expect(progress).toContainText("2 of 2 out");
    await expect(progress).toContainText("2 sent");

    const invite = await waitForEmail(AMAL.email);
    expect(invite.subject).toBe(INVITE_SUBJECT);
    expect(invite.template).toBe("invite");
    const [send] = (await backend.activity(AMAL.token)).sends;
    expect(send).toEqual(expect.objectContaining({ channel: "email", kind: "invite", to: AMAL.email }));
    const link = linkFromEmail(invite.html, `/rsvp/${AMAL.token}`);
    expect(new URL(link).searchParams.get("s")).toBe(send._id);
    expect((await waitForEmail(BASSAM.email)).html).toContain("Dear Bassam,");

    await page.waitForTimeout(1_500);
    expect(await backend.emailCount(AMAL.email)).toBe(1);
    expect(await backend.emailCount(BASSAM.email)).toBe(1);
    expect((await backend.activity("e2e-chadi")).sends).toHaveLength(0);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Sending now" })).toHaveCount(0);
    await openAdmin(page, "/admin/dashboard");
    await expect(page.getByRole("region", { name: "Recent sends" })).toContainText("Invitation to 2 parties");

    await openAdmin(page, "/admin?view=board");
    await expect(
      (await showLane(page, "Invited")).getByRole("button", { name: "Amal Khalil", exact: true }),
    ).toBeVisible();

    // Amal opens it from her mail app.
    const mail = await browser.newContext(MAIL_APP);
    const guest = await mail.newPage();
    await guest.goto(link);
    await waitForHydration(guest);
    await expect(guest).toHaveURL("/");
    await expect(guest.getByText("Welcome, Amal")).toBeVisible();
    await mail.close();

    await expect
      .poll(async () => (await backend.activity(AMAL.token)).visits)
      .toEqual([{ source: "email", sendId: send._id }]);
    await expect(
      (await showLane(page, "Seen")).getByRole("button", { name: "Amal Khalil", exact: true }),
    ).toBeVisible();
  });

  test("Stop sending cancels whatever has not gone yet", async ({ page }) => {
    const parties = Array.from({ length: RUN }, (_, index) =>
      party({
        token: `e2e-run-${index}`,
        displayName: `Guest${index}`,
        surname: "Run",
        contactEmail: `run${index}@example.com`,
      }),
    );
    await backend.seed(parties);

    await openAdmin(page);
    await page.getByRole("checkbox", { name: `Select all ${RUN} matching parties` }).click();
    const dialog = await openComposer(page);
    await holdToSend(dialog, `${RUN} invitations`);
    await dialog.getByRole("button", { name: "Stop sending" }).click();

    const progress = dialog.getByRole("region", { name: "Progress" });
    await expect(progress.getByRole("heading", { name: "Stopped" })).toBeVisible();

    // Long enough for every send of the run to have gone out had it not been stopped.
    await page.waitForTimeout(RUN * 600 + 1_500);
    const statuses = await Promise.all(
      parties.map(async (seeded) => (await backend.activity(seeded.token)).sends.map((send) => send.status)),
    );
    const flat = statuses.flat();
    expect(flat).toHaveLength(RUN);
    const cancelled = flat.filter((status) => status === "cancelled").length;
    expect(cancelled).toBeGreaterThan(0);
    expect(flat.filter((status) => status === "sent")).toHaveLength(RUN - cancelled);

    const captured = await Promise.all(parties.map((seeded) => backend.emailCount(seeded.contactEmail ?? "")));
    expect(captured.reduce((sum, count) => sum + count, 0)).toBe(RUN - cancelled);
    await expect(progress).toContainText(`Stopped: ${RUN - cancelled} sent · ${cancelled} not sent`);
    await expect(progress).not.toContainText("skipped at send time");
  });

  test("a reply landing mid-run skips that party, and says so apart from Stop", async ({ page }) => {
    const parties = Array.from({ length: RUN }, (_, index) =>
      party({
        token: `e2e-mid-${index}`,
        displayName: `Guest${index}`,
        surname: "Mid",
        contactEmail: `mid${index}@example.com`,
      }),
    );
    await backend.seed(parties);

    await openAdmin(page);
    await page.getByRole("checkbox", { name: `Select all ${RUN} matching parties` }).click();
    const dialog = await openComposer(page);
    await holdToSend(dialog, `${RUN} invitations`);
    const progress = dialog.getByRole("region", { name: "Progress" });
    await expect(progress.getByRole("heading", { name: `Sending ${RUN} invitations` })).toBeVisible();
    await expect(progress).toContainText("You can close this now.");
    // Once the run has started, the last in line replies (by WhatsApp, say). Its turn
    // comes about 12 s in, the same margin the Stop test needs on a slow runner.
    await backend.markReplied(`e2e-mid-${RUN - 1}`);

    await expect(progress.getByRole("heading", { name: "Finished" })).toBeVisible({ timeout: 40_000 });
    await expect(progress).toContainText(`${RUN - 1} sent · 1 skipped at send time`);
    await progress.locator("summary", { hasText: "1 skipped at send time" }).click();
    await expect(progress.getByText(`Guest${RUN - 1} Mid: Already replied`)).toBeVisible();
    expect(await backend.emailCount(`mid${RUN - 1}@example.com`)).toBe(0);
    expect((await backend.activity(`e2e-mid-${RUN - 1}`)).sends[0].status).toBe("cancelled");

    await page.keyboard.press("Escape");
    await openAdmin(page, "/admin/dashboard");
    const recent = page.getByRole("region", { name: "Recent sends" });
    await expect(recent).toContainText(`${RUN - 1} sent · 1 skipped at send time`);
    await expect(recent.getByTitle(`Guest${RUN - 1} Mid: Already replied`)).toBeVisible();
  });
});

test("leaves out an address that bounced before, and says so", async ({ page }) => {
  await backend.seed([
    party({ token: AMAL.token, displayName: "Amal", surname: "Khalil", contactEmail: AMAL.email }),
    party({ token: BASSAM.token, displayName: "Bassam", surname: "Aoun", contactEmail: BASSAM.email }),
  ]);
  await backend.seedSend({
    token: BASSAM.token,
    channel: "email",
    kind: "receipt",
    to: BASSAM.email,
    status: "bounced",
  });

  await openAdmin(page);
  await page.getByRole("checkbox", { name: "Select all 2 matching parties" }).click();
  const dialog = await openComposer(page);
  const summary = dialog.getByRole("region", { name: "What will happen" });
  await expect(summary).toContainText("1By email");
  await expect(summary).toContainText("Skipped: no phone, and their email bounced beforeBassam Aoun.");
});

test.describe("emailing reminders", () => {
  test("go only to invited parties who have not replied", async ({ page }) => {
    await backend.seed([
      party({ token: AMAL.token, displayName: "Amal", surname: "Khalil", contactEmail: AMAL.email }),
      party({
        token: BASSAM.token,
        displayName: "Bassam",
        surname: "Aoun",
        contactEmail: BASSAM.email,
        respondedAt: Date.now(),
      }),
      party({ token: "e2e-chadi", displayName: "Chadi", surname: "Mrad", contactEmail: "chadi@example.com" }),
    ]);
    await backend.seedSend({ token: AMAL.token, channel: "whatsapp", kind: "invite" });
    await backend.seedSend({ token: BASSAM.token, channel: "whatsapp", kind: "invite" });

    await openAdmin(page);
    await page.getByRole("checkbox", { name: "Select all 3 matching parties" }).click();
    const dialog = await openComposer(page);
    await dialog.getByRole("radio", { name: "Reminder" }).click();

    await expect(dialog.getByRole("heading", { name: "Review reminders for 3 parties" })).toBeVisible();
    const summary = dialog.getByRole("region", { name: "What will happen" });
    await expect(summary).toContainText("1By email");
    await expect(summary).toContainText("Skipped: already replied");
    await expect(summary).toContainText("Skipped: not invited yet");
    await openPreviews(page);
    await expect(previewFrame(page).getByText("A small nudge in case our invitation slipped past you.")).toBeVisible();

    await holdToSend(dialog, "1 reminder");
    await expect(
      dialog.getByRole("region", { name: "Progress" }).getByRole("heading", { name: "All sent" }),
    ).toBeVisible();

    const reminder = await waitForEmail(AMAL.email);
    expect(reminder.subject).toBe(REMINDER_SUBJECT);
    expect(reminder.template).toBe("reminder");
    const sent = (await backend.activity(AMAL.token)).sends.find((send) => send.kind === "reminder");
    const url = new URL(linkFromEmail(reminder.html, `/rsvp/${AMAL.token}`));
    expect(url.searchParams.get("s")).toBe(sent?._id);
    expect(url.searchParams.has("home")).toBe(false);
    expect(await backend.emailCount(BASSAM.email)).toBe(0);
    expect(await backend.emailCount("chadi@example.com")).toBe(0);

    // The reminder counts in the email numbers; it does not make Amal invited by email.
    await openAdmin(page, "/admin/dashboard");
    const detail = await invitedDetail(page);
    await expect(detail).toContainText("0 by email");
    await expect(detail).toContainText("Emails: 1 sent");
  });

  test("can be started from a lane of the pipeline", async ({ page }) => {
    await backend.seed([
      party({ token: AMAL.token, displayName: "Amal", surname: "Khalil", contactEmail: AMAL.email }),
      party({ token: "e2e-dana", displayName: "Dana", surname: "Saab" }),
    ]);
    await backend.seedSend({ token: AMAL.token, channel: "whatsapp", kind: "invite" });
    await backend.seedSend({ token: "e2e-dana", channel: "whatsapp", kind: "invite" });

    await openAdmin(page, "/admin?view=board");
    const lane = await showLane(page, "Invited");
    await lane.getByRole("button", { name: "Review reminders for the Invited lane" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: "Reminder" })).toBeChecked();
    const summary = dialog.getByRole("region", { name: "What will happen" });
    await expect(summary).toContainText("1By email");
    await expect(summary).toContainText("Skipped: no phone or emailDana Saab.");
  });
});

test.describe("the composer on a phone", () => {
  test("fits a 375px screen without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await backend.seed([
      party({ token: AMAL.token, displayName: "Amal", surname: "Khalil", contactEmail: AMAL.email }),
    ]);
    await openAdmin(page);
    await select(page, "Amal Khalil");
    const dialog = await openComposer(page);
    await expect(dialog.getByRole("button", { name: "Hold to send 1 invitation" })).toBeInViewport();

    await openPreviews(page);
    await expect(previewFrame(page).getByText("Dear Amal,")).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    const overflow = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
