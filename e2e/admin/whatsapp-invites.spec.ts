import type { Locator, Page } from "@playwright/test";

import { ADMIN_STATE, backend, expect, openAdmin, party, showLane, test, waitForCards } from "../fixtures";

const ZONE = "Asia/Beirut";
test.use({ storageState: ADMIN_STATE, timezoneId: ZONE });

/**
 * Invitations on WhatsApp from /admin, end to end on the throwaway backend: the
 * composer, the paced run, the drawer's ticks and Send again. Nothing reaches
 * Meta: the backend captures every message instead. Every number is a made-up
 * +1 416 555 01xx one; 0150 and up belong to `fillWhatsAppWindow`.
 */

const DAY_AND_MARGIN_MS = 24 * 60 * 60 * 1000 + 5 * 60 * 1000;

/** Seeds parties and waits for their invitation cards, since a run refuses to start without them. */
async function seed(parties: Parameters<typeof backend.seed>[0]) {
  const created = await backend.seed(parties, { drawCards: true });
  await waitForCards();
  return created;
}

async function select(page: Page, name: string) {
  await page.getByRole("checkbox", { name: `Select ${name}` }).click();
}

async function openComposer(page: Page) {
  await page
    .getByRole("group", { name: "Selection" })
    .getByRole("button", { name: /^Send invitation to \d+$/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: /^Send (invitations|an invitation) to \d+ guests?$/ }),
  ).toBeVisible();
  await expect(dialog.getByRole("region", { name: "What will happen" })).toBeVisible();
  return dialog;
}

async function openPreviews(dialog: Locator) {
  await dialog.getByRole("button", { name: "See exactly what they'll get" }).click();
}

async function openTimeline(page: Page, lane: string, name: string) {
  await (await showLane(page, lane)).getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText(name, { exact: true })).toBeVisible();
  return sheet;
}

async function fitsWidth(locator: Locator) {
  return locator.evaluate((element) => element.scrollWidth <= element.clientWidth);
}

