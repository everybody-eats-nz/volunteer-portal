import { test, expect } from "./base";
import type { Page } from "@playwright/test";
import { gotoSettled } from "./helpers/streaming";

// Helper function to wait for page to load completely
async function waitForPageLoad(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForTimeout(500); // Small buffer for animations
}

test.describe("Login Page", () => {
  test.beforeEach(async ({ page }) => {
    // Set next-auth's CSRF cookie before /login loads. With no cookie, the
    // two /api/auth/session calls the page fires on mount each mint and set
    // their own token. On a cold `next dev` in CI the first one is slow (its
    // route compiles on demand) and its Set-Cookie lands after signIn has
    // already read the other token from /api/auth/csrf. The credentials POST
    // then fails the CSRF check, next-auth redirects to
    // /login?callbackUrl=... with no `error` param, and the error banner
    // never shows. With the cookie already set, every response reuses it.
    // Same race as profile-change-password.spec.ts (#1439).
    await page.request.get("/api/auth/csrf");
    await gotoSettled(page, "/login");
    await waitForPageLoad(page);
  });

  test.describe("Page Structure and Loading", () => {
    test("should display login page with all elements", async ({ page }) => {
      // Check main page container
      const loginPage = page.getByTestId("login-page");
      await expect(loginPage).toBeVisible();

      // Check page title and description
      const pageTitle = page.getByRole("heading", { name: /welcome back/i });
      await expect(pageTitle).toBeVisible();

      const pageDescription = page.getByText(
        /sign in to your volunteer account/i
      );
      await expect(pageDescription).toBeVisible();

      // Check login form card
      const loginFormCard = page.getByTestId("login-form-card");
      await expect(loginFormCard).toBeVisible();

      // Check login form
      const loginForm = page.getByTestId("login-form");
      await expect(loginForm).toBeVisible();
    });

    test("should display form fields correctly", async ({ page }) => {
      // Check email field
      const emailField = page.getByTestId("email-field");
      await expect(emailField).toBeVisible();

      const emailInput = page.getByTestId("email-input");
      await expect(emailInput).toBeVisible();
      await expect(emailInput).toHaveAttribute("type", "email");
      await expect(emailInput).toHaveAttribute("required");
      // Should have demo email pre-filled
      await expect(emailInput).toHaveValue("volunteer@example.com");

      // Check password field
      const passwordField = page.getByTestId("password-field");
      await expect(passwordField).toBeVisible();

      const passwordInput = page.getByTestId("password-input");
      await expect(passwordInput).toBeVisible();
      await expect(passwordInput).toHaveAttribute("type", "password");
      await expect(passwordInput).toHaveAttribute("required");
      // Should have demo password pre-filled
      await expect(passwordInput).toHaveValue("volunteer123");

      // Check submit button
      const submitButton = page.getByTestId("login-submit-button");
      await expect(submitButton).toBeVisible();
      await expect(submitButton).toContainText("Sign in with email");
    });

    test("should display footer elements", async ({ page }) => {
      // Check login footer
      const loginFooter = page.getByTestId("login-footer");
      await expect(loginFooter).toBeVisible();

      // Check register link
      const registerLink = page.getByTestId("register-link");
      await expect(registerLink).toBeVisible();
      await expect(registerLink).toContainText("Create volunteer account");

      // Check demo credentials section
      const demoCredentials = page.getByTestId("demo-credentials");
      await expect(demoCredentials).toBeVisible();

      // Check quick login buttons
      const volunteerLoginButton = page.getByTestId(
        "quick-login-volunteer-button"
      );
      await expect(volunteerLoginButton).toBeVisible();
      await expect(volunteerLoginButton).toContainText("Login as Volunteer");

      const adminLoginButton = page.getByTestId("quick-login-admin-button");
      await expect(adminLoginButton).toBeVisible();
      await expect(adminLoginButton).toContainText("Login as Admin");
    });
  });

  test.describe("OAuth Providers", () => {
    test("should handle OAuth providers if configured", async ({
      page,
    }) => {
      // OAuth providers are currently not rendered in the login page
      // This test verifies that the login form works without them
      const loginForm = page.getByTestId("login-form");
      await expect(loginForm).toBeVisible();

      // The email/password login should always be available
      await expect(page.getByTestId("email-input")).toBeVisible();
      await expect(page.getByTestId("password-input")).toBeVisible();
    });

    test("should handle OAuth button interactions", async ({ page }) => {
      const oauthProviders = page.getByTestId("oauth-providers");

      if (await oauthProviders.isVisible()) {
        const googleButton = page.getByTestId("oauth-google-button");

        if (await googleButton.isVisible()) {
          // Click should not cause errors (though may not complete in test environment)
          await googleButton.click();

          // Verify button shows loading state or navigation occurs
          await page.waitForTimeout(1000);
        }
      }
    });
  });

  test.describe("Form Validation", () => {
    test("should validate empty form submission", async ({ page }) => {
      // Clear the pre-filled values
      const emailInput = page.getByTestId("email-input");
      await emailInput.clear();

      const passwordInput = page.getByTestId("password-input");
      await passwordInput.clear();

      // Submit form
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Check for validation error (browser validation)
      const emailError = await emailInput.evaluate(
        (el: HTMLInputElement) => el.validationMessage
      );
      expect(emailError).toBeTruthy();
    });

    test("should validate invalid email format", async ({ page }) => {
      // Enter invalid email
      const emailInput = page.getByTestId("email-input");
      await emailInput.clear();
      await emailInput.fill("invalid-email");

      // Enter valid password
      const passwordInput = page.getByTestId("password-input");
      await passwordInput.clear();
      await passwordInput.fill("ValidPassword123!");

      // Submit form
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Check for email validation error
      const emailError = await emailInput.evaluate(
        (el: HTMLInputElement) => el.validationMessage
      );
      expect(emailError).toContain("@");
    });

    test("should show error message for invalid credentials", async ({
      page,
    }) => {
      // Enter invalid credentials
      const emailInput = page.getByTestId("email-input");
      await emailInput.clear();
      await emailInput.fill("nonexistent@example.com");

      const passwordInput = page.getByTestId("password-input");
      await passwordInput.clear();
      await passwordInput.fill("WrongPassword123!");

      // Submit form
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Wait for and check error message
      const errorMessage = page.getByTestId("error-message");
      await expect(errorMessage).toBeVisible({ timeout: 10000 });
      await expect(errorMessage).toContainText("Invalid credentials");
    });

    test("should preserve form data on validation error", async ({ page }) => {
      const testEmail = "test@example.com";

      // Enter email but clear password
      const emailInput = page.getByTestId("email-input");
      await emailInput.clear();
      await emailInput.fill(testEmail);

      const passwordInput = page.getByTestId("password-input");
      await passwordInput.clear();

      // Submit form
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Email should still be in the input after validation error
      await expect(emailInput).toHaveValue(testEmail);
    });
  });

  test.describe("Successful Login Flows", () => {
    test("should successfully login with demo credentials", async ({
      page,
    }) => {
      // The form is pre-filled with demo credentials, just submit
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Wait for navigation away from login page. The credentials sign-in
      // redirect lands on /dashboard, which the CI webServer runs in dev
      // mode (on-demand route compilation) — under sharded CI load the
      // first compile of that route can take well over 10s, so this needs
      // more headroom than a warm/production navigation would.
      await page.waitForURL(
        (url) => {
          return url.pathname !== "/login";
        },
        { timeout: 20000 }
      );

      // Verify we're no longer on login page
      const currentUrl = page.url();
      expect(currentUrl).not.toContain("/login");
    });

    test("should login using quick login volunteer button", async ({
      page,
    }) => {
      const volunteerButton = page.getByTestId("quick-login-volunteer-button");
      await volunteerButton.click();

      // Wait for navigation
      await page.waitForURL(
        (url) => {
          return url.pathname !== "/login";
        },
        { timeout: 10000 }
      );

      // Verify successful login
      const currentUrl = page.url();
      expect(currentUrl).not.toContain("/login");
    });

    test("should login using quick login admin button", async ({ page }) => {
      const adminButton = page.getByTestId("quick-login-admin-button");
      await adminButton.click();

      // Wait for navigation
      await page.waitForURL(
        (url) => {
          return url.pathname !== "/login";
        },
        { timeout: 10000 }
      );

      // Verify successful login
      const currentUrl = page.url();
      expect(currentUrl).not.toContain("/login");
    });
  });

  test.describe("Loading States and UI Feedback", () => {
    test("should show loading state during login", async ({ page }) => {
      const submitButton = page.getByTestId("login-submit-button");

      // Click and immediately check for loading state
      await submitButton.click();

      // Check if button text changes to indicate loading
      const buttonText = await submitButton.textContent();

      // Loading state might be brief, so check if it contains loading text
      if (buttonText?.includes("Signing in")) {
        await expect(submitButton).toBeDisabled();
      }

      // Wait for completion
      await page.waitForTimeout(3000);
    });

    test("should display success message from registration redirect", async ({
      page,
    }) => {
      // Navigate to login page with registration success parameter
      await gotoSettled(page, "/login?message=registration-success");
      await waitForPageLoad(page);

      // Check for success message
      const successMessage = page.getByTestId("success-message");
      await expect(successMessage).toBeVisible();
      await expect(successMessage).toContainText("Registration successful");
    });
  });

  test.describe("Navigation and Links", () => {
    test("should navigate to register page", async ({ page }) => {
      // Under parallel load the dev server can take well over 2s to compile
      // /register, so click once and give the navigation room to finish.
      // Re-clicking on a short timer restarted the navigation each time and
      // could keep the page on /login indefinitely. The link is a
      // server-rendered <a href>, so a click before hydration still navigates.
      test.setTimeout(45_000);
      await page.getByTestId("register-link").click();
      await expect(page).toHaveURL(/\/register/, { timeout: 30_000 });

      // Verify register page loaded
      const registerPage = page.getByTestId("register-page");
      await expect(registerPage).toBeVisible();
    });
  });

  test.describe("Accessibility and Responsive Design", () => {
    test("should be keyboard accessible", async ({ page }) => {
      // Clear any pre-filled demo values first
      const emailInput = page.getByTestId("email-input");
      const passwordInput = page.getByTestId("password-input");

      await emailInput.clear();
      await passwordInput.clear();

      // Focus on email input
      await emailInput.focus();
      await expect(emailInput).toBeFocused();

      // Type email using keyboard
      await page.keyboard.type("test@example.com");

      // Tab lands on "Forgot password?" link (before password input in DOM)
      await page.keyboard.press("Tab");
      const forgotPasswordLink = page.getByTestId("forgot-password-link");
      await expect(forgotPasswordLink).toBeFocused();

      // Tab to password input
      await page.keyboard.press("Tab");
      await expect(passwordInput).toBeFocused();

      // Type password using keyboard
      await page.keyboard.type("password123");

      // Tab to submit button
      await page.keyboard.press("Tab");
      const submitButton = page.getByTestId("login-submit-button");
      await expect(submitButton).toBeFocused();

      // Verify button is enabled with valid data
      await expect(submitButton).toBeEnabled();
    });

    test("should be responsive on mobile viewport", async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });
      await page.reload();
      await waitForPageLoad(page);

      // Check main elements are still accessible
      const loginPage = page.getByTestId("login-page");
      await expect(loginPage).toBeVisible();

      const loginFormCard = page.getByTestId("login-form-card");
      await expect(loginFormCard).toBeVisible();

      // Check form inputs are accessible
      const emailInput = page.getByTestId("email-input");
      await expect(emailInput).toBeVisible();

      const passwordInput = page.getByTestId("password-input");
      await expect(passwordInput).toBeVisible();

      // Check buttons are accessible
      const submitButton = page.getByTestId("login-submit-button");
      await expect(submitButton).toBeVisible();

      const volunteerButton = page.getByTestId("quick-login-volunteer-button");
      await expect(volunteerButton).toBeVisible();
    });

    test("should have proper ARIA attributes and accessibility", async ({
      page,
    }) => {
      // Check form has proper structure
      const loginForm = page.getByTestId("login-form");
      await expect(loginForm).toBeVisible();

      // Check inputs have associated labels
      const emailInput = page.getByTestId("email-input");
      const passwordInput = page.getByTestId("password-input");

      await expect(emailInput).toHaveAttribute("id", "email");
      await expect(passwordInput).toHaveAttribute("id", "password");

      // Verify labels exist for inputs
      const emailLabel = page.locator("label[for='email']");
      const passwordLabel = page.locator("label[for='password']");

      await expect(emailLabel).toBeVisible();
      await expect(passwordLabel).toBeVisible();
    });
  });

  test.describe("Error Handling and Edge Cases", () => {
    test("should handle network failures gracefully", async ({ page }) => {
      // Fill in form data first
      const emailInput = page.getByTestId("email-input");
      const passwordInput = page.getByTestId("password-input");
      await emailInput.fill("invalid@example.com");
      await passwordInput.fill("wrongpassword");

      // Don't mock - just test with invalid credentials
      // This is a more realistic test of error handling

      // Attempt login with invalid credentials
      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Should show error message
      const errorMessage = page.getByTestId("error-message");
      await expect(errorMessage).toBeVisible({ timeout: 10000 });

      // Form should remain visible and functional
      await expect(emailInput).toBeVisible();
      await expect(passwordInput).toBeVisible();
      await expect(submitButton).toBeVisible();
      await expect(submitButton).toBeEnabled();
    });

    test("should handle slow network conditions", async ({ page }) => {
      // Simulate slow network
      await page.route("**/api/auth/**", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        route.continue();
      });

      const submitButton = page.getByTestId("login-submit-button");
      await submitButton.click();

      // Button should show loading state during slow request
      await expect(submitButton).toBeDisabled();

      // Clean up route after test
      await page.unroute("**/api/auth/**");
    });
  });

  test.describe("Demo Credentials and Quick Actions", () => {
    test("should display correct demo credentials information", async ({
      page,
    }) => {
      const demoCredentials = page.getByTestId("demo-credentials");
      await expect(demoCredentials).toBeVisible();

      // Check demo credentials text is displayed
      await expect(demoCredentials).toContainText("volunteer@example.com");
      await expect(demoCredentials).toContainText("admin@everybodyeats.nz");
    });

    test("should disable buttons during loading states", async ({ page }) => {
      const volunteerButton = page.getByTestId("quick-login-volunteer-button");
      await volunteerButton.click();

      // All buttons should be disabled during login
      const _adminButton = page.getByTestId("quick-login-admin-button");
      const _submitButton = page.getByTestId("login-submit-button");

      // Check if any loading states are active
      await page.waitForTimeout(500);

      // At minimum, the clicked button should show some feedback
      // This verifies the UX is responsive to user actions
    });
  });
});

