import type { Locator, Page } from "@playwright/test";

import { backend, enterAsGuest, expect, party, test, visit } from "../fixtures";

/**
 * The home page past the name search: the save-the-date as the first screen,
 * then the schedule, travel, stay, FAQ, Discover Lebanon and registry.
 *
 * Every guest who reaches it is a known party, so the schedule lists that
 * party's own events. The pre-wedding and brunch are for some guests only.
 */

function schedule(page: Page) {
  return page.getByRole("region", { name: /The (weekend|day)/ });
}

/** A party invited to the wedding only, in through its own link. */
async function asWeddingGuest(page: Page) {
  await backend.seed([party({ token: "e2e-home" })]);
  await visit(page, "/rsvp/e2e-home");
  await visit(page, "/");
}

test.describe("a guest who found their name", () => {
  test("is welcomed by name and shown their own schedule", async ({ page }) => {
    await backend.seed([
      party({ token: "e2e-home-lookup", displayName: "Rae & Cherif", surname: "Haddad", invitedToBrunch: true }),
    ]);
    await visit(page, "/");
    await enterAsGuest(page, "Rae Haddad", "Rae & Cherif");

    await expect(page).toHaveURL("/");
    await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
    const section = schedule(page);
    await expect(section.getByRole("heading", { name: "The weekend" })).toBeVisible();
    await expect(section.locator("video, img")).toHaveCount(0);
    await expect(section.getByRole("heading", { name: /Brunch/ })).toBeVisible();
    await expect(section.getByRole("heading", { name: /Pre-wedding/ })).toHaveCount(0);
    expect((await backend.activity("e2e-home-lookup")).visits).toEqual([{ source: "lookup" }]);
  });
});