test.describe("inviting on WhatsApp", () => {
  test("shows who gets it, who is left out and why, and the message itself", async ({ page }) => {
    await seed([
      party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactPhone: "+14165550101, +14165550102" }),
      party({
        token: "e2e-bassam",
        displayName: "Bassam",
        surname: "Aoun",
        contactPhone: "+14165550103 / not a number",
      }),
    ]);

    await openAdmin(page);
    await select(page, "Amal Khalil");
    await select(page, "Bassam Aoun");
    const dialog = await openComposer(page);

    await expect(
      dialog.getByRole("radiogroup", { name: "Message" }).getByRole("radio", { name: "Invitation" }),
    ).toHaveAttribute("aria-checked", "true");
    const summary = dialog.getByRole("region", { name: "What will happen" });
    await expect(summary).toContainText(
      "2By WhatsAppEach gets their own card with their name on it. 3 numbers in all.",
    );
    await expect(summary).toContainText("All 3 go now.");
    await summary.getByText("By WhatsApp").click();
    await expect(summary.getByText("Number quality not known yet · up to 250 people a day")).toBeVisible();
    await expect(summary.getByText("+1 416 555 0101, +1 416 555 0102")).toBeVisible();
    await expect(summary.getByText("Left out: not a number")).toBeVisible();
    await expect(summary.getByText("Phone number could not be read")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Send 3 invitations" })).toBeEnabled();

    await openPreviews(dialog);
    await dialog.getByRole("combobox", { name: "Preview for" }).click();
    await page.getByRole("option", { name: "Amal Khalil" }).click();
    const bubble = dialog.getByRole("figure", { name: "WhatsApp message" });
    await expect(bubble).toContainText("Dear Amal,");
    await expect(bubble).toContainText("Reply to our invitation");
    await expect(bubble.getByRole("img", { name: "The invitation card" })).toBeVisible();

    await dialog.getByRole("combobox", { name: "Preview for" }).click();
    await page.getByRole("option", { name: "Bassam Aoun" }).click();
    await expect(bubble).toContainText("Dear Bassam,");
  });

  test("sends a test to a typed number only, and remembers the number", async ({ page }) => {
    await seed([party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactPhone: "+14165550101" })]);

    await openAdmin(page);
    await select(page, "Amal Khalil");
    let dialog = await openComposer(page);
    await openPreviews(dialog);
    await dialog.getByLabel("Test number").fill("+14165550109");
    await dialog.getByRole("button", { name: "Send test" }).click();
    await expect(page.getByText("Test sent to the number ending 0109")).toBeVisible();

    await expect.poll(async () => (await backend.latestWhatsApp("+14165550109"))?.button).toMatch(/\?test=1$/);
    expect((await backend.latestWhatsApp("+14165550109"))?.displayName).toBe("Amal");
    expect(await backend.whatsAppCount("+14165550101")).toBe(0);
    expect((await backend.activity("e2e-amal")).sends).toHaveLength(0);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    // On a phone the toast sits over the selection bar until it goes.
    await expect(page.getByText("Test sent to the number ending 0109")).toBeHidden({ timeout: 15_000 });
    dialog = await openComposer(page);
    await openPreviews(dialog);
    await expect(dialog.getByLabel("Test number")).toHaveValue("+14165550109");
  });

  test("reminds an invited party on WhatsApp, and leaves out one reminded in the last 7 days", async ({ page }) => {
    await seed([
      party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactPhone: "+14165550101" }),
      party({ token: "e2e-bassam", displayName: "Bassam", surname: "Aoun", contactPhone: "+14165550103" }),
    ]);
    for (const [token, to] of [
      ["e2e-amal", "+14165550101"],
      ["e2e-bassam", "+14165550103"],
    ]) {
      await backend.seedSend({ token, channel: "whatsapp", kind: "invite", to, status: "delivered" });
    }
    await backend.seedSend({ token: "e2e-bassam", channel: "email", kind: "reminder", status: "delivered" });

    await openAdmin(page);
    await select(page, "Amal Khalil");
    await select(page, "Bassam Aoun");
    const dialog = await openComposer(page);
    await dialog.getByRole("radiogroup", { name: "Message" }).getByRole("radio", { name: "Reminder" }).click();

    const summary = dialog.getByRole("region", { name: "What will happen" });
    await expect(summary).toContainText("1By WhatsApp");
    await expect(summary).toContainText("Skipped: reminded in the last 7 daysBassam Aoun.");
    await openPreviews(dialog);
    const bubble = dialog.getByRole("figure", { name: "WhatsApp message" });
    await expect(bubble).toContainText("a gentle nudge from Laura & Lucien");
    await expect(bubble.getByRole("img")).toHaveCount(0);

    await dialog.getByRole("button", { name: "Send 1 reminder" }).click();
    await expect(
      dialog.getByRole("region", { name: "Progress" }).getByRole("heading", { name: "All sent" }),
    ).toBeVisible({ timeout: 20_000 });
    expect(await backend.whatsAppCount("+14165550101")).toBe(1);
    expect(await backend.whatsAppCount("+14165550103")).toBe(0);
    expect((await backend.activity("e2e-amal")).sends).toContainEqual(
      expect.objectContaining({ channel: "whatsapp", kind: "reminder", to: "+14165550101" }),
    );
  });

  test("sends each number its own message, and the dashboard's recent sends say WhatsApp", async ({ page }) => {
    await seed([
      party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactPhone: "+14165550101, +14165550102" }),
      party({ token: "e2e-bassam", displayName: "Bassam", surname: "Aoun", contactPhone: "+14165550103" }),
    ]);

    await openAdmin(page);
    await select(page, "Amal Khalil");
    await select(page, "Bassam Aoun");
    const dialog = await openComposer(page);
    await expect(dialog.getByRole("region", { name: "What will happen" })).toContainText("All 3 go now.");
    await dialog.getByRole("button", { name: "Send 3 invitations" }).click();

    const progress = dialog.getByRole("region", { name: "Progress" });
    await expect(progress.getByRole("heading", { name: "All sent" })).toBeVisible({ timeout: 20_000 });
    for (const number of ["+14165550101", "+14165550102", "+14165550103"]) {
      expect(await backend.whatsAppCount(number)).toBe(1);
    }
    const [send] = (await backend.activity("e2e-bassam")).sends;
    expect(send).toEqual(expect.objectContaining({ channel: "whatsapp", kind: "invite", to: "+14165550103" }));
    expect((await backend.latestWhatsApp("+14165550103"))?.button).toBe(`e2e-bassam?s=${send._id}`);

    await page.keyboard.press("Escape");
    await openAdmin(page, "/admin/dashboard");
    await expect(page.getByRole("region", { name: "Recent sends" })).toContainText(
      "Invitation on WhatsApp to 3 numbers",
    );
  });

  test("past the daily limit, says when the rest go, and Stop cancels them", async ({ page }) => {
    const people = [
      { token: "e2e-chadi", displayName: "Chadi", surname: "Mrad", number: "+14165550111" },
      { token: "e2e-dina", displayName: "Dina", surname: "Saab", number: "+14165550112" },
      { token: "e2e-elie", displayName: "Elie", surname: "Nassar", number: "+14165550113" },
    ];
    await seed(people.map(({ number, ...rest }) => party({ ...rest, contactPhone: number })));
    // 238 reached a minute ago, against a cap of 240 (250 less the margin): two go now, the third a day later.
    const filledAt = Date.now() - 60_000;
    await backend.fillWhatsAppWindow(238, filledAt);
    const laterAt = new Date(filledAt + DAY_AND_MARGIN_MS).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: ZONE,
    });

    await openAdmin(page);
    for (const person of people) await select(page, `${person.displayName} ${person.surname}`);
    const dialog = await openComposer(page);
    await expect(dialog.getByRole("region", { name: "What will happen" })).toContainText(
      new RegExp(`2 go now\\. 1 goes (tomorrow|on \\w+) from ${laterAt}\\.`),
    );

    await dialog.getByRole("button", { name: "Send 3 invitations" }).click();
    const statuses = async () =>
      Promise.all(people.map(async (person) => (await backend.activity(person.token)).sends.map((s) => s.status)));
    await expect
      .poll(async () => (await statuses()).flat().sort(), { timeout: 20_000 })
      .toEqual(["queued", "sent", "sent"]);

    await dialog.getByRole("button", { name: "Stop sending" }).click();
    const progress = dialog.getByRole("region", { name: "Progress" });
    await expect(progress.getByRole("heading", { name: "Stopped" })).toBeVisible();
    const after = await statuses();
    expect(after.flat().sort()).toEqual(["cancelled", "sent", "sent"]);
    const stopped = people[after.findIndex((rows) => rows[0] === "cancelled")];
    expect(await backend.whatsAppCount(stopped.number)).toBe(0);

    await page.keyboard.press("Escape");
    await openAdmin(page, "/admin?view=board");
    const invited = await showLane(page, "Invited");
    for (const person of people.filter((person) => person !== stopped)) {
      await expect(
        invited.getByRole("button", { name: `${person.displayName} ${person.surname}`, exact: true }),
      ).toBeVisible();
    }
    const sheet = await openTimeline(page, "Not invited", `${stopped.displayName} ${stopped.surname}`);
    await expect(sheet.getByText(`Invitation on WhatsApp to +1 416 555 ${stopped.number.slice(-4)}`)).toBeVisible();
    await expect(sheet.getByText("Stopped before it was sent.")).toBeVisible();
  });

  test("the drawer ticks delivered, then read, as Meta reports them", async ({ page }) => {
    await seed([party({ token: "e2e-farah", displayName: "Farah", surname: "Haddad", contactPhone: "+14165550121" })]);
    const sentAt = Date.now() - 120_000;
    const sendId = await backend.seedSend({
      token: "e2e-farah",
      channel: "whatsapp",
      kind: "invite",
      to: "+14165550121",
      status: "sent",
      sentAt,
    });
    const status = (name: "delivered" | "read", at: number) => ({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  {
                    id: "wamid.e2e-farah",
                    status: name,
                    timestamp: String(Math.floor(at / 1000)),
                    biz_opaque_callback_data: sendId,
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    await openAdmin(page, "/admin?view=board");
    const sheet = await openTimeline(page, "Invited", "Farah Haddad");
    await expect(sheet.getByText("Invitation on WhatsApp to +1 416 555 0121")).toBeVisible();
    await expect(sheet.getByText("Sent", { exact: true })).toBeVisible();
    await expect(sheet.getByText(/^Delivered\b/)).toHaveCount(0);

    await backend.feedWhatsAppWebhook(status("delivered", sentAt + 30_000));
    await expect(sheet.getByText(/^Delivered\b/)).toBeVisible();
    await expect(sheet.getByText(/^Read\b/)).toHaveCount(0);

    await backend.feedWhatsAppWebhook(status("read", sentAt + 60_000));
    await expect(sheet.getByText(/^Read\b/)).toBeVisible();
  });

  test("a message that may not have gone can be sent again from the drawer", async ({ page }) => {
    await seed([party({ token: "e2e-ghada", displayName: "Ghada", surname: "Rizk", contactPhone: "+14165550131" })]);
    const sendId = await backend.seedSend({
      token: "e2e-ghada",
      channel: "whatsapp",
      kind: "invite",
      to: "+14165550131",
      status: "sent",
      sentAt: Date.now() - 120_000,
      uncertain: true,
    });

    await openAdmin(page, "/admin?view=board");
    const sheet = await openTimeline(page, "Invited", "Ghada Rizk");
    await expect(sheet.getByText("May not have gone")).toBeVisible();
    await sheet.getByRole("button", { name: "Send again" }).click();

    await expect.poll(() => backend.whatsAppCount("+14165550131")).toBe(1);
    expect((await backend.latestWhatsApp("+14165550131"))?.button).toBe(`e2e-ghada?s=${sendId}`);
    await expect(sheet.getByText("Sent", { exact: true })).toBeVisible();
    await expect(sheet.getByText("May not have gone")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Send again" })).toHaveCount(0);
  });

  test("with a card not drawn, Send is off until Draw cards draws it, and a test still goes", async ({ page }) => {
    await seed([party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactPhone: "+14165550101" })]);
    await backend.clearCard("e2e-amal");

    await openAdmin(page);
    await select(page, "Amal Khalil");
    const dialog = await openComposer(page);
    await expect(dialog.getByRole("note")).toContainText("1 card not ready");
    const send = dialog.getByRole("button", { name: "Send 1 invitation" });
    await expect(send).toBeDisabled();

    await openPreviews(dialog);
    await dialog.getByLabel("Test number").fill("+14165550109");
    await dialog.getByRole("button", { name: "Send test" }).click();
    await expect(page.getByText("Test sent to the number ending 0109")).toBeVisible();
    await expect.poll(() => backend.whatsAppCount("+14165550109")).toBe(1);

    await dialog.getByRole("button", { name: "Draw cards" }).click();
    await expect(send).toBeEnabled({ timeout: 20_000 });
    await expect(dialog.getByRole("button", { name: "Draw cards" })).toHaveCount(0);
  });
});