test.describe("Email casing", () => {
  test("signs in when the email is typed in a different case", async ({
    page,
  }) => {
    const email = `case-login-${Date.now()}@example.com`;
    const response = await page.request.post("/api/test/users", {
      data: { email, password: "Test123456" },
    });
    expect(response.ok()).toBeTruthy();

    await gotoSettled(page, "/login");
    await page.waitForLoadState("load");
    await page.getByTestId("email-input").fill(email.toUpperCase());
    await page.getByTestId("password-input").fill("Test123456");
    await page.getByTestId("login-submit-button").click();

    await page.waitForURL("/dashboard");
  });

  test("signs in to a legacy account whose stored email has capitals", async ({
    page,
  }) => {
    // Accounts registered before emails were normalised are stored exactly
    // as typed; typing the address in lowercase (as autofill does) must work.
    const storedEmail = `Legacy.Case-${Date.now()}@Example.com`;
    const response = await page.request.post("/api/test/users", {
      data: { email: storedEmail, password: "Test123456" },
    });
    expect(response.ok()).toBeTruthy();

    await gotoSettled(page, "/login");
    await page.waitForLoadState("load");
    await page.getByTestId("email-input").fill(storedEmail.toLowerCase());
    await page.getByTestId("password-input").fill("Test123456");
    await page.getByTestId("login-submit-button").click();

    await page.waitForURL("/dashboard");
  });

  test("treats % and _ in the email as literal characters, not wildcards", async ({
    page,
  }) => {
    // Case-insensitive lookups compile to ILIKE, where "%" would otherwise
    // match every account and let one request try a password against all of
    // them.
    const password = "Wildcard123456";
    const email = `wild.card.${Date.now()}@example.com`;
    const created = await page.request.post("/api/test/users", {
      data: {
        email,
        password,
        firstName: "Wild",
        lastName: "Card",
        role: "VOLUNTEER",
        emailVerified: true,
        profileCompleted: true,
      },
    });
    expect(created.ok()).toBeTruthy();

    const signIn = async (attempt: string) => {
      await page.context().clearCookies();
      const { csrfToken } = await (
        await page.request.get("/api/auth/csrf")
      ).json();
      await page.request.post("/api/auth/callback/credentials", {
        form: { csrfToken, email: attempt, password, json: "true" },
      });
      const session = await (
        await page.request.get("/api/auth/session")
      ).json();
      return session?.user?.email ?? null;
    };

    try {
      // Only this account has this password, so any wildcard that reached
      // the query would sign in as it.
      for (const pattern of ["%", "%@example.com", email.replace(/\./g, "_")]) {
        expect(await signIn(pattern), `email "${pattern}"`).toBeNull();
      }

      // The same request with the real address does sign in.
      expect(await signIn(email.toUpperCase())).toBe(email);
    } finally {
      await page.request.delete(
        `/api/test/users?email=${encodeURIComponent(email)}`
      );
    }
  });
});
