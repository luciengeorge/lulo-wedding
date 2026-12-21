import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

import { backend, GUEST_PASSWORD, party, searchName, visit } from "../../e2e/fixtures";

const invitation = "/rsvp/e2e-perf";
const state = ".e2e/perf-guest.json";

test.beforeAll(async ({ browser }) => {
  await backend.reset();
  await backend.seed([
    party({
      token: "e2e-perf",
      displayName: "Sample Guests",
      surname: "Guests",
      invitedToBrunch: true,
      invitedToPreWedding: true,
    }),
  ]);
  const page = await browser.newPage({ baseURL: "http://127.0.0.1:3100" });
  await visit(page, "/enter");
  await searchName(page, "Nobody Here", GUEST_PASSWORD);
  await expect(page.getByText(/We couldn't find that name/)).toBeVisible();
  await visit(page, invitation);
  await visit(page, "/");
  await expect(page.getByText("Welcome, Sample Guests")).toBeVisible();
  await page.context().storageState({ path: state });
  await page.close();
});

for (const [name, path] of Object.entries({ enter: "/enter", home: "/", rsvp: invitation })) {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    test(`${name} at ${viewport.width}`, async ({ page }) => {
      if (path !== "/enter") {
        await page.context().addCookies(JSON.parse(await readFile(state, "utf8")).cookies);
      }
      await page.setViewportSize(viewport);
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(page).toHaveURL(path);
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 400) {
          window.scrollTo(0, y);
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        window.scrollTo(0, 0);
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
      });
      await expect(page).toHaveScreenshot(`${name}-${viewport.width}.png`, {
        animations: "disabled",
        fullPage: true,
        maxDiffPixelRatio: 0.001,
      });
    });
  }
}
