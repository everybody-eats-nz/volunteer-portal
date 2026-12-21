import { randomUUID } from "crypto";
import { test, expect } from "./base";
import {
  createShift,
  createTestUser,
  deleteTestShifts,
  deleteTestUsers,
  getUserByEmail,
  login,
} from "./helpers/test-helpers";
import { gotoSettled, waitForStreamSettled } from "./helpers/streaming";

/**
 * A restaurant manager's "New signup to review" notification must open the
 * roster for that shift. It used to link to /admin/shifts/{id}, a route with
 * no page, so every click showed a 404.
 *
 * Uses its own admin (signed in with a password) rather than the shared seeded
 * one: making that admin a restaurant manager would send it notifications
 * from every other spec's signups, and restaurant-manager-notifications.spec
 * clears all manager assignments while it runs.
 */
test.describe("Admin notification roster links", () => {
  const testId = randomUUID().slice(0, 8);
  const adminEmail = `notif-roster-admin-${testId}@example.com`;
  const volunteerEmail = `notif-roster-volunteer-${testId}@example.com`;
  const password = "Test123456";
  const location = "Wellington";
  const shiftIds: string[] = [];

  test.beforeEach(async ({ page }) => {
    await Promise.all([
      createTestUser(page, adminEmail, "ADMIN"),
      createTestUser(page, volunteerEmail, "VOLUNTEER"),
    ]);
  });

  test.afterEach(async ({ page }) => {
    // Shifts first: deleting a shift removes its signups, which would
    // otherwise block deleting the volunteer.
    await login(page, adminEmail, password);
    await deleteTestShifts(page, shiftIds);
    shiftIds.length = 0;
    // Manager assignment and notifications cascade with the users.
    await deleteTestUsers(page, [adminEmail, volunteerEmail]);
  });

  test("clicking a signup notification opens that shift on the roster", async ({
    page,
  }) => {
    const admin = await getUserByEmail(page, adminEmail);
    expect(admin).not.toBeNull();

    // The admin manages the restaurant and owns a hand-picked shift there, so
    // a volunteer's signup waits for review and notifies them.
    await login(page, adminEmail, password);
    const assign = await page.request.post("/api/admin/restaurant-managers", {
      data: { userId: admin!.id, locations: [location], receiveNotifications: true },
    });
    expect(assign.ok()).toBe(true);

    const start = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);
    start.setUTCHours(22, 0, 0, 0); // 10 or 11am the next day in Auckland
    const shift = await createShift(page, {
      location,
      start,
      capacity: 4,
      autoApprovalEnabled: false,
    });
    shiftIds.push(shift.id);

    await login(page, volunteerEmail, password);
    const signup = await page.request.post(`/api/shifts/${shift.id}/signup`);
    expect(signup.ok()).toBe(true);

    // The manager notification is sent after the signup response.
    await login(page, adminEmail, password);
    await expect
      .poll(async () => {
        const res = await page.request.get(
          `/api/test/notifications?userId=${admin!.id}&type=SHIFT_SIGNUP_REQUEST`
        );
        return ((await res.json()) as unknown[]).length;
      })
      .toBe(1);

    await gotoSettled(page, "/admin");
    await page.getByTestId("notification-bell-button").click();
    const dropdown = page.getByTestId("notification-dropdown");
    await expect(dropdown).toBeVisible();
    await dropdown
      .getByTestId("notification-link")
      .filter({ hasText: "New signup to review" })
      .click();

    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Pacific/Auckland",
    }).format(start);
    await page.waitForURL(
      (url) =>
        url.pathname === "/admin/shifts" &&
        url.searchParams.get("date") === date &&
        url.searchParams.get("location") === location &&
        url.searchParams.get("shiftId") === shift.id
    );

    await waitForStreamSettled(page);
    const card = page.getByTestId(`shift-card-${shift.id}`);
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/ring-primary/);
  });

  test("a link to a deleted shift explains it on the roster", async ({
    page,
  }) => {
    await login(page, adminEmail, password);
    await gotoSettled(page, `/admin/shifts/deleted-${testId}`);

    await expect(page).toHaveURL(/\/admin\/shifts\?missing=1$/);
    // The redirect can land before React drops its hidden streaming copy.
    await waitForStreamSettled(page);
    await expect(page.getByTestId("shift-missing-message")).toBeVisible();
    // The notice says the roster is showing today, so hold it to that.
    await expect(page.getByTestId("shift-calendar-trigger")).toContainText(
      "Today"
    );
  });
});
