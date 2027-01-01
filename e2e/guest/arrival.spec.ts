import { ADMIN_STATE, backend, enterAsGuest, expect, party, test, visit } from "../fixtures";
import { sendButton, expectReplyForm } from "../rsvp-form";

/**
 * A guest arriving on their own link, cold: no cookie, no memory of any
 * invitation. This is how every one of the ~400 households first lands, from
 * WhatsApp or an email.
 *
 * Each arrival also leaves a visit behind, which is the only read receipt
 * WhatsApp gives the couple. These assert the stored visit as well as the page.
 */

const TOKEN = "e2e-arrival";

test.describe("a party opening its own link", () => {
  test("a WhatsApp invitation opens the right homepage on a shared phone, then RSVP opens the form", async ({
    page,
  }) => {
    await backend.seed([party({ token: TOKEN }), party({ token: "e2e-other", displayName: "Lina", surname: "Saad" })]);
    const sendId = await backend.seedSend({ token: TOKEN, channel: "whatsapp", kind: "invite" });
    await visit(page, "/rsvp/e2e-other");
    await visit(page, `/rsvp/${TOKEN}?s=${sendId}&home=1`);

    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
    await expect(page.getByText("FARAYA · LEBANON")).toBeVisible();
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "whatsapp", sendId }]);

    await page.getByRole("link", { name: "RSVP", exact: true }).first().click();
    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
    await expectReplyForm(page);
  });

  test("both RSVP links stay with the displayed invitation when another tab opens a different one", async ({
    page,
  }) => {
    await backend.seed([party({ token: TOKEN }), party({ token: "e2e-other", displayName: "Lina", surname: "Saad" })]);
    const other = await page.context().newPage();
    await Promise.all([visit(page, `/rsvp/${TOKEN}?home=1`), visit(other, "/rsvp/e2e-other?home=1")]);
    await expect(page).toHaveURL("/");
    await expect(other).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
    await expect(other.getByText("Welcome, Lina")).toBeVisible();

    const links = page.getByRole("link", { name: "RSVP", exact: true });
    await expect(links).toHaveCount(2);
    await expect(links.last()).toHaveAttribute("href", `/rsvp/${TOKEN}?via=remembered`);
    await links.first().click();
    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await other.getByRole("link", { name: "RSVP", exact: true }).last().click();
    await expect(other).toHaveURL("/rsvp/e2e-other?via=remembered");
    await expect(other.getByText("Lina")).toBeVisible();
  });

  test("the invitation and its reply work without a guest cookie", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);
    const response = await page.goto(`/rsvp/${TOKEN}?home=1`);
    expect(response?.request().redirectedFrom()).toBeNull();
    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
    await page.context().clearCookies();
    await page.getByRole("link", { name: "RSVP", exact: true }).first().click();
    await expectReplyForm(page);
  });

  test("Not you removes the invitation from this tab's history", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);
    await visit(page, "/enter");
    await visit(page, `/rsvp/${TOKEN}?home=1`);
    await expect(page).toHaveURL("/");
    await page.getByRole("button", { name: "Not you?" }).click();
    await expect(page).toHaveURL("/enter");
    await page.goBack();
    await expect(page).toHaveURL("/enter");
    await expect(page.getByText("Welcome, Rae & Cherif")).toHaveCount(0);
  });

  test("a direct RSVP link still opens the reply form", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);

    await visit(page, `/rsvp/${TOKEN}`);

    await expect(page).toHaveURL(`/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    await expectReplyForm(page);
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "link" }]);

    // The link let them into the whole site, as themselves, not just this page.
    await visit(page, "/");
    await expect(page).toHaveURL("/");
    await expect(page.getByText("FARAYA · LEBANON")).toBeVisible();
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
  });

  /** A phone passed round the family: the last link opened is who the phone is now. */
  test("takes over a device that belonged to another party", async ({ page }) => {
    await backend.seed([party({ token: TOKEN }), party({ token: "e2e-other", displayName: "Lina", surname: "Saad" })]);

    await visit(page, "/rsvp/e2e-other");
    await expect(page.getByText("Lina")).toBeVisible();
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await visit(page, "/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
  });

  test("is not counted twice for a reload, but a different way in is its own visit", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);

    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    // The visit is recorded while the page loads on the server, so once the page
    // is up the row is either there or it is not; no waiting involved.
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "link" }]);

    // Coming back through /rsvp on the same device is a different signal.
    await visit(page, "/rsvp");
    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
    expect((await backend.activity(TOKEN)).visits.map((v) => v.source)).toEqual(["link", "remembered"]);
  });
});

test.describe("a party arriving from an email", () => {
  test("is credited to the email it came from", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);
    const sendId = await backend.seedSend({ token: TOKEN, channel: "email", kind: "invite", to: "rae@example.com" });

    await visit(page, `/rsvp/${TOKEN}?s=${sendId}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "email", sendId }]);
  });

  /**
   * `s` is on a URL anyone can edit. Another family's send id must not be joined
   * to this family's visit, and junk must not break the page.
   */
  test("ignores a send id that belongs to another party, or is not an id at all", async ({ page }) => {
    await backend.seed([party({ token: TOKEN }), party({ token: "e2e-other", displayName: "Lina", surname: "Saad" })]);
    const othersSend = await backend.seedSend({
      token: "e2e-other",
      channel: "email",
      kind: "invite",
      to: "l@example.com",
    });

    await visit(page, `/rsvp/${TOKEN}?s=${othersSend}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "email" }]);
    expect((await backend.activity("e2e-other")).visits).toEqual([]);

    await backend.reset();
    await backend.seed([party({ token: TOKEN })]);
    await visit(page, `/rsvp/${TOKEN}?s=not-a-real-id`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "email" }]);
  });
});

test.describe("a link that does not resolve", () => {
  /**
   * A dead token is not a credential, so it meets the name search like any other
   * stranger. Past it, the guest is told kindly, and led to their own invitation.
   */
  test("meets the name search, then a kind not-found page that leads to their own", async ({ page }) => {
    await backend.seed([party({ token: TOKEN })]);
    await visit(page, "/rsvp/not-a-real-token");
    await expect(page).toHaveURL(/\/enter\?redirect=%2Frsvp%2Fnot-a-real-token/);

    await enterAsGuest(page, "Rae Haddad");

    await expect(page).toHaveURL("/rsvp/not-a-real-token");
    await expect(page.getByText(/could not find that invitation/i)).toBeVisible();
    await expect(sendButton(page)).toHaveCount(0);

    await page.getByRole("link", { name: "FIND MY INVITATION" }).click();
    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
    await expectReplyForm(page);
  });
});

test.describe("the couple testing a link", () => {
  /** Laura and Lucien will open dozens of links to check them. None of that is a guest looking. */
  test("records no visit when the signed-in admin opens a party's link", async ({ browser }) => {
    await backend.seed([party({ token: TOKEN })]);

    const context = await browser.newContext({ storageState: ADMIN_STATE });
    const page = await context.newPage();
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
    await context.close();

    expect((await backend.activity(TOKEN)).visits).toEqual([]);
  });
});
