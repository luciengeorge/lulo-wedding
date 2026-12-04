import { expect, GUEST_PASSWORD, GUEST_STATE, searchName, test as setup, visit } from "./fixtures";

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
  // The form wants a name with it. Nobody by this one is invited, and nobody needs to be.
  await searchName(page, "Nobody Here", GUEST_PASSWORD);
  await expect(page.getByText(/We couldn't find that name\./)).toBeVisible();
  await expect(page.getByLabel("Password from your invitation")).toHaveCount(0);

  await page.context().storageState({ path: GUEST_STATE });
});