test.describe("any guest", () => {
  test("opens the name search, RSVP and home page without checking for an admin session", async ({ page }) => {
    let sessionChecks = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/auth/get-session") sessionChecks++;
    });

    await visit(page, "/enter");
    await expect(page.getByLabel("first and last name")).toBeVisible();
    await asWeddingGuest(page);
    await page.getByRole("button", { name: "Not you?" }).click();
    await expect(page).toHaveURL(/\/enter$/);
    expect(sessionChecks).toBe(0);
  });

  test("cannot borrow the couple's preview", async ({ page }) => {
    await backend.seed([
      party({ token: "e2e-home" }),
      party({ token: "e2e-home-other", displayName: "Hala", surname: "Nassar", invitedToBrunch: true }),
    ]);
    await visit(page, "/rsvp/e2e-home");

    // Junk of any length, or a real party's token, is still their own page, never an error.
    for (const as of ["anything", "x".repeat(65), "e2e-home-other"]) {
      await visit(page, `/?as=${as}`);

      await expect(page.getByText("Welcome, Rae & Cherif")).toBeVisible();
      await expect(schedule(page).getByRole("heading", { name: "The day" })).toBeVisible();
      await expect(page.getByText("Viewing as")).toHaveCount(0);
    }
  });

  test("can jump to a section from the bar", async ({ page }) => {
    await asWeddingGuest(page);

    const link = page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Stay" });
    await expect(link).toHaveAttribute("href", "#stay");
    await link.click();

    await expect(page.getByRole("heading", { name: "Where to stay" })).toBeInViewport();
    await expect(page.locator("#stay")).toBeFocused();
    await expect(page.getByRole("heading", { name: "InterContinental Mzaar" })).toBeVisible();
    // The hotel sketch starts drawing once it comes into view.
    await expect(page.locator('#stay img[src^="/art/hotel/"]')).toBeAttached();
  });

  test("can open one hotel at a time across both locations", async ({ page }) => {
    await asWeddingGuest(page);
    const stay = page.locator("#stay");
    const nearby = stay.getByRole("list", { name: "Near the venue" });
    const city = stay.getByRole("list", { name: "In Beirut" });
    const openHotels = stay.getByRole("button", { expanded: true });
    await expect(openHotels).toHaveCount(0);
    await expect(nearby.getByText("Next door")).toBeVisible();
    await expect(city.getByText("Achrafieh")).toBeVisible();

    await nearby.getByRole("button").filter({ hasText: "Eleven Hotel" }).press("Enter");
    await expect(nearby.getByRole("link", { name: "Hotel website for Eleven Hotel" })).toBeVisible();

    const openCityHotel = async (name: string) => {
      await city.getByText(name, { exact: true }).click();
      await expect(openHotels).toHaveCount(1);
      await expect(city.getByRole("link", { name: `Hotel website for ${name}` })).toHaveAttribute(
        "href",
        /^https:\/\//,
      );
    };
    await openCityHotel("Albergo");
    await openCityHotel("Beit Tamanna");
    await openCityHotel("voco Beirut Central District");
    await expect(city.getByRole("link", { name: "Call voco Beirut Central District" })).toHaveAttribute(
      "href",
      /^tel:\+\d+$/,
    );
    await openCityHotel("Arthaus Beirut");
    await expect(city.getByRole("link", { name: "Email Arthaus Beirut" })).toHaveAttribute("href", /^mailto:/);
    await city.getByText("Arthaus Beirut", { exact: true }).click();
    await expect(openHotels).toHaveCount(0);
  });

  test("can browse Discover Lebanon and open a place in Google Maps", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await asWeddingGuest(page);
    await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Discover" }).click();
    const guide = page.getByRole("region", { name: "Lebanon" });
    await expect(guide).toBeFocused();
    await expect(guide.getByRole("button", { expanded: true })).toHaveCount(0);

    const groups = [
      ["Lebanese restaurants", 9],
      ["International restaurants", 17],
      ["Coffee", 8],
      ["Drinks", 14],
      ["Sightseeing", 6],
      ["Wine tours", 4],
    ] as const;
    for (const [title, count] of groups) {
      const row = guide.getByRole("button").filter({ hasText: title });
      if (title === "Lebanese restaurants") await row.press("Enter");
      else await row.click();
      await expect(guide.getByRole("button", { expanded: true })).toHaveCount(1);
      await expect(row).toBeInViewport({ ratio: 1 });
      const links = guide.getByRole("link", { name: /on Google Maps$/ });
      await expect(links).toHaveCount(count);
      if (title === "Drinks") {
        const link = guide.getByRole("link", { name: "Father & Bun on Google Maps" });
        await expect(link).toHaveAttribute(
          "href",
          "https://www.google.com/maps/search/?api=1&query=Father%20%26%20Bun%20bar%2C%20Beirut%2C%20Lebanon",
        );
      }
    }
    await expect(guide.getByText("Smar Jbeil")).toBeInViewport();
  });

  test("keeps the next guide heading below the sticky bar on a short screen", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.setViewportSize({ width: 667, height: 375 });
    await asWeddingGuest(page);
    const guide = page.locator("#discover");
    await guide.getByText("Drinks", { exact: true }).click();
    await expect(guide.getByText("Father & Bun")).toBeVisible();

    const sightseeing = guide.getByRole("button").filter({ hasText: "Sightseeing" });
    await sightseeing.evaluate((row) => row.scrollIntoView({ block: "center" }));
    await sightseeing.click();
    await expect(guide.getByText("Downtown Beirut")).toBeInViewport();
    const bar = page.getByRole("navigation", { name: "On this page" });
    const barBottom = await bar.evaluate((el) => el.getBoundingClientRect().bottom);
    await expect
      .poll(() => sightseeing.evaluate((el) => el.getBoundingClientRect().top))
      .toBeGreaterThanOrEqual(barBottom);
    const wine = guide.getByRole("button", { name: /Wine tours/ });
    await wine.click();
    await expect(guide.getByText("Downtown Beirut")).not.toBeAttached();
    await expect(wine).toBeInViewport({ ratio: 1 });
    await expect.poll(() => wine.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(barBottom);
  });

  test("fits the stay section when a guest turns their phone sideways", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 669, height: 900 });
    await asWeddingGuest(page);
    const stay = page.locator("#stay");
    const title = stay.getByRole("heading", { name: "Where to stay" });
    const hotel = stay.getByRole("heading", { name: "InterContinental Mzaar" });
    const left = (heading: Locator) => heading.evaluate((el) => el.getBoundingClientRect().left);
    expect(await left(title)).toBe(await left(hotel));

    await page.setViewportSize({ width: 951, height: 623 });
    await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Stay" }).click();
    await expect(title).toBeInViewport();
    expect(await title.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThan(await left(hotel));

    const sketch = stay.locator('img[src^="/art/hotel/"]');
    await expect(sketch).toBeVisible();
    await page.setViewportSize({ width: 740, height: 360 });
    expect(await sketch.evaluate((el) => el.getBoundingClientRect().height < innerHeight)).toBe(true);
  });

  test("who asked for less motion gets the plain hero, with the sections straight under it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await asWeddingGuest(page);

    await expect(page.getByRole("heading", { name: "Laura & Lucien", level: 1 })).toBeInViewport({ ratio: 1 });
    const story = page.locator(".lulo-story");
    await expect(story).toHaveAttribute("data-film", "rest");
    const nav = page.getByRole("navigation", { name: "On this page" });
    await expect(nav).toBeInViewport({ ratio: 0.99 });
    expect(await nav.evaluate((bar) => bar.getBoundingClientRect().bottom)).toBeCloseTo(
      await page.evaluate(() => innerHeight),
      0,
    );
    expect(await schedule(page).evaluate((section) => section.getBoundingClientRect().top >= innerHeight)).toBe(true);
    await nav.getByRole("link", { name: "Schedule" }).click();
    await expect(schedule(page)).toBeInViewport();
    expect(await nav.evaluate((bar) => bar.getBoundingClientRect().top)).toBeCloseTo(0, 0);
  });

  test("shows what is not confirmed yet as such", async ({ page }) => {
    await asWeddingGuest(page);

    const wedding = schedule(page).getByRole("listitem");
    await expect(wedding).toContainText("Faraya, venue to be confirmed");
    await expect(wedding).toContainText("To be confirmed");
    await expect(page.getByText("BOOKING DETAILS TO COME")).toBeVisible();
  });

  test("explains plus-ones and offers the same taxi calls in Travel and FAQ", async ({ page }) => {
    await asWeddingGuest(page);

    const faq = page.locator("#faq");
    const plusOne = faq.getByRole("button", { name: "Can I bring a plus-one?" });
    const taxis = faq.getByRole("button", { name: "How do I get around?" });
    await expect(plusOne).toHaveAttribute("aria-expanded", "false");
    await plusOne.press("Enter");
    await expect(faq.getByText(/Space is limited/)).toBeVisible();
    await taxis.press("Space");
    await expect(faq.getByRole("button", { expanded: true })).toHaveCount(2);
    await plusOne.click();
    await expect(plusOne).toHaveAttribute("aria-expanded", "false");
    await expect(taxis).toHaveAttribute("aria-expanded", "true");
    for (const section of ["#travel", "#faq"]) {
      const calls = page.locator(`${section} a[href^="tel:"]:visible`);
      await expect(calls).toHaveCount(3);
      expect(
        await calls.evaluateAll((links) =>
          links.every((link) => link.getAttribute("href") === "tel:" + link.textContent?.replace(/\s/g, "")),
        ),
      ).toBe(true);
    }
  });

  /** The bits that used to coax password-only guests into finding their invitation are gone for good. */
  test("is never told to go and find their invitation", async ({ page }) => {
    await asWeddingGuest(page);

    await expect(schedule(page).getByRole("heading", { name: "The day" })).toBeVisible();
    await expect(page.getByText("There may be more for you")).toHaveCount(0);
    await expect(page.getByText(/There is more here for guests of other events/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "SEE MY SCHEDULE" })).toHaveCount(0);
  });
});

