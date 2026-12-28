import {
  backend,
  enterAsGuest,
  expect,
  GUEST_PASSWORD,
  party,
  searchName,
  searchResults,
  STRANGER,
  test,
  visit,
} from "../fixtures";

/**
 * Getting in. A guest either follows their own link (arrival.spec.ts), or types
 * their name and the shared password on /enter, and picks their party.
 * Nothing on the guest side is reachable before one of those, the save-the-date
 * included.
 *
 * These specs start on a device already past the password (e2e/guest.setup.ts),
 * apart from the block about the password itself. How the search matches names
 * is lookup.spec.ts; this is what getting in does.
 */

const TOKEN = "e2e-gate";

test.beforeEach(() => backend.seed([party({ token: TOKEN, displayName: "Rae & Cherif", surname: "Haddad" })]));

const PASSWORD_LABEL = "Password from your invitation";
/** The name field, whether it is asked for alone ("Please enter your…") or beside the password. */
const NAME_LABEL = "first and last name";

test.describe("a device that has never been here", () => {
  test.use(STRANGER);

  test("is asked for its name and the password in one form, and lands on its own home page", async ({ page }) => {
    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);
    await expect(page.getByRole("heading", { name: "Laura & Lucien", level: 1 })).toBeVisible();
    await expect(page.getByLabel(NAME_LABEL)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toBeVisible();

    await searchName(page, "Rae Haddad", GUEST_PASSWORD);
    await searchResults(page).getByRole("button", { name: "Rae & Cherif" }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
  });

  test("types the password as dots, not as words anyone beside them can read", async ({ page }) => {
    await visit(page, "/enter");
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveAttribute("type", "password");
  });

  test("goes from the name to the password on return, the way a phone's keyboard offers", async ({ page }) => {
    await visit(page, "/enter");
    await page.getByLabel(NAME_LABEL).fill("Rae Haddad");
    await page.getByLabel(NAME_LABEL).press("Enter");

    await expect(page.getByLabel(PASSWORD_LABEL)).toBeFocused();
    await expect(page.getByRole("status")).toBeEmpty();
  });

  test("is let in with capitals and spaces it did not mean", async ({ page }) => {
    await visit(page, "/enter");
    await searchName(page, "Rae Haddad", `  ${GUEST_PASSWORD.toUpperCase()} `);
    await expect(page.getByText("Is this you?")).toBeVisible();
  });

  test("is told when the password is wrong, and who to ask, and is shown nobody", async ({ page }) => {
    await visit(page, "/enter");
    await searchName(page, "Rae Haddad", "not-the-password");

    await expect(page.getByRole("status")).toHaveText(
      "That password does not match. Please check your invitation, or ask Laura or Lucien.",
    );
    // The name is still there to send again.
    await expect(page.getByLabel(NAME_LABEL)).toHaveValue("Rae Haddad");

    // And the right one still works after a wrong one.
    await searchName(page, "Rae Haddad", GUEST_PASSWORD);
    await expect(page.getByText("Is this you?")).toBeVisible();
  });

  test("types the password once, not with every search, and not on every visit", async ({ page }) => {
    await visit(page, "/enter");
    await searchName(page, "Zeina Nobody", GUEST_PASSWORD);
    await expect(page.getByText(/We couldn't find that name\./)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveCount(0);

    await searchName(page, "Rae Haddad");
    await expect(page.getByText("Is this you?")).toBeVisible();

    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);
    await expect(page.getByLabel(NAME_LABEL)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveCount(0);
  });

  test("is told to take a break after too many tries, even with the right password", async ({ page }) => {
    await backend.exhaustGuestGate();
    await visit(page, "/enter");
    await searchName(page, "Rae Haddad", GUEST_PASSWORD);

    await expect(page.getByRole("status")).toHaveText(
      /^That is a lot of tries\. .* try again in (?:a minute|\d+ minutes)\.$/,
    );
    await expect(page.getByLabel(PASSWORD_LABEL)).toBeVisible();
  });

  test("keeps the page it asked for through the password and the search", async ({ page }) => {
    await visit(page, "/rsvp");
    await expect(page).toHaveURL(/\/enter\?redirect=%2Frsvp$/);

    await searchName(page, "Rae Haddad", GUEST_PASSWORD);
    await searchResults(page).getByRole("button", { name: "Rae & Cherif" }).click();

    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
  });

  /** The link is the better credential: every guest knows the password, one party holds the link. */
  test('with its own link is never asked for the password, not even after "Not you?"', async ({ page }) => {
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await visit(page, "/");
    await page.getByRole("button", { name: "Not you?" }).click();

    await expect(page).toHaveURL(/\/enter$/);
    await expect(page.getByLabel(NAME_LABEL)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveCount(0);
  });

  test("whose party was deleted after it opened its link is asked for a name, not the password", async ({ page }) => {
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await backend.reset();
    await backend.seed([party({ token: "e2e-gate-new", displayName: "Rae & Cherif", surname: "Haddad" })]);

    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);
    await expect(page.getByLabel(NAME_LABEL)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveCount(0);
  });

  /** Straight to /enter, so the dead party is found and the password decided in one request. */
  test("whose party was deleted is asked for a name on /enter itself, not the password", async ({ page }) => {
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await backend.reset();

    await visit(page, "/enter");
    await expect(page.getByLabel(NAME_LABEL)).toBeVisible();
    await expect(page.getByLabel(PASSWORD_LABEL)).toHaveCount(0);
  });
});

/**
 * The page asks a new device for the password along with its name, but the search
 * is a request like any other. It has to refuse a device that never gave one.
 */
test.describe("a name search sent by a device that never typed the password", () => {
  test("finds nobody", async ({ page, browser }) => {
    await visit(page, "/enter");
    const sent = page.waitForRequest(
      (request) => request.method() === "POST" && (request.postData() ?? "").includes("Rae Haddad"),
    );
    await searchName(page, "Rae Haddad");
    const search = await sent;
    await expect(page.getByText("Is this you?")).toBeVisible();

    const stranger = await browser.newContext(STRANGER);
    const headers = Object.fromEntries(
      Object.entries(await search.allHeaders()).filter(
        ([name]) => !name.startsWith(":") && !["cookie", "content-length", "host"].includes(name),
      ),
    );
    const answer = await stranger.request.post(search.url(), { headers, data: search.postDataBuffer()! });
    const body = await answer.text();
    await stranger.close();

    expect(body).toContain("locked");
    expect(body).not.toContain("Rae & Cherif");
  });
});

test.describe("a guest this device does not know", () => {
  test("is sent to the name search, and lands on their own home page once they pick themselves", async ({ page }) => {
    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);

    await searchName(page, "Rae Haddad");
    await expect(page.getByText("Is this you?")).toBeVisible();
    await page.getByRole("button", { name: "Rae & Cherif", exact: true }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
    await expect(page.getByText("FARAYA · LEBANON")).toBeVisible();
    expect((await backend.activity(TOKEN)).visits).toEqual([{ source: "lookup" }]);
  });

  test("never receives a party's link from the search, only its name", async ({ page }) => {
    const bodies: string[] = [];
    page.on("response", async (response) => {
      if (response.request().method() === "POST") bodies.push(await response.text().catch(() => ""));
    });

    await visit(page, "/enter");
    await searchName(page, "Rae Haddad");
    await expect(page.getByText("Is this you?")).toBeVisible();

    expect(bodies.join("\n")).toContain("Rae & Cherif");
    expect(bodies.join("\n")).not.toContain(TOKEN);
    expect(await page.content()).not.toContain(TOKEN);
  });

  test("picking from an older search in another tab lets nobody in as the wrong party", async ({ page }) => {
    await backend.seed([party({ token: "e2e-gate-other", displayName: "Hala", surname: "Nassar" })]);
    const other = await page.context().newPage();

    await visit(page, "/enter");
    await searchName(page, "Rae Haddad");
    await expect(page.getByText("Is this you?")).toBeVisible();

    await visit(other, "/enter");
    await searchName(other, "Hala Nassar");
    await expect(other.getByText("Is this you?")).toBeVisible();

    await page.getByRole("button", { name: "Rae & Cherif", exact: true }).click();
    await expect(page.getByText("Please search for your name again.")).toBeVisible();
    await expect(page).toHaveURL(/\/enter$/);
    expect((await backend.activity("e2e-gate-other")).visits).toEqual([]);
  });

  test("is told kindly when the name is not on the list, and who to ask", async ({ page }) => {
    await visit(page, "/enter");
    await searchName(page, "Zeina Nobody");

    await expect(
      page.getByText("We couldn't find that name. Try another spelling, or the name of someone you are coming with."),
    ).toBeVisible();
    await expect(page.getByText("Can't find your name? Send Laura or Lucien a message.")).toBeVisible();
    await expect(page).toHaveURL(/\/enter$/);
  });

  test("is asked for a first and last name when they type one word", async ({ page }) => {
    await visit(page, "/enter");
    await searchName(page, "Rae");

    await expect(page.getByText("Try your first and last name together.")).toBeVisible();
    await expect(page.getByText("Can't find your name? Send Laura or Lucien a message.")).toBeVisible();
  });

  test("is not told who to message before they have searched", async ({ page }) => {
    await visit(page, "/enter");
    await expect(page.getByText(/Can't find your name/)).toHaveCount(0);
  });

  test("opening a test copy of an invitation does not make this device that party", async ({ page }) => {
    await visit(page, `/rsvp/${TOKEN}?test=1`);
    await expect(page.getByRole("button", { name: "SEND OUR REPLY" })).toBeVisible();

    await visit(page, "/rsvp");
    await expect(page).toHaveURL(/\/enter\?redirect=%2Frsvp$/);
    expect((await backend.activity(TOKEN)).visits).toEqual([]);
  });
});

test.describe("a guest this device knows", () => {
  test("is kept in, and never sees the search again", async ({ page }) => {
    await visit(page, "/enter");
    await enterAsGuest(page, "Rae Haddad");
    await expect(page).toHaveURL("/");

    // A second visit to the search should bounce, not ask again. WebKit reports
    // that bounce as the navigation being "interrupted", so only that error is
    // tolerated; where the page ends up is what is asserted.
    await page.goto("/enter").catch((error: Error) => {
      if (!/interrupted by another navigation/.test(error.message)) throw error;
    });
    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
  });

  /** A shared phone, or the wrong name picked from the list. */
  test('can say "Not you?" and is asked for their name again', async ({ page }) => {
    await visit(page, "/enter");
    await enterAsGuest(page, "Rae Haddad");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();

    await page.getByRole("button", { name: "Not you?" }).click();
    await expect(page).toHaveURL(/\/enter$/);
    await expect(page.getByLabel("Please enter your first and last name")).toBeVisible();

    // Back must not show the previous party while the server checks access.
    let showedInvitation: boolean | undefined;
    await page.route(
      (url) => url.pathname.startsWith("/_serverFn/") && !!url.searchParams.get("payload")?.includes('"as"'),
      async (route) => {
        await page.evaluate(
          () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        );
        showedInvitation = await page.getByText("Welcome, Rae & Cherif").isVisible();
        await route.continue();
      },
      { times: 1 },
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/enter$/);
    expect(showedInvitation).toBe(false);

    // Forgotten for real, not just navigated away from.
    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);
  });

  /**
   * The bug the owner hit: the couple re-imported the list, the party this phone
   * remembered is gone, and the guest was stranded on "we could not find that
   * invitation" with no way back. A dead token is forgotten, and the guest is
   * simply asked for their name again.
   */
  test("whose party has since been deleted is asked for their name again, not stranded", async ({ page }) => {
    await visit(page, `/rsvp/${TOKEN}`);
    await expect(page.getByText("Rae & Cherif")).toBeVisible();

    await backend.reset();
    await backend.seed([party({ token: "e2e-gate-new", displayName: "Rae & Cherif", surname: "Haddad" })]);

    await visit(page, "/");
    await expect(page).toHaveURL(/\/enter$/);

    // And /rsvp, which used to replay the dead token, asks too.
    await visit(page, "/rsvp");
    await expect(page).toHaveURL(/\/enter\?redirect=%2Frsvp$/);

    await enterAsGuest(page, "Rae Haddad");
    await expect(page).toHaveURL("/rsvp/e2e-gate-new?via=remembered");
    await expect(page.getByText("Rae & Cherif")).toBeVisible();
  });
});

test.describe("where the search sends a guest afterwards", () => {
  /**
   * The whole reason the search carries a redirect. A guest who lost their link
   * and types the bare RSVP address has no cookie; a search that always lands on
   * the home page sends them away from the page they asked for.
   */
  test("returns a guest to the page they actually asked for", async ({ page }) => {
    await visit(page, "/rsvp");
    await expect(page).toHaveURL(/\/enter\?redirect=%2Frsvp$/);

    await enterAsGuest(page, "Rae Haddad");

    await expect(page).toHaveURL(`/rsvp/${TOKEN}?via=remembered`);
    await expect(page.getByText("Tick the days each of you is coming to.")).toBeVisible();
  });

  /**
   * The search takes its destination from the URL, so without validation it is an
   * open redirect, and these guests are the ideal mark: the link arrives from
   * someone they trust and nobody checks the host.
   */
  test("refuses to be pointed at another site", async ({ page }) => {
    await visit(page, "/enter?redirect=https://evil.example/login");
    await enterAsGuest(page, "Rae Haddad");

    await expect(page).toHaveURL("/");
  });

  test("refuses a scheme-relative redirect, which a browser reads as another host", async ({ page }) => {
    await visit(page, "/enter?redirect=//evil.example");
    await enterAsGuest(page, "Rae Haddad");

    await expect(page).toHaveURL("/");
  });
});
