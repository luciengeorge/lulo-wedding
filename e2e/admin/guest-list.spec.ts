import {
  ADMIN_STATE,
  backend,
  expect,
  guestEntry,
  openAdmin,
  pageMenu,
  party,
  rowMenu,
  selectionMenu,
  test,
  visit,
} from "../fixtures";

test.use({ storageState: ADMIN_STATE });

/**
 * What the guest list says about a party's reply and its invite, where the
 * sheet and the site disagree or the couple have left something unset.
 */

test.describe("the guest list", () => {
  test("shows an online reply over the sheet's early decline", async ({ page }) => {
    await backend.seed([
      party({
        token: "e2e-chadi",
        displayName: "Chadi",
        surname: "Mrad",
        earlyDecline: true,
        respondedAt: Date.now() - 60_000,
      }),
      party({ token: "e2e-dalia", displayName: "Dalia", surname: "Saab", earlyDecline: true, headCount: 3 }),
    ]);
    await backend.seedGuests("e2e-chadi", [{ firstName: "Chadi", lastName: "Mrad", wedding: "yes" }]);
    await openAdmin(page);

    await expect(guestEntry(page, "Chadi")).toContainText("1 coming, 1 not yet said");
    await expect(guestEntry(page, "Dalia")).toContainText("Said no on the sheet");

    await openAdmin(page, "/admin/dashboard");
    const declinedEarly = page.getByText("Declined early", { exact: true }).locator("..");
    await expect(declinedEarly).toContainText("1");
    await expect(declinedEarly).toContainText("parties · 3 guests");
  });

  test("flags a party invited to no events before its link goes out", async ({ page }) => {
    await backend.seed([
      party({ token: "e2e-nadim", displayName: "Nadim", surname: "Aoun", invitedToWedding: false }),
      party({ token: "e2e-rania", displayName: "Rania", surname: "Aoun" }),
    ]);
    await openAdmin(page);

    await expect(guestEntry(page, "Nadim")).toContainText("No events");
    await expect(guestEntry(page, "Rania")).not.toContainText("No events");
    await expect(guestEntry(page, "Rania")).toContainText("Wedding");
  });

  test("previews the home page as a party sees it", async ({ page }) => {
    await backend.seed([
      party({ token: "e2e-preview", displayName: "Hala", surname: "Nassar", invitedToBrunch: true }),
    ]);
    // The couple are not a party, so no name search stands in front of the preview.
    await openAdmin(page);

    const preview = await rowMenu(page, "Hala", "Preview");
    await expect(preview).toHaveAttribute("target", "_blank");
    await visit(page, (await preview.getAttribute("href"))!);

    await expect(page.getByText("Viewing as Hala")).toBeVisible();
    const schedule = page.getByRole("region", { name: "The weekend" });
    await expect(schedule.getByRole("heading", { name: /Brunch/ })).toBeVisible();
    await expect(schedule.getByRole("heading", { name: /Pre-wedding/ })).toHaveCount(0);

    await expect(page.getByText(/^Welcome,/)).toHaveCount(0);
    expect((await backend.activity("e2e-preview")).visits).toEqual([]);

    // The hero's story is set up once, for the page it arrives with, so the couple's own page has to be a new one.
    await page.locator(".lulo-story").evaluate((story) => story.setAttribute("data-was", "preview"));
    await page.getByRole("link", { name: "EXIT" }).click();
    await expect(page.getByText("Viewing as")).toHaveCount(0);
    await expect(page.locator(".lulo-story")).toHaveCount(1);
    await expect(page.locator(".lulo-story[data-was]")).toHaveCount(0);
  });

  test("opens the home page without being asked for a name, with every event", async ({ page }) => {
    await visit(page, "/");

    await expect(page).toHaveURL("/");
    await expect(page.getByText("FARAYA · LEBANON")).toBeVisible();
    await expect(page.getByText(/^Welcome,/)).toHaveCount(0);
    const schedule = page.getByRole("region", { name: "The weekend" });
    for (const event of [/Pre-wedding/, /The wedding/, /Brunch/]) {
      await expect(schedule.getByRole("heading", { name: event })).toBeVisible();
    }
  });

  test("still sees every event after opening a party's link on the same device", async ({ page }) => {
    await backend.seed([party({ token: "e2e-admin-link", displayName: "Hala", invitedToBrunch: false })]);
    await visit(page, "/rsvp/e2e-admin-link");
    await visit(page, "/");

    await expect(page.getByText(/^Welcome,/)).toHaveCount(0);
    const schedule = page.getByRole("region", { name: "The weekend" });
    await expect(schedule.getByRole("heading", { name: /Pre-wedding/ })).toBeVisible();
    await expect(schedule.getByRole("heading", { name: /Brunch/ })).toBeVisible();
  });
});

