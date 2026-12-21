import { test, expect } from "./base";
import { loginAsVolunteer, loginAsAdmin } from "./helpers/auth";

test.describe("Home Page", () => {
  test.describe("Unauthenticated User Experience", () => {
    test("should display home page with all main elements", async ({
      page,
    }) => {
      // Navigate to home page
      await page.goto("/");
      await page.waitForLoadState("load");

      // Verify we're on the home page (not redirected)
      await expect(page).toHaveURL("/");

      // Check main page container
      const homePage = page.getByTestId("home-page");
      await expect(homePage).toBeVisible();

      // Check hero section
      const heroSection = page.getByTestId("hero-section");
      await expect(heroSection).toBeVisible();

      // Check main title
      const heroTitle = page.getByTestId("hero-title");
      await expect(heroTitle).toBeVisible();
      await expect(heroTitle).toContainText(
        "There's a seat with your name on it"
      );

      // Check hero description
      const heroDescription = page.getByTestId("hero-description");
      await expect(heroDescription).toBeVisible();
      await expect(heroDescription).toContainText(
        "Everybody Eats is an innovative, charitable restaurant"
      );

      // Check hero action buttons
      const heroActions = page.getByTestId("hero-actions");
      await expect(heroActions).toBeVisible();

      const browsShiftsButton = page.getByTestId("hero-browse-shifts-button");
      await expect(browsShiftsButton).toBeVisible();
      await expect(browsShiftsButton).toContainText("Browse volunteer shifts");

      const joinVolunteerButton = page.getByTestId(
        "hero-join-volunteer-button"
      );
      await expect(joinVolunteerButton).toBeVisible();
      await expect(joinVolunteerButton).toContainText("Join as volunteer");
    });

    test("should display hero image", async ({ page }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      // Check hero image (on desktop)
      const heroImage = page.getByTestId("hero-image");
      // Hero image is hidden on mobile, so we check if it exists
      if (await heroImage.isVisible()) {
        await expect(heroImage).toHaveAttribute(
          "alt",
          "People enjoying meals together at Everybody Eats restaurant"
        );
      }
    });

    test("should display features section", async ({ page }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      // Check features section
      const featuresSection = page.getByTestId("features-section");
      await expect(featuresSection).toBeVisible();

      // Check individual feature cards
      const communityImpact = page.getByTestId("feature-community-impact");
      await expect(communityImpact).toBeVisible();
      await expect(communityImpact).toContainText("Community Impact");

      const flexibleScheduling = page.getByTestId(
        "feature-flexible-scheduling"
      );
      await expect(flexibleScheduling).toBeVisible();
      await expect(flexibleScheduling).toContainText("Flexible Scheduling");

      const meaningfulWork = page.getByTestId("feature-meaningful-work");
      await expect(meaningfulWork).toBeVisible();
      await expect(meaningfulWork).toContainText("Meaningful Work");
    });

    test("should display impact stats section", async ({ page }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const statsSection = page.getByTestId("stats-section");
      await expect(statsSection).toBeVisible();
      await expect(statsSection).toContainText("Volunteers strong");
      await expect(statsSection).toContainText("Meals served");
      await expect(statsSection).toContainText("Hours of mahi");
    });

    test("should display mobile app section with store links", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const appSection = page.getByTestId("app-section");
      await expect(appSection).toBeVisible();

      const appTitle = page.getByTestId("app-section-title");
      await expect(appTitle).toContainText("Take the mahi with you");

      const appStoreBadge = page.getByTestId("app-store-badge");
      await expect(appStoreBadge).toBeVisible();
      await expect(appStoreBadge).toHaveAttribute(
        "href",
        "https://apps.apple.com/nz/app/everybody-eats-nz/id6760931588"
      );

      const googlePlayBadge = page.getByTestId("google-play-badge");
      await expect(googlePlayBadge).toBeVisible();
      await expect(googlePlayBadge).toHaveAttribute(
        "href",
        "https://play.google.com/store/apps/details?id=com.everybodyeats.app"
      );
    });

    test("should display final call-to-action section for unauthenticated users", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      // Check final CTA section
      const finalCtaSection = page.getByTestId("final-cta-section");
      await expect(finalCtaSection).toBeVisible();

      const finalCtaTitle = page.getByTestId("final-cta-title");
      await expect(finalCtaTitle).toBeVisible();
      await expect(finalCtaTitle).toContainText("Ready to Make a Difference?");

      // Check final CTA buttons (only visible for unauthenticated users)
      const finalCtaButtons = page.getByTestId("final-cta-buttons");
      await expect(finalCtaButtons).toBeVisible();

      const getStartedButton = page.getByTestId("final-get-started-button");
      await expect(getStartedButton).toBeVisible();
      await expect(getStartedButton).toContainText("Get Started");

      const signInButton = page.getByTestId("final-sign-in-button");
      await expect(signInButton).toBeVisible();
      await expect(signInButton).toContainText("Sign in");
    });

    test("should navigate to shifts page from hero browse button", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const browseShiftsButton = page.getByTestId("hero-browse-shifts-button");
      await expect(browseShiftsButton).toBeVisible();
      await browseShiftsButton.click();
      await page.waitForLoadState("load");

      await expect(page).toHaveURL("/shifts");
    });

    test("should navigate to registration page from hero join button", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const joinVolunteerButton = page.getByTestId(
        "hero-join-volunteer-button"
      );
      await expect(joinVolunteerButton).toBeVisible();
      await joinVolunteerButton.click();
      await page.waitForLoadState("load");

      // /register is client-rendered via next/link (no "load" event on
      // navigation), and in CI the Next.js dev server JIT-compiles the route
      // on its first hit in a shard, which can exceed the default 5s
      // assertion timeout. Give this specific assertion more headroom.
      await expect(page).toHaveURL("/register", { timeout: 15000 });
    });

    test("should navigate to registration page from final get started button", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const getStartedButton = page.getByTestId("final-get-started-button");
      await expect(getStartedButton).toBeVisible();
      await getStartedButton.click();
      await page.waitForLoadState("load");

      await expect(page).toHaveURL("/register");
    });

    test("should navigate to login page from final sign in button", async ({
      page,
    }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      const signInButton = page.getByTestId("final-sign-in-button");
      await expect(signInButton).toBeVisible();
      await signInButton.click();
      await page.waitForLoadState("load");

      await expect(page).toHaveURL("/login");
    });

    test("should be responsive on mobile viewport", async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });
      await page.goto("/");
      await page.waitForLoadState("load");

      // Check that main elements are still visible and accessible
      const heroTitle = page.getByTestId("hero-title");
      await expect(heroTitle).toBeVisible();

      const heroActions = page.getByTestId("hero-actions");
      await expect(heroActions).toBeVisible();

      const featuresSection = page.getByTestId("features-section");
      await expect(featuresSection).toBeVisible();

      const ctaSection = page.getByTestId("cta-section");
      await expect(ctaSection).toBeVisible();

      // The scrolling photo rows stay on mobile
      const heroMosaic = page.getByTestId("hero-mosaic");
      await expect(heroMosaic).toBeVisible();
    });

    test("should stop the photo drift when reduced motion is requested", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      await page.waitForLoadState("load");

      const row = page.locator(".mosaic-row").first();
      await expect(row).toHaveCSS("animation-name", "none");
    });

    test("should have proper accessibility attributes", async ({ page }) => {
      await page.goto("/");
      await page.waitForLoadState("load");

      // Check that the main title is properly marked as heading
      const heroTitle = page.getByTestId("hero-title");
      await expect(heroTitle).toHaveRole("heading");

      // Check that action buttons are properly labeled
      const browseShiftsButton = page.getByTestId("hero-browse-shifts-button");
      await expect(browseShiftsButton).toBeVisible();
      await expect(browseShiftsButton).toHaveAttribute("href", "/shifts");

      const joinVolunteerButton = page.getByTestId(
        "hero-join-volunteer-button"
      );
      await expect(joinVolunteerButton).toBeVisible();
      await expect(joinVolunteerButton).toHaveAttribute("href", "/register");

      // Check image alt text
      const heroImage = page.getByTestId("hero-image");
      if (await heroImage.isVisible()) {
        await expect(heroImage).toHaveAttribute(
          "alt",
          /people enjoying meals/i
        );
      }
    });

    test("should handle loading states gracefully", async ({ page }) => {
      await page.goto("/");

      // Wait for the main content to be visible
      const homePage = page.getByTestId("home-page");
      await expect(homePage).toBeVisible({ timeout: 10000 });

      // Check that no error messages are displayed
      const errorMessage = page.getByText(/error|failed|something went wrong/i);
      await expect(errorMessage).not.toBeVisible();
    });
  });

  test.describe("Authenticated User Experience", () => {
    test("should redirect volunteer users to dashboard", async ({ page }) => {
      await loginAsVolunteer(page);

      // Try to navigate to home page
      await page.goto("/");
      await page.waitForLoadState("load");

      // Should be redirected to dashboard
      await expect(page).toHaveURL("/dashboard");
    });

    test("should redirect admin users to admin dashboard", async ({ page }) => {
      await loginAsAdmin(page);

      // Try to navigate to home page
      await page.goto("/");
      await page.waitForLoadState("load");

      // Should be redirected to admin dashboard
      await expect(page).toHaveURL("/admin");
    });

    test("should handle redirect on direct home page access for authenticated users", async ({
      page,
    }) => {
      await loginAsVolunteer(page);

      // Navigate directly to home page multiple times
      for (let i = 0; i < 3; i++) {
        await page.goto("/");
        await page.waitForLoadState("load");
        await expect(page).toHaveURL("/dashboard");
      }
    });
  });
});
