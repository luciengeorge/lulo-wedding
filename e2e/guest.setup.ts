import { enterPassword, expect, GUEST_PASSWORD, GUEST_STATE, test as setup, visit } from "./fixtures";

/**
 * Types the shared password once and saves the cookie for the guest specs, which
 * start where most of a guest's visit does: at the name search.
 *
 * The password is limited to twenty tries per fifteen minutes per IP and every
 * test runs from 127.0.0.1, so typing it in each test would spend the allowance
 * on getting ready. The password itself is covered by e2e/guest/gate.spec.ts,
 * which starts from a device without this cookie.
 */
setup("get a device past the password", async ({ page }) => {
  await visit(page, "/enter");
  await enterPassword(page, GUEST_PASSWORD);
  await expect(page.getByLabel("Please enter your first and last name")).toBeVisible();

  await page.context().storageState({ path: GUEST_STATE });
});