test.describe("on a 390 px phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the composer and the drawer fit without scrolling sideways", async ({ page }) => {
    await seed([
      party({
        token: "e2e-amal",
        displayName: "Amal",
        surname: "Khalil",
        contactPhone: "+14165550101, +14165550102 / not a number",
      }),
    ]);
    await backend.seedSend({
      token: "e2e-amal",
      channel: "whatsapp",
      kind: "invite",
      to: "+14165550101",
      status: "sent",
      sentAt: Date.now() - 120_000,
      uncertain: true,
    });

    await openAdmin(page);
    await select(page, "Amal Khalil");
    const dialog = await openComposer(page);
    await openPreviews(dialog);
    await expect(dialog.getByRole("figure", { name: "WhatsApp message" })).toBeVisible();
    await expect(dialog.getByLabel("Test number")).toBeVisible();
    expect(await fitsWidth(dialog)).toBe(true);
    expect(await fitsWidth(page.locator("html"))).toBe(true);

    await page.keyboard.press("Escape");
    await openAdmin(page, "/admin?view=board");
    const sheet = await openTimeline(page, "Invited", "Amal Khalil");
    await expect(sheet.getByRole("button", { name: "Send again" })).toBeVisible();
    expect(await fitsWidth(sheet)).toBe(true);
    expect(await fitsWidth(page.locator("html"))).toBe(true);
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;

function inbound(from: string, id: string, at: number, message: object) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              messages: [{ from, id, timestamp: String(Math.floor(at / 1000)), type: "text", ...message }],
            },
          },
        ],
      },
    ],
  };
}