test.describe("a party whose invitation this device has opened", () => {
  test("sees every event it is invited to", async ({ page }) => {
    await backend.seed([party({ token: "e2e-home-all", invitedToPreWedding: true, invitedToBrunch: true })]);

    await visit(page, "/rsvp/e2e-home-all");
    await visit(page, "/");

    const section = schedule(page);
    await expect(section.getByRole("heading", { name: "The weekend" })).toBeVisible();
    await expect(section.locator("video, img")).toHaveCount(0);
    await expect(section.getByRole("listitem")).toHaveCount(3);
    await expect(section.getByRole("heading", { name: /Pre-wedding/ })).toBeVisible();
    await expect(section.getByRole("heading", { name: /Brunch/ })).toBeVisible();
  });

  test("reads the weekend in date order, with the wedding open and the other days folded", async ({ page }) => {
    await backend.seed([party({ token: "e2e-home-fold", invitedToPreWedding: true, invitedToBrunch: true })]);

    await visit(page, "/rsvp/e2e-home-fold");
    await visit(page, "/");

    const section = schedule(page);
    await expect(section.getByRole("listitem").nth(0)).toContainText("Two days before");
    await expect(section.getByRole("listitem").nth(1)).toContainText("The day");
    await expect(section.getByRole("listitem").nth(2)).toContainText("The day after");
    await expect(section.getByText("Shuttle from the InterContinental Mzaar")).toBeVisible();

    const brunch = section.getByRole("listitem").nth(2);
    await expect(brunch.getByText("Place, time and dress code to come", { exact: true })).toBeVisible();
    await expect(brunch.getByText("Place, time and dress code to come.", { exact: true })).toBeHidden();
    await section.getByRole("button", { name: /Pre-wedding/ }).click();
    await brunch.getByRole("button", { name: /Brunch/ }).click();
    await expect(section.getByRole("button", { expanded: true })).toHaveCount(2);
    await expect(brunch.getByText("Place, time and dress code to come.", { exact: true })).toBeVisible();
  });

  test("does not see an event it is not invited to", async ({ page }) => {
    await backend.seed([party({ token: "e2e-home-brunch", invitedToBrunch: true })]);

    await visit(page, "/rsvp/e2e-home-brunch");
    await visit(page, "/");

    const section = schedule(page);
    await expect(section.getByRole("listitem")).toHaveCount(2);
    await expect(section.getByRole("heading", { name: /Brunch/ })).toBeVisible();
    await expect(section.getByRole("heading", { name: /Pre-wedding/ })).toHaveCount(0);
  });

  test("is told who an event is for when it is not the whole party", async ({ page }) => {
    await backend.seed([party({ token: "e2e-home-split", headCount: 3 })]);
    const all = { preWedding: false, wedding: true, brunch: true };
    await backend.seedGuests("e2e-home-split", [
      { firstName: "Sam", lastName: "Khoury", invitedTo: all, addedByCouple: true },
      { firstName: "Alex", lastName: "Khoury", invitedTo: all, addedByCouple: true },
      { firstName: "Jo", lastName: "Khoury", addedByCouple: true },
    ]);

    await visit(page, "/rsvp/e2e-home-split");
    await visit(page, "/");

    const events = schedule(page).getByRole("listitem");
    await expect(events).toHaveCount(2);
    await expect(events.filter({ hasText: "Brunch" })).toContainText("For Sam and Alex");
    await expect(events.filter({ hasText: "The wedding" }).getByText(/^For /)).toHaveCount(0);
  });

  test("is sent from its thank-you screen to the schedule", async ({ page }) => {
    await backend.seed([
      party({ token: "e2e-home-replied", respondedAt: Date.now(), contactEmail: "rae@example.com" }),
    ]);
    await backend.seedGuests("e2e-home-replied", [{ firstName: "Rae", lastName: "Haddad", wedding: "yes" }]);

    await visit(page, "/rsvp/e2e-home-replied");
    await expect(page.getByText("Thank you")).toBeVisible();
    await page.getByRole("link", { name: "our home page" }).click();

    await expect(page).toHaveURL("/#schedule");
    await expect(schedule(page).getByRole("heading", { name: "The day" })).toBeInViewport();
  });
});

test.describe("the calendar file", () => {
  test("is an all-day event on the wedding date", async ({ request }) => {
    const response = await request.get("/api/calendar/wedding");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/calendar");
    const ics = await response.text();
    expect(ics).toContain("DTSTART;VALUE=DATE:20270717");
    expect(ics).toContain("LOCATION:Faraya\\, Lebanon");
  });
});