test.describe("the guest list's controls", () => {
  test.beforeEach(async () => {
    await backend.seed([
      party({ token: "e2e-amal", displayName: "Amal", surname: "Khalil", contactEmail: "amal@example.com" }),
      party({ token: "e2e-bassam", displayName: "Bassam", surname: "Aoun", contactEmail: "bassam@example.com" }),
      party({ token: "e2e-chadi", displayName: "Chadi", surname: "Mrad", contactEmail: "chadi@example.com" }),
    ]);
    await backend.seedSend({
      token: "e2e-chadi",
      channel: "email",
      kind: "invite",
      to: "chadi@example.com",
      status: "delivered",
    });
  });

  test("a tab's button opens the composer for the same guests the tab counts", async ({ page }) => {
    await openAdmin(page);

    await page.getByRole("tab", { name: /^Need inviting 2\b/ }).click();
    await expect(page).toHaveURL(/[?&]tab=needInviting/);
    await expect(page.getByText("Showing 2 of 3")).toBeVisible();
    await expect(guestEntry(page, "Chadi")).toHaveCount(0);
    await page.getByRole("button", { name: "Review invitations for 2" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Review invitations for 2 parties" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hold to send 2 invitations" })).toBeEnabled();
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: /^Waiting for a reply 1\b/ }).click();
    await page.getByRole("button", { name: "Review reminder for 1" }).click();
    await expect(dialog.getByRole("heading", { name: "Review reminder for 1 party" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hold to send 1 reminder" })).toBeEnabled();

    // A refresh keeps the tab.
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByRole("tab", { name: /^Waiting for a reply/ })).toHaveAttribute("aria-selected", "true");
  });

  test("the selection bar opens a review for the ticked guests, and its menu reaches Delete", async ({ page }) => {
    await openAdmin(page);

    await page.getByRole("checkbox", { name: "Select Amal Khalil" }).click();
    await page.getByRole("checkbox", { name: "Select Bassam Aoun" }).click();
    const bar = page.getByRole("group", { name: "Selection" });
    await expect(bar).toContainText("2 selected");
    await bar.getByRole("button", { name: "Review invitations for 2" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Review invitations for 2 parties" })).toBeVisible();
    await page.keyboard.press("Escape");

    await selectionMenu(page, "Delete…");
    await expect(dialog.getByRole("heading", { name: "Delete 2 parties?" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await bar.getByRole("button", { name: "Clear selection" }).click();
    await expect(bar).toHaveCount(0);
  });

  test("the page menu reaches Import, Export and the board", async ({ page }) => {
    await openAdmin(page);

    await pageMenu(page, "Import CSV");
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Import the guest sheet" })).toBeVisible();
    await page.keyboard.press("Escape");

    const download = page.waitForEvent("download");
    await pageMenu(page, "Export CSV");
    expect((await download).suggestedFilename()).toMatch(/\.csv$/);

    await pageMenu(page, "Board view");
    await expect(page).toHaveURL(/[?&]view=board/);
    await expect(page.getByRole("region", { name: "Pipeline board" })).toBeVisible();
    await pageMenu(page, "Table view");
    await expect(page.getByRole("tab", { name: /^Everyone 3\b/ })).toBeVisible();
  });

  test("the full tour visits the live controls and restores the list", async ({ page }) => {
    await openAdmin(page);
    const selected = page.getByRole("checkbox", { name: "Select Amal Khalil" });
    await selected.click();
    const search = page.getByRole("searchbox", { name: "Search by name" });
    await search.fill("a");
    await page.getByRole("button", { name: "Take a tour" }).click();
    await page.getByRole("menuitem", { name: /^Full tour/ }).click();
    const card = page.getByRole("dialog");
    const targets = [
      "navigation",
      "add",
      "search",
      "tab-needInviting",
      "action",
      "review-invite",
      "select",
      "progress",
      "review-reminder",
      "tab-problems",
      "hint",
      "hint",
      "funnel",
      "seats",
      "inbox",
    ];
    for (const [index, target] of targets.entries()) {
      await expect(card).toContainText(`Step ${index + 1} of 15.`);
      const control = page.locator(`[data-tour="${target}"]`).first();
      await expect(control).toBeInViewport();
      await expect(card).toBeInViewport({ ratio: 0.99 });
      await expect(async () => {
        const anchor = (await control.boundingBox())!;
        const box = (await card.boundingBox())!;
        expect(box.y + box.height <= anchor.y || box.y >= anchor.y + anchor.height).toBe(true);
      }).toPass({ timeout: 5000 });
      if (target === "review-invite") {
        await expect(control).toHaveText("Review invitations for 2");
        await expect(card).toContainText("Review invitations for 2");
      }
      if (target === "review-reminder") await expect(control).toHaveText("Review reminder for 1");
      if (target === "inbox") await expect(page).toHaveURL(/\/admin\/messages$/);
      await card.getByRole("button", { name: target === "inbox" ? "Finish" : "Next" }).click();
    }
    await expect(card).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /^Everyone/ })).toHaveAttribute("aria-selected", "true");
    await expect(search).toHaveValue("a");
    await expect(selected).toBeChecked();
    await expect(page.getByRole("group", { name: "Selection" })).toContainText("1 selected");
  });

  test("browser Back exits the tour and leaves selection working on the previous tab", async ({ page }) => {
    await openAdmin(page);
    const waiting = page.getByRole("tab", { name: /^Waiting for a reply/ });
    await waiting.click();
    await expect(waiting).toHaveAttribute("aria-selected", "true");
    const everyone = page.getByRole("tab", { name: /^Everyone/ });
    await everyone.click();
    await expect(everyone).toHaveAttribute("aria-selected", "true");
    await page.getByRole("button", { name: "Take a tour" }).click();
    await page.getByRole("menuitem", { name: /^Full tour/ }).click();
    await expect(page.getByRole("dialog")).toContainText("Welcome to your guest list");
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(waiting).toHaveAttribute("aria-selected", "true");
    const selected = page.getByRole("checkbox", { name: "Select Chadi Mrad" });
    await selected.click();
    await expect(selected).toBeChecked();
    await expect(page.getByRole("group", { name: "Selection" })).toContainText("1 selected");
  });

  test("a short tour resumes on the filtered invitation button without sending", async ({ page }) => {
    await openAdmin(page);
    await page.getByRole("tab", { name: /^Need inviting/ }).click();
    await page.getByRole("searchbox", { name: "Search by name" }).fill("Amal");
    const launch = page.getByRole("button", { name: "Take a tour" });
    await launch.click();
    await page.getByRole("menuitem", { name: /^Need inviting/ }).click();
    const card = page.getByRole("dialog");
    await card.getByRole("button", { name: "Next" }).click();
    await card.getByRole("button", { name: "Next" }).click();
    await card.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Review invitation for 1" })).toBeVisible();
    await page.reload();
    await launch.click();
    await page.getByRole("menuitem", { name: /Resume · Need inviting/ }).click();
    await expect(card).toContainText("every party matching your filters");
    await expect(card).toContainText("3 of 5");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Review invitations for 2" })).toBeVisible();
  });

  test("the colour key explains every status", async ({ page }) => {
    await openAdmin(page);
    await page.getByRole("button", { name: "What do these colours mean?" }).click();
    const key = page.getByRole("dialog", { name: "What each status means" });
    for (const label of [
      "Arrived, not read yet",
      "Read it, no reply yet",
      "Not sent yet",
      "Couldn't send on WhatsApp",
    ]) {
      await expect(key.getByText(label, { exact: true })).toBeVisible();
    }
  });
});