const text = (body: string) => ({ type: "text", text: { body } });

/** A party we invited on WhatsApp, so its number is a known one. */
async function seedReached(token: string, displayName: string, number: string) {
  await backend.seed([party({ token, displayName, surname: "Haddad", contactPhone: number })]);
  await backend.seedSend({ token, channel: "whatsapp", kind: "invite", to: number, status: "delivered" });
}

async function openMessages(page: Page) {
  await openAdmin(page);
  await page.getByRole("link", { name: /^Messages/ }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
}

test.describe("the WhatsApp inbox", () => {
  test("a guest's message shows in the nav, the list and the conversation, and a reply goes back", async ({
    page,
    isMobile,
  }) => {
    await seedReached("e2e-rae", "Rae & Cherif", "+14165550123");
    await backend.feedWhatsAppWebhook(inbound("14165550123", "wamid.E2E1", Date.now(), text("See you there!")));

    await openAdmin(page);
    const badge = page.getByLabel("1 not seen yet", { exact: true });
    await expect(badge).toBeVisible();

    await page.getByRole("link", { name: /^Messages/ }).click();
    const list = page.getByRole("navigation", { name: "Conversations" });
    const row = list.getByRole("link").filter({ hasText: "Rae & Cherif" }).filter({ hasText: "See you there!" });
    await expect(row).toBeVisible();
    await row.click();

    await expect(page).toHaveURL(/\?c=/);
    const conversation = page.getByRole("region", { name: "Conversation" });
    await expect(conversation.getByRole("heading", { name: "Rae & Cherif", exact: true })).toBeVisible();
    await expect(conversation.getByText("See you there!", { exact: true })).toBeVisible();
    await expect(badge).toHaveCount(0);

    const box = conversation.getByRole("textbox", { name: "Your reply" });
    await box.fill("Lovely,");
    await box.press(isMobile ? "Enter" : "ControlOrMeta+Enter");
    await box.pressSequentially("thank you");
    await expect(box).toHaveValue("Lovely,\nthank you");
    if (isMobile) await conversation.getByRole("button", { name: "Send" }).click();
    else await box.press("Enter");
    await expect(conversation.getByText("Lovely, thank you", { exact: true })).toBeVisible();
    await expect(box).toHaveValue("");
    await expect(conversation.getByText("Sent", { exact: true })).toBeVisible();

    await openAdmin(page, "/admin?view=board");
    const sheet = await openTimeline(page, "Invited", "Rae & Cherif Haddad");
    await expect(sheet.getByRole("heading", { name: "WhatsApp with +1 416 555 0123" })).toBeVisible();
    await expect(sheet.getByText("See you there!", { exact: true })).toBeVisible();
    await expect(sheet.getByText("Lovely, thank you", { exact: true })).toBeVisible();
  });

  test("two days after their last message, there is no reply box", async ({ page }) => {
    await seedReached("e2e-dee", "Dee & Omar", "+16475550145");
    await backend.feedWhatsAppWebhook(inbound("16475550145", "wamid.E2E2", Date.now() - 2 * DAY_MS, text("Old news")));

    await openMessages(page);
    await page
      .getByRole("navigation", { name: "Conversations" })
      .getByRole("link")
      .filter({ hasText: "Dee & Omar" })
      .click();

    const conversation = page.getByRole("region", { name: "Conversation" });
    await expect(
      conversation.getByText(
        "They last wrote 2 days ago. WhatsApp only lets us reply within 24 hours of their last message.",
      ),
    ).toBeVisible();
    await expect(conversation.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
    await expect(conversation.getByRole("textbox")).toHaveCount(0);
  });

  test("a number we never messaged shows as its number", async ({ page }) => {
    await backend.feedWhatsAppWebhook(inbound("19055550167", "wamid.E2E3", Date.now(), text("Who is this?")));

    await openMessages(page);
    const row = page.getByRole("navigation", { name: "Conversations" }).getByRole("link");
    await expect(row).toContainText("+1 905 555 0167");
    await expect(row).toContainText("Who is this?");
  });

  test("a photo shows once its copy is stored", async ({ page }) => {
    await seedReached("e2e-sam", "Sam & Noor", "+14165550188");
    await backend.feedWhatsAppWebhook(
      inbound("14165550188", "wamid.E2E4", Date.now(), { type: "image", image: { id: "media-1", caption: "Us" } }),
    );

    await openMessages(page);
    await page
      .getByRole("navigation", { name: "Conversations" })
      .getByRole("link")
      .filter({ hasText: "Sam & Noor" })
      .click();
    await expect(page).toHaveURL(/\?c=/);
    const key = new URL(page.url()).searchParams.get("c");
    expect(key).toBeTruthy();

    await backend.storeTestMedia(key!);
    await expect(page.getByRole("img", { name: "Photo" })).toBeVisible();
  });
});
