import { test, expect } from "./base";
import { loginAsAdmin } from "./helpers/auth";

test.describe("Shift details with a bad date", () => {
  for (const date of ["413289646", "2026-02-30", "2026-12-16T00:00:00Z"]) {
    test(`asks for a date when given ${date}`, async ({ page }) => {
      await page.goto(`/shifts/details?date=${date}&session=377073950`);

      await expect(page.getByTestId("no-date-selected")).toBeVisible();
    });
  }

  test("share image falls back instead of failing", async ({ request }) => {
    const res = await request.get("/shifts/details/og?date=413289646");

    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
  });

  test("admin shifts page falls back to today", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/admin/shifts?date=413289646");

    await expect(page.getByTestId("today-button")).toBeVisible();
  });
});
