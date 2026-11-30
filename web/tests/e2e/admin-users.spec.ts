import type { Page } from "@playwright/test";
import { test, expect } from "./base";
import { loginAsAdmin, loginAsVolunteer } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";
import {
  createTestUser,
  deleteTestUsers,
} from "./helpers/test-helpers";
import { randomUUID } from "crypto";

/**
 * Locate the users list scoped to the visible instance.
 *
 * During Next.js streaming the page and its loading fallback can momentarily
 * coexist, so the same testid can appear twice and trip Playwright strict
 * mode. Matching the visible instance keeps the locator deterministic.
 */
function visibleUsersList(page: Page) {
  return page.locator('[data-testid="users-list"]:visible').first();
}

/**
 * Wait for the users section to render. It server-renders either the list or
 * the empty-state message, so once it is present exactly one of the two is
 * there and a caller can branch on which. Without this, an isVisible() check
 * that landed before the section streamed in reported "no list", sent the test
 * down the empty-state branch, and then failed on a "no users" message that
 * was never going to appear.
 */
async function waitForUsersSection(page: Page) {
  await page
    .locator('[data-testid="users-section"]:visible')
    .first()
    .waitFor({ state: "visible", timeout: 10_000 });
}

test.describe("Admin Users Management", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test.describe("Page Access and Authentication", () => {
    test("should allow admin users to access the users management page", async ({
      page,
    }) => {
      await gotoSettled(page, "/admin/users");

      // Verify we're on the admin users page
      const adminUsersPage = page.getByTestId("admin-users-page");
      await expect(adminUsersPage).toBeVisible();

      // Verify page title
      const pageTitle = page.getByRole("heading", { name: /user management/i });
      await expect(pageTitle).toBeVisible();
    });

    test("should redirect non-admin users away from admin pages", async ({
      page,
      context,
    }) => {
      // Logout and login as volunteer
      await context.clearCookies();
      await loginAsVolunteer(page);

      // Try to access admin users page
      await gotoSettled(page, "/admin/users");

      // Should be redirected away from admin page
      const currentUrl = page.url();
      expect(currentUrl).not.toContain("/admin/users");

      // Should be redirected to dashboard or login
      expect(currentUrl).toMatch(/\/(dashboard|login)/);
    });

    test("should redirect unauthenticated users to login", async ({
      page,
      context,
    }) => {
      // Clear all cookies and session storage to ensure unauthenticated state
      await context.clearCookies();

      // Try to access admin users page
      await gotoSettled(page, "/admin");

      // The redirect can land after the first paint (the admin layout streams),
      // so wait for it rather than reading the URL straight away.
      await page.waitForURL((url) => !url.pathname.startsWith("/admin"));
      const currentUrl = page.url();

      // Should either be redirected to login or not have access to admin users
      if (currentUrl.includes("/login")) {
        expect(currentUrl).toContain("/login");
        // Check for callback URL (may be encoded differently)
        // The callback URL might just be /admin instead of /admin/users due to layout redirect
        expect(currentUrl).toMatch(/callbackUrl.*admin/);
      } else {
        // Alternative: should not be on the admin users page
        expect(currentUrl).not.toContain("/admin/users");
        // Should be on dashboard, home, or similar
        expect(currentUrl).toMatch(/\/(dashboard|$)/);
      }
    });
  });

  test.describe("Page Structure and Statistics", () => {
    test("should display user statistics correctly", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      // Check that stats grid is visible
      const statsGrid = page.getByTestId("user-stats-grid");
      await expect(statsGrid).toBeVisible();

      // Check individual stat cards
      const totalUsersStat = page.getByTestId("total-users-stat");
      const volunteersStat = page.getByTestId("volunteers-stat");
      const adminsStat = page.getByTestId("admins-stat");
      const newUsersStat = page.getByTestId("new-users-stat");

      await expect(totalUsersStat).toBeVisible();
      await expect(volunteersStat).toBeVisible();
      await expect(adminsStat).toBeVisible();
      await expect(newUsersStat).toBeVisible();

      // Check that counts are numbers and visible
      const totalUsersCount = page.getByTestId("total-users-count");
      const volunteersCount = page.getByTestId("volunteers-count");
      const adminsCount = page.getByTestId("admins-count");
      const newUsersCount = page.getByTestId("new-users-count");

      await expect(totalUsersCount).toBeVisible();
      await expect(volunteersCount).toBeVisible();
      await expect(adminsCount).toBeVisible();
      await expect(newUsersCount).toBeVisible();

      // Verify counts are numeric
      const totalText = await totalUsersCount.textContent();
      const volunteersText = await volunteersCount.textContent();
      const adminsText = await adminsCount.textContent();
      const newUsersText = await newUsersCount.textContent();

      expect(totalText).toMatch(/^[\d,]+$/);
      expect(volunteersText).toMatch(/^[\d,]+$/);
      expect(adminsText).toMatch(/^[\d,]+$/);
      expect(newUsersText).toMatch(/^[\d,]+$/);
    });

    test("should display users table with proper structure", async ({
      page,
    }) => {
      await gotoSettled(page, "/admin/users");

      // Check users table
      const usersTable = page.getByTestId("users-table");
      await expect(usersTable).toBeVisible();
    });
  });

  test.describe("User List Display", () => {
    test("should display list of users with proper information", async ({
      page,
    }) => {
      await gotoSettled(page, "/admin/users");

      // Check if users list exists
      await waitForUsersSection(page);
      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        // Get all user rows
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        expect(userCount).toBeGreaterThan(0);

        // Check first user row has required elements
        const firstUserRow = userRows.first();
        await expect(firstUserRow).toBeVisible();

        // Extract user ID from the first row's testid
        const firstRowTestId = await firstUserRow.getAttribute("data-testid");
        const userId = firstRowTestId?.replace("user-row-", "");
        expect(userId).toBeTruthy();

        if (userId) {
          // Check user name
          const userName = page.getByTestId(`user-name-${userId}`);
          await expect(userName).toBeVisible();

          // Check user role badge
          const userRoleBadge = page.getByTestId(`user-role-badge-${userId}`);
          await expect(userRoleBadge).toBeVisible();
          const roleBadgeText = await userRoleBadge.textContent();
          expect(roleBadgeText).toMatch(/^(Admin|Volunteer)$/);

          // Check user email
          const userEmail = page.getByTestId(`user-email-${userId}`);
          await expect(userEmail).toBeVisible();
          const emailText = await userEmail.textContent();
          expect(emailText).toContain("@");

          // Check shifts count
          const shiftsCount = page.getByTestId(`user-shifts-count-${userId}`);
          if (await shiftsCount.isVisible()) {
            const shiftsText = await shiftsCount.textContent();
            // Extract just the number from "Xshifts" format
            const numberMatch = shiftsText?.match(/^(\d+)/);
            expect(numberMatch).toBeTruthy();
            if (numberMatch) {
              expect(numberMatch[1]).toMatch(/^\d+$/);
            }
          }

          // Check that the row has actions dropdown (role toggle and view details are now in dropdown)
          const userRow = page.getByTestId(`user-row-${userId}`);
          await expect(userRow).toBeVisible();
        }
      } else {
        // Check for no users message
        const noUsersMessage = page.getByTestId("no-users-message");
        await expect(noUsersMessage).toBeVisible();
        await expect(noUsersMessage).toContainText("No users found");
      }
    });

    test("should handle empty user list state", async ({ page }) => {
      // This test simulates a scenario where no users match filters
      await gotoSettled(page, "/admin/users?search=nonexistentuserxyz123");

      // Should show no users message
      const noUsersMessage = page.getByTestId("no-users-message");
      await expect(noUsersMessage).toBeVisible();
      await expect(noUsersMessage).toContainText("No users found");
      await expect(noUsersMessage).toContainText(
        "Try a different search or clear a filter"
      );

      // Invite first user button should not be visible when searching
      const inviteFirstUserButton = page.getByTestId(
        "invite-first-user-button"
      );
      await expect(inviteFirstUserButton).not.toBeVisible();
    });
  });

  test.describe("User Invitation", () => {
    test("should open invite user dialog", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const inviteButton = page.getByTestId("invite-user-button");
      await inviteButton.click();

      // Invite dialog should open
      const inviteDialog = page.getByTestId("invite-user-dialog");
      await expect(inviteDialog).toBeVisible();

      const dialogTitle = page.getByTestId("invite-user-dialog-title");
      await expect(dialogTitle).toBeVisible();
      await expect(dialogTitle).toContainText("Invite New User");

      // Check form elements
      const inviteForm = page.getByTestId("invite-user-form");
      await expect(inviteForm).toBeVisible();

      const emailInput = page.getByTestId("invite-email-input");
      const firstNameInput = page.getByTestId("invite-first-name-input");
      const lastNameInput = page.getByTestId("invite-last-name-input");
      const roleSelection = page.getByTestId("invite-role-selection");

      await expect(emailInput).toBeVisible();
      await expect(firstNameInput).toBeVisible();
      await expect(lastNameInput).toBeVisible();
      await expect(roleSelection).toBeVisible();

      // Check role options
      const volunteerRole = page.getByTestId("invite-role-volunteer");
      const adminRole = page.getByTestId("invite-role-admin");
      await expect(volunteerRole).toBeVisible();
      await expect(adminRole).toBeVisible();

      // Check action buttons
      const cancelButton = page.getByTestId("invite-cancel-button");
      const submitButton = page.getByTestId("invite-submit-button");
      await expect(cancelButton).toBeVisible();
      await expect(submitButton).toBeVisible();

      // Close dialog
      await cancelButton.click();
      await expect(inviteDialog).not.toBeVisible();
    });

    test("should validate required fields in invite form", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const inviteButton = page.getByTestId("invite-user-button");
      await inviteButton.click();

      const inviteDialog = page.getByTestId("invite-user-dialog");
      await expect(inviteDialog).toBeVisible();

      // Try to submit empty form
      const submitButton = page.getByTestId("invite-submit-button");
      await submitButton.click();

      // Email field should show validation error
      const emailInput = page.getByTestId("invite-email-input");
      const emailError = await emailInput.evaluate(
        (el: HTMLInputElement) => el.validationMessage
      );
      expect(emailError).toBeTruthy();
    });

    test("should fill out invite form correctly", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const inviteButton = page.getByTestId("invite-user-button");
      await inviteButton.click();

      const inviteDialog = page.getByTestId("invite-user-dialog");
      await expect(inviteDialog).toBeVisible();

      // Fill out form
      const emailInput = page.getByTestId("invite-email-input");
      const firstNameInput = page.getByTestId("invite-first-name-input");
      const lastNameInput = page.getByTestId("invite-last-name-input");
      const adminRole = page.getByTestId("invite-role-admin");

      await emailInput.fill("newuser@example.com");
      await firstNameInput.fill("New");
      await lastNameInput.fill("User");
      await adminRole.click();

      // Verify form fields are filled
      await expect(emailInput).toHaveValue("newuser@example.com");
      await expect(firstNameInput).toHaveValue("New");
      await expect(lastNameInput).toHaveValue("User");
      await expect(adminRole).toBeChecked();

      // Cancel without submitting
      const cancelButton = page.getByTestId("invite-cancel-button");
      await cancelButton.click();
      await expect(inviteDialog).not.toBeVisible();
    });

    test("should successfully invite a new user", async ({ page }) => {
      const inviteEmail = `invite-test-${randomUUID().slice(0, 8)}@example.com`;

      await gotoSettled(page, "/admin/users");

      const inviteButton = page.getByTestId("invite-user-button");
      await inviteButton.click();

      const inviteDialog = page.getByTestId("invite-user-dialog");
      await expect(inviteDialog).toBeVisible();

      // Fill out form
      const emailInput = page.getByTestId("invite-email-input");
      const firstNameInput = page.getByTestId("invite-first-name-input");
      const lastNameInput = page.getByTestId("invite-last-name-input");

      await emailInput.fill(inviteEmail);
      await firstNameInput.fill("Invite");
      await lastNameInput.fill("TestUser");

      // Submit the form
      const submitButton = page.getByTestId("invite-submit-button");
      await submitButton.click();

      // Should show success toast
      const successToast = page.locator("[data-sonner-toast]").first();
      await expect(successToast).toBeVisible({ timeout: 10000 });

      // Dialog should close
      await expect(inviteDialog).not.toBeVisible();

      // Clean up the invited user
      await deleteTestUsers(page, [inviteEmail]);
    });
  });

  test.describe("User Navigation and Details", () => {
    test("should navigate to user details page", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        if (userCount > 0) {
          const firstRowTestId = await userRows
            .first()
            .getAttribute("data-testid");
          const userId = firstRowTestId?.replace("user-row-", "");

          if (userId) {
            // Two ways to navigate to user details:
            // 1. Click the row directly (avoiding the actions button area)
            // 2. Use the dropdown menu "View Details" option

            // Option 1: Click on the row (avoiding the actions button area)
            const userRow = page.getByTestId(`user-row-${userId}`);

            // Click on the user name cell to trigger navigation
            const userNameCell = userRow.getByTestId(`user-name-${userId}`);
            await userNameCell.click();

            // Should navigate to user details page
            await page.waitForURL(new RegExp(`/admin/volunteers/${userId}\\?from=`), {
              timeout: 10000,
            });

            const currentUrl = page.url();
            expect(currentUrl).toContain(`/admin/volunteers/${userId}`);
          }
        }
      }
    });
  });

  test.describe("User Deletion", () => {
    test("should display user actions dropdown with delete option", async ({
      page,
    }) => {
      await gotoSettled(page, "/admin/users");

      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        if (userCount > 0) {
          const firstRowTestId = await userRows
            .first()
            .getAttribute("data-testid");
          const userId = firstRowTestId?.replace("user-row-", "");

          if (userId) {
            // Click on the actions dropdown
            const actionsButton = page.getByTestId(`user-actions-${userId}`);
            await expect(actionsButton).toBeVisible();
            await actionsButton.click();

            // Verify dropdown menu items
            const viewDetailsOption = page.getByTestId(`view-user-${userId}`);
            const deleteUserOption = page.getByTestId(`delete-user-${userId}`);

            await expect(viewDetailsOption).toBeVisible();
            await expect(deleteUserOption).toBeVisible();
            await expect(deleteUserOption).toContainText("Delete User");

            // Close dropdown by clicking elsewhere
            await page.keyboard.press("Escape");
          }
        }
      }
    });

    test("should open delete confirmation dialog", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        if (userCount > 0) {
          const firstRowTestId = await userRows
            .first()
            .getAttribute("data-testid");
          const userId = firstRowTestId?.replace("user-row-", "");

          if (userId) {
            // Open actions dropdown
            const actionsButton = page.getByTestId(`user-actions-${userId}`);
            await actionsButton.click();

            // Click delete option
            const deleteUserOption = page.getByTestId(`delete-user-${userId}`);
            await deleteUserOption.click();

            // Verify delete dialog opens
            const deleteDialog = page.locator('[role="dialog"]').filter({
              hasText: "Delete User",
            });
            await expect(deleteDialog).toBeVisible();

            // Check dialog content
            await expect(deleteDialog).toContainText("permanently delete");
            await expect(deleteDialog).toContainText(
              "This action cannot be undone"
            );
            await expect(deleteDialog).toContainText("Warning:");
            await expect(deleteDialog).toContainText("Profile information");
            await expect(deleteDialog).toContainText(
              "Shift signups and history"
            );

            // Check form elements
            const emailInput = page.getByTestId("delete-user-email-input");
            const cancelButton = page.getByTestId("delete-user-cancel-button");
            const confirmButton = page.getByTestId(
              "delete-user-confirm-button"
            );

            await expect(emailInput).toBeVisible();
            await expect(cancelButton).toBeVisible();
            await expect(confirmButton).toBeVisible();

            // Confirm button should be disabled initially
            await expect(confirmButton).toBeDisabled();

            // Cancel the dialog
            await cancelButton.click();
            await expect(deleteDialog).not.toBeVisible();
          }
        }
      }
    });

    test("should validate email confirmation requirement", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        if (userCount > 0) {
          const firstRowTestId = await userRows
            .first()
            .getAttribute("data-testid");
          const userId = firstRowTestId?.replace("user-row-", "");

          if (userId) {
            // Get user's email from the table
            const userEmail = page.getByTestId(`user-email-${userId}`);
            const emailText = await userEmail.textContent();
            expect(emailText).toBeTruthy();

            // Open delete dialog
            const actionsButton = page.getByTestId(`user-actions-${userId}`);
            await actionsButton.click();
            const deleteUserOption = page.getByTestId(`delete-user-${userId}`);
            await deleteUserOption.click();

            const deleteDialog = page.locator('[role="dialog"]').filter({
              hasText: "Delete User",
            });
            await expect(deleteDialog).toBeVisible();

            const emailInput = page.getByTestId("delete-user-email-input");
            const confirmButton = page.getByTestId(
              "delete-user-confirm-button"
            );

            // Test with wrong email
            await emailInput.fill("wrong@email.com");
            await expect(confirmButton).toBeDisabled();

            // Test with correct email (extract from emailText)
            if (emailText) {
              await emailInput.clear();
              await emailInput.fill(emailText);
              await expect(confirmButton).not.toBeDisabled();
            }

            // Cancel the dialog
            const cancelButton = page.getByTestId("delete-user-cancel-button");
            await cancelButton.click();
          }
        }
      }
    });

    test("should handle delete API errors gracefully", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      const usersList = visibleUsersList(page);

      if (await usersList.isVisible()) {
        const userRows = page.locator("[data-testid^='user-row-']");
        const userCount = await userRows.count();

        if (userCount > 0) {
          const firstRowTestId = await userRows
            .first()
            .getAttribute("data-testid");
          const userId = firstRowTestId?.replace("user-row-", "");

          if (userId) {
            // Mock API to return error
            await page.route(`**/api/admin/users/${userId}`, (route) => {
              if (route.request().method() === "DELETE") {
                route.fulfill({
                  status: 500,
                  contentType: "application/json",
                  body: JSON.stringify({ error: "Internal server error" }),
                });
              } else {
                route.continue();
              }
            });

            // Get user's email
            const userEmail = page.getByTestId(`user-email-${userId}`);
            const emailText = await userEmail.textContent();

            if (emailText) {
              // Open delete dialog
              const actionsButton = page.getByTestId(`user-actions-${userId}`);
              await actionsButton.click();
              const deleteUserOption = page.getByTestId(
                `delete-user-${userId}`
              );
              await deleteUserOption.click();

              const deleteDialog = page.locator('[role="dialog"]').filter({
                hasText: "Delete User",
              });
              await expect(deleteDialog).toBeVisible();

              // Fill in correct email and confirm
              const emailInput = page.getByTestId("delete-user-email-input");
              const confirmButton = page.getByTestId(
                "delete-user-confirm-button"
              );

              await emailInput.fill(emailText);
              await confirmButton.click();

              // Should show error message
              await expect(deleteDialog).toContainText("Internal server error");

              // Dialog should remain open
              await expect(deleteDialog).toBeVisible();
            }

            // Clean up route
            await page.unroute(`**/api/admin/users/${userId}`);
          }
        }
      }
    });

    test("should successfully delete a user", async ({ page }) => {
      const deleteEmail = `delete-test-${randomUUID().slice(0, 8)}@example.com`;

      // Create a dedicated test user for deletion
      await createTestUser(page, deleteEmail, "VOLUNTEER", {
        firstName: "Delete",
        lastName: "TestUser",
      });

      await gotoSettled(page, "/admin/users");
      await page.waitForLoadState("load");

      // Search for the test user
      const searchInput = page.getByTestId("search-input");
      if (await searchInput.isVisible()) {
        await searchInput.fill(deleteEmail);
        await page.waitForTimeout(1000);
      }

      // Find the user row
      const userRows = page.locator("[data-testid^='user-row-']");
      const rowCount = await userRows.count();

      let targetUserId: string | null = null;
      for (let i = 0; i < rowCount; i++) {
        const row = userRows.nth(i);
        const rowText = await row.textContent();
        if (rowText?.includes("Delete") && rowText?.includes("TestUser")) {
          const testIdAttr = await row.getAttribute("data-testid");
          targetUserId = testIdAttr?.replace("user-row-", "") || null;
          break;
        }
      }

      if (targetUserId) {
        // Open actions dropdown
        const actionsButton = page.getByTestId(
          `user-actions-${targetUserId}`
        );
        await actionsButton.click();

        // Click delete option
        const deleteOption = page.getByTestId(
          `delete-user-${targetUserId}`
        );
        await deleteOption.click();

        // Delete dialog should appear
        const deleteDialog = page.locator('[role="dialog"]').filter({
          hasText: "Delete User",
        });
        await expect(deleteDialog).toBeVisible();

        // Fill in email confirmation
        const emailInput = page.getByTestId("delete-user-email-input");
        await emailInput.fill(deleteEmail);

        // Click confirm delete
        const confirmButton = page.getByTestId(
          "delete-user-confirm-button"
        );
        await confirmButton.click();

        // Should show success (toast or dialog closes)
        await expect(deleteDialog).not.toBeVisible({ timeout: 10000 });
      } else {
        // Cleanup in case user was created but not found in list
        await deleteTestUsers(page, [deleteEmail]);
      }
    });

    test("should prevent self-deletion", async ({ page }) => {
      await gotoSettled(page, "/admin/users");

      // This test would need to identify the current admin user
      // and verify they cannot delete themselves
      // The implementation would depend on how we identify the current user
      // in the test environment

      const usersList = visibleUsersList(page);
      await expect(usersList).toBeVisible();

      // In a complete implementation, we would:
      // 1. Find the current admin user's row
      // 2. Verify the delete option is either not available or shows an error
      // 3. Test that the API returns an appropriate error message
    });
  });

  test.describe("Location Filtering", () => {
    test("location filter matches selected locations and can narrow to default only", async ({
      page,
    }) => {
      const uniqueId = randomUUID().slice(0, 8);
      const searchPrefix = `locscope-${uniqueId}`;
      // Glen Innes is only in this user's selected (available) locations
      const availableOnlyEmail = `${searchPrefix}-avail@example.com`;
      // Glen Innes is this user's default location
      const defaultEmail = `${searchPrefix}-default@example.com`;
      // Glen Innes stored in the legacy plain-text format instead of JSON
      const legacyEmail = `${searchPrefix}-legacy@example.com`;

      await createTestUser(page, availableOnlyEmail, "ADMIN", {
        defaultLocation: "Wellington",
        availableLocations: '["Wellington","Glen Innes"]',
      });
      await createTestUser(page, defaultEmail, "VOLUNTEER", {
        defaultLocation: "Glen Innes",
      });
      await createTestUser(page, legacyEmail, "VOLUNTEER", {
        defaultLocation: "Wellington",
        availableLocations: "Glen Innes",
      });

      try {
        await page.goto(
          `/admin/users?search=${searchPrefix}&location=Glen%20Innes`
        );

        const usersSection = page.getByTestId("users-section");

        // Default scope matches default OR selected locations, so all show
        await expect(
          usersSection.getByText(availableOnlyEmail).first()
        ).toBeVisible();
        await expect(usersSection.getByText(defaultEmail).first()).toBeVisible();
        await expect(usersSection.getByText(legacyEmail).first()).toBeVisible();

        // Narrow to default location only
        const scopeCheckbox = page
          .locator('[data-testid="location-scope-checkbox"]:visible')
          .first();
        await scopeCheckbox.click();
        await expect(page).toHaveURL(/locationScope=default/);

        await expect(usersSection.getByText(defaultEmail).first()).toBeVisible();
        await expect(usersSection.getByText(availableOnlyEmail)).toHaveCount(0);
        await expect(usersSection.getByText(legacyEmail)).toHaveCount(0);

        // Unchecking widens the match again
        await page
          .locator('[data-testid="location-scope-checkbox"]:visible')
          .first()
          .click();
        await expect(page).not.toHaveURL(/locationScope/);
        await expect(
          usersSection.getByText(availableOnlyEmail).first()
        ).toBeVisible();

        // Sorting by shifts switches to the raw SQL query path, which must
        // apply the same scope rules
        await page.goto(
          `/admin/users?search=${searchPrefix}&location=Glen%20Innes&sortBy=signups&sortOrder=desc`
        );
        await expect(
          usersSection.getByText(availableOnlyEmail).first()
        ).toBeVisible();
        await expect(usersSection.getByText(defaultEmail).first()).toBeVisible();
        await expect(usersSection.getByText(legacyEmail).first()).toBeVisible();

        await page.goto(
          `/admin/users?search=${searchPrefix}&location=Glen%20Innes&sortBy=signups&sortOrder=desc&locationScope=default`
        );
        await expect(usersSection.getByText(defaultEmail).first()).toBeVisible();
        await expect(usersSection.getByText(availableOnlyEmail)).toHaveCount(0);
        await expect(usersSection.getByText(legacyEmail)).toHaveCount(0);
      } finally {
        await deleteTestUsers(page, [
          availableOnlyEmail,
          defaultEmail,
          legacyEmail,
        ]);
      }
    });
  });
});
