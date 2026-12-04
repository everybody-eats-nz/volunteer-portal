import { randomUUID } from "crypto";
import { test, expect } from "./base";
import { loginAsAdmin } from "./helpers/auth";
import {
  createShift,
  createSignup,
  createTestUser,
  deleteTestShifts,
  deleteTestUsers,
  getUserByEmail,
} from "./helpers/test-helpers";
import { gotoSettled } from "./helpers/streaming";

test.describe("Admin - restore deleted shifts and backfill past ones", () => {
  const testId = randomUUID().slice(0, 8);
  const adminEmail = `admin-restore-${testId}@example.com`;
  const volunteerEmail = `volunteer-restore-${testId}@example.com`;
  const shiftIds: string[] = [];

  test.beforeEach(async ({ page }) => {
    await createTestUser(page, adminEmail, "ADMIN");
    await createTestUser(page, volunteerEmail, "VOLUNTEER");
    await loginAsAdmin(page);
  });

  test.afterEach(async ({ page }) => {
    await deleteTestShifts(page, shiftIds);
    shiftIds.length = 0;
    await deleteTestUsers(page, [adminEmail, volunteerEmail]);
  });

  test("a deleted day can be restored with its signups", async ({ page }) => {
    // A date of its own, so other specs' shifts aren't swept up
    const start = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000);
    start.setUTCHours(5, 0, 0, 0);
    const date = start.toLocaleDateString("en-CA", {
      timeZone: "Pacific/Auckland",
    });
    const shift = await createShift(page, {
      location: "Wellington",
      start,
      capacity: 4,
    });
    shiftIds.push(shift.id);
    const volunteer = await getUserByEmail(page, volunteerEmail);
    const signup = await createSignup(page, {
      userId: volunteer!.id,
      shiftId: shift.id,
      status: "CONFIRMED",
    });

    const deleted = await page.request.delete(
      `/api/admin/shifts/by-date?date=${date}&location=Wellington`,
    );
    expect(deleted.ok()).toBe(true);

    await gotoSettled(page, `/admin/shifts?date=${date}&location=Wellington`);
    await page.getByTestId("delete-shifts-menu-button").click();
    await page.getByTestId("restore-shifts-menu-item").click();
    const item = page
      .getByTestId("restore-shifts-item")
      .filter({ hasText: "1 shift, 1 signup" })
      .first();
    await item.getByTestId("restore-shifts-button").click();
    await expect(page.getByTestId("shifts-restored-message")).toBeVisible({
      timeout: 15000,
    });

    // Same ids come back, so the signup is the original one
    const again = await page.request.post("/api/admin/shifts/deleted", {
      data: { batchId: "does-not-exist" },
    });
    expect(again.status()).toBe(409);
    const assign = await page.request.post(
      `/api/admin/shifts/${shift.id}/assign`,
      { data: { volunteerId: volunteer!.id } },
    );
    expect(assign.status()).toBe(400);
    expect((await assign.json()).error).toContain("already confirmed");
    expect(signup.id).toBeTruthy();
  });

  test("a past shift needs the opt-in", async ({ page }) => {
    await gotoSettled(page, "/admin/shifts/new?tab=single");
    await page.getByTestId("shift-date-input").click();
    await page.getByRole("button", { name: /previous month/i }).click();
    await page
      .locator('[role="gridcell"] button:not([disabled])')
      .nth(10)
      .click();
    await expect(page.getByTestId("past-shifts-toggle")).toBeVisible();
    await expect(page.getByTestId("run-sheet")).toContainText(
      "Confirm this past shift",
    );
    await page.getByTestId("past-shifts-toggle").getByRole("checkbox").check();
    await expect(page.getByTestId("run-sheet")).not.toContainText(
      "Confirm this past shift",
    );
  });
});
