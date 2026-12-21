import { test, expect } from "./base";
import type { Page } from "@playwright/test";
import { randomUUID } from "crypto";
import { loginAsAdmin } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";
import { selectOption } from "./helpers/select";

/**
 * Adding a pop-up venue from the Single Shift form, without a trip to the
 * Locations page. Each venue keeps its own name and address so past shifts
 * never change, which is why a name clash is refused rather than overwritten.
 */
test.describe("Pop-up venue from shift creation", () => {
  const venueName = `Pop-up Hall ${randomUUID().slice(0, 8)}`;
  const venueAddress = "12 Kent Terrace, Mount Victoria, Wellington";

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await gotoSettled(page, "/admin/shifts/new?tab=single");
  });

  test.afterAll(async ({ browser }) => {
    // Locations only soft-delete; disabling keeps it out of every dropdown.
    const page = await browser.newPage();
    await loginAsAdmin(page);
    const response = await page.request.get("/api/admin/locations");
    if (response.ok()) {
      const locations: { id: string; name: string }[] = await response.json();
      for (const location of locations.filter((l) => l.name === venueName)) {
        await page.request.delete(`/api/admin/locations/${location.id}`);
      }
    }
    await page.close();
  });

  async function openPopupVenueDialog(page: Page) {
    await selectOption(page.getByTestId("shift-location-select"), {
      name: "New pop-up venue...",
    });
    const dialog = page.getByTestId("popup-venue-dialog");
    await expect(dialog).toBeVisible();
    return dialog;
  }

  test("adds a venue, selects it, then refuses a clashing name and reuses a matching one", async ({
    page,
  }) => {
    test.setTimeout(60000);

    // Add the venue: it becomes the shift's location, with its address shown
    let dialog = await openPopupVenueDialog(page);
    await dialog.getByTestId("popup-venue-name-input").fill(venueName);
    await dialog.getByTestId("popup-venue-address-input").fill(venueAddress);
    await dialog.getByTestId("popup-venue-submit").click();

    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("shift-location-select")).toHaveText(
      venueName
    );
    await expect(page.getByTestId("shift-location-address")).toHaveText(
      venueAddress
    );
    await expect(page.locator('input[name="location"]')).toHaveValue(
      venueName
    );
    // The dialog sits inside the shift form: saving the venue must not submit
    // that form too (it would redirect with a validation error).
    await expect(page).toHaveURL(/\/admin\/shifts\/new\?tab=single$/);

    // It is listed under pop-up venues from now on
    await page.getByTestId("shift-location-select").click();
    const listbox = page.getByRole("listbox");
    await expect(listbox.getByText("Pop-up venues")).toBeVisible();
    await expect(
      listbox.getByRole("option", { name: venueName })
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Same name somewhere else: refused, so past shifts keep their address
    dialog = await openPopupVenueDialog(page);
    await dialog
      .getByTestId("popup-venue-name-input")
      .fill(venueName.toLowerCase());
    await dialog
      .getByTestId("popup-venue-address-input")
      .fill("7 Beauchamp Street, Karori");
    await dialog.getByTestId("popup-venue-submit").click();
    await expect(dialog.getByTestId("popup-venue-name-error")).toContainText(
      venueAddress
    );

    // Same name and address: the existing venue is selected, nothing new made
    await dialog
      .getByTestId("popup-venue-address-input")
      .fill("12 kent terrace mount victoria wellington");
    await dialog.getByTestId("popup-venue-submit").click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("shift-location-select")).toHaveText(
      venueName
    );
    await expect(page.getByTestId("shift-location-address")).toHaveText(
      venueAddress
    );
  });

  test("checks both fields before sending anything", async ({ page }) => {
    const dialog = await openPopupVenueDialog(page);
    await dialog.getByTestId("popup-venue-submit").click();

    await expect(dialog.getByTestId("popup-venue-name-error")).toBeVisible();
    await expect(dialog.getByText("Enter the address volunteers should go to.")).toBeVisible();
    await expect(dialog.getByTestId("popup-venue-name-input")).toBeFocused();

    // Typing clears that field's message
    await dialog.getByTestId("popup-venue-name-input").fill("Somewhere");
    await expect(dialog.getByTestId("popup-venue-name-error")).toBeHidden();

    // Cancel leaves the shift's location untouched
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('input[name="location"]')).toHaveValue("");
  });
});
