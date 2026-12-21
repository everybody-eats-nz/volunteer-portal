import { randomUUID } from "crypto";
import { test, expect } from "./base";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";
import {
  clickUntilVisible,
  createTestUser,
  deleteTestUsers,
} from "./helpers/test-helpers";

/**
 * Bulk archiving: select a page of volunteers and archive them in one go,
 * from both the users table and the archiving page's pending tabs, plus the
 * First / Last page buttons used to reach the oldest profiles.
 */
test.describe("Admin bulk archiving", () => {
  const testEmails: string[] = [];

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test.afterEach(async ({ page }) => {
    if (testEmails.length > 0) {
      await deleteTestUsers(page, testEmails);
      testEmails.length = 0;
    }
  });

  async function createVolunteers(
    page: Parameters<typeof createTestUser>[0],
    tag: string,
    count: number,
    extra?: Parameters<typeof createTestUser>[3]
  ): Promise<string[]> {
    const emails = Array.from(
      { length: count },
      (_, i) => `bulk-archive-${tag}-${i}@example.com`
    );
    for (const email of emails) {
      await createTestUser(page, email, "VOLUNTEER", extra);
      testEmails.push(email);
    }
    return emails;
  }

  test.describe("users table", () => {
    test("selects every volunteer on the page and archives them together", async ({
      page,
    }) => {
      const tag = randomUUID().slice(0, 8);
      const emails = await createVolunteers(page, tag, 2);

      await gotoSettled(page, `/admin/users?search=bulk-archive-${tag}`);
      const rows = page.locator("[data-testid^='user-row-']:visible");
      await expect(rows).toHaveCount(2);

      // Clicked until the bar shows: a click before hydration is dropped.
      await clickUntilVisible(
        page.getByTestId("users-select-all").filter({ visible: true }),
        page.getByTestId("users-bulk-actions").filter({ visible: true })
      );
      await expect(
        page.getByTestId("users-selected-count").filter({ visible: true })
      ).toHaveText("2 selected");

      await page.getByTestId("users-bulk-archive").filter({ visible: true }).click();
      const dialog = page.getByTestId("bulk-archive-dialog");
      await expect(dialog).toBeVisible();
      for (const email of emails) {
        await expect(dialog).toContainText(email);
      }

      await page.getByTestId("bulk-archive-note-input").fill("Bulk e2e test");
      await page.getByTestId("bulk-archive-confirm-button").click();
      await expect(dialog).toBeHidden({ timeout: 10_000 });

      // Gone from the default (active) view, archived in the full view.
      await expect(rows).toHaveCount(0, { timeout: 10_000 });
      await gotoSettled(
        page,
        `/admin/users?search=bulk-archive-${tag}&archived=all`
      );
      await expect(
        page.locator("[data-testid^='user-archived-badge-']:visible")
      ).toHaveCount(2);
    });

    test("warns about volunteers who are still booked", async ({ page }) => {
      const tag = randomUUID().slice(0, 8);
      await createVolunteers(page, tag, 2);

      await gotoSettled(page, `/admin/users?search=bulk-archive-${tag}`);
      const firstRowTestId = await page
        .locator("[data-testid^='user-row-']:visible")
        .first()
        .getAttribute("data-testid");
      const bookedId = firstRowTestId!.replace("user-row-", "");

      // Seeding real upcoming shifts is heavy; the preview's shape is what
      // the dialog depends on, so stub it for one volunteer.
      await page.route("**/api/admin/users/bulk-archive/impact", (route) =>
        route.fulfill({
          json: {
            impact: {
              [bookedId]: {
                upcomingConfirmed: 2,
                upcomingPending: 0,
                activeRegulars: 1,
              },
            },
          },
        })
      );

      await clickUntilVisible(
        page.getByTestId("users-select-all").filter({ visible: true }),
        page.getByTestId("users-bulk-actions").filter({ visible: true })
      );
      await page.getByTestId("users-bulk-archive").filter({ visible: true }).click();

      await expect(page.getByTestId("bulk-archive-impact")).toContainText(
        "1 of these volunteers is still booked"
      );
      await expect(
        page.getByTestId(`bulk-archive-impact-${bookedId}`)
      ).toContainText("2 confirmed shifts and 1 active regular slot");

      await page.getByTestId("bulk-archive-cancel-button").click();
      await expect(page.getByTestId("bulk-archive-dialog")).toBeHidden();
    });

    test("admins can't be selected for archiving", async ({ page }) => {
      const tag = randomUUID().slice(0, 8);
      const adminEmail = `bulk-archive-${tag}-admin@example.com`;
      await createTestUser(page, adminEmail, "ADMIN");
      testEmails.push(adminEmail);

      await gotoSettled(page, `/admin/users?search=bulk-archive-${tag}`);
      await expect(
        page.locator("[data-testid^='user-select-']:visible")
      ).toBeDisabled();
      await expect(
        page.getByTestId("users-select-all").filter({ visible: true })
      ).toBeDisabled();
    });

    test("First and Last jump to the ends of the list", async ({ page }) => {
      await gotoSettled(page, "/admin/users?pageSize=10");

      const first = page.getByTestId("users-first-page").filter({ visible: true });
      const last = page.getByTestId("users-last-page").filter({ visible: true });
      await expect(first).toBeDisabled();

      const pageLabel = page
        .getByRole("navigation", { name: "Users table pages" })
        .filter({ visible: true })
        .locator("p");
      const totalPages = Number(
        (await pageLabel.textContent())!.match(/of ([\d,]+)/)![1].replace(/,/g, "")
      );
      test.skip(totalPages < 2, "Needs more than one page of users");

      await last.click();
      await page.waitForURL(new RegExp(`page=${totalPages}\\b`));
      await expect(last).toBeDisabled();
      await expect(first).toBeEnabled();

      await first.click();
      await page.waitForURL(/page=1\b/);
      await expect(first).toBeDisabled();
    });

    test("a page past the end lands on the last page", async ({ page }) => {
      await gotoSettled(page, "/admin/users?pageSize=10&page=100000");
      await expect(page).not.toHaveURL(/page=100000/);
      await expect(
        page.getByTestId("users-last-page").filter({ visible: true })
      ).toBeDisabled();
      await expect(
        page.locator("[data-testid^='user-row-']:visible").first()
      ).toBeVisible();
    });
  });

  test.describe("archiving tabs", () => {
    test("archives a selection from a pending tab", async ({ page }) => {
      const tag = randomUUID().slice(0, 8);
      // Signed up years ago and never confirmed a shift: the oldest entries
      // in "Never activated - archive", so they're on its first page.
      const emails = await createVolunteers(page, tag, 2, {
        createdAt: "2001-01-01T00:00:00.000Z",
        isMigrated: false,
      });

      await gotoSettled(page, "/admin/archiving#never-activated-archive");
      const tab = page
        .getByTestId("tab-content-never-activated-archive")
        .filter({ visible: true });
      const rowFor = (email: string) =>
        tab.locator(
          "[data-testid^='pending-never-activated-archive-row-']",
          { hasText: email }
        );
      // The list loads client-side, so its rows only exist once hydrated.
      for (const email of emails) {
        await expect(rowFor(email)).toBeVisible({ timeout: 10_000 });
        await rowFor(email).getByRole("checkbox").click();
      }

      await expect(
        tab.getByTestId("pending-never-activated-archive-selected-count")
      ).toHaveText("2 selected");
      await tab.getByTestId("pending-never-activated-archive-bulk-action").click();

      const dialog = page.getByTestId("pending-never-activated-archive-bulk-dialog");
      await expect(dialog).toContainText("Archive 2 volunteers?");
      await page.getByTestId("pending-never-activated-archive-bulk-confirm").click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });

      for (const email of emails) {
        await expect(rowFor(email)).toHaveCount(0);
      }
      await expect(page.getByText("Archived 2 volunteers.")).toBeVisible();
    });

    test("select all takes only the current page", async ({ page }) => {
      await gotoSettled(page, "/admin/archiving#never-activated-nudge");
      const tab = page
        .getByTestId("tab-content-never-activated-nudge")
        .filter({ visible: true });
      const rows = tab.locator(
        "[data-testid^='pending-never-activated-nudge-row-']"
      );
      const empty = tab.getByTestId("pending-never-activated-nudge-empty");
      await expect(rows.first().or(empty)).toBeVisible({ timeout: 10_000 });
      test.skip(await empty.isVisible(), "No nudge candidates to select");

      await tab.getByTestId("pending-never-activated-nudge-select-all").click();
      const onPage = await rows.count();
      await expect(
        tab.getByTestId("pending-never-activated-nudge-selected-count")
      ).toHaveText(`${onPage} selected`);

      // Changing page drops the selection rather than carrying it along.
      const next = tab.getByTestId("pending-never-activated-nudge-next-page");
      if (await next.isEnabled()) {
        await next.click();
        await expect(
          tab.getByTestId("pending-never-activated-nudge-bulk-actions")
        ).toHaveCount(0);
      }
    });
  });
});
