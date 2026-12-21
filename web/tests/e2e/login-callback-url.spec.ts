import { test, expect } from "./base";
import type { Page } from "@playwright/test";
import { clearSession, loginAsVolunteer } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";

// The login page only follows a `callbackUrl` that stays on this site.

const EXTERNAL_HOST = "external.example";
const EXTERNAL_CALLBACKS = [
  `https://${EXTERNAL_HOST}/landing`,
  `//${EXTERNAL_HOST}/landing`,
  `/\\${EXTERNAL_HOST}/landing`,
];

const loginUrl = (callbackUrl: string) =>
  `/login?callbackUrl=${encodeURIComponent(callbackUrl)}`;

/** Answers for the external host locally and records any visit to it. */
async function watchExternalHost(page: Page) {
  const visits: string[] = [];
  await page.route(
    (url) => url.hostname === EXTERNAL_HOST,
    async (route) => {
      visits.push(route.request().url());
      await route.fulfill({ contentType: "text/html", body: "external" });
    }
  );
  return visits;
}

/**
 * Stands in for the authenticator and the server's verification, so the passkey
 * button reaches its success path without a registered passkey.
 */
async function stubPasskeySignIn(page: Page) {
  await page.addInitScript(() => {
    const bytes = () => new Uint8Array([1, 2, 3]).buffer;
    navigator.credentials.get = async () =>
      ({
        id: "AQID",
        rawId: bytes(),
        type: "public-key",
        response: {
          authenticatorData: bytes(),
          clientDataJSON: bytes(),
          signature: bytes(),
          userHandle: null,
        },
        getClientExtensionResults: () => ({}),
      }) as unknown as Credential;
  });
  await page.route("**/api/passkey/authenticate/generate-options", (route) =>
    route.fulfill({
      json: { options: { challenge: "AQID", rpId: "localhost" } },
    })
  );
  await page.route("**/api/auth/callback/passkey*", (route) =>
    route.fulfill({ json: { url: new URL("/", route.request().url()).href } })
  );
}

test.describe("Login callbackUrl", () => {
  // Signing in then compiling the destination can outlast the local default.
  test.describe.configure({ timeout: 60_000 });

  test.describe("external destinations", () => {
    test("are ignored for a visitor who is already signed in", async ({
      page,
    }) => {
      const visits = await watchExternalHost(page);
      await loginAsVolunteer(page);

      for (const callbackUrl of EXTERNAL_CALLBACKS) {
        await page.goto(loginUrl(callbackUrl));
        await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
      }

      expect(visits).toEqual([]);
    });

    test("are ignored after signing in with the demo button", async ({
      page,
    }) => {
      const visits = await watchExternalHost(page);
      await clearSession(page);
      await gotoSettled(page, loginUrl(EXTERNAL_CALLBACKS[0]));

      await page.getByTestId("quick-login-volunteer-button").click();

      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
      expect(visits).toEqual([]);
    });

    test("are ignored after signing in with email and password", async ({
      page,
    }) => {
      const visits = await watchExternalHost(page);
      await clearSession(page);
      await gotoSettled(page, loginUrl(EXTERNAL_CALLBACKS[0]));

      await page.getByTestId("login-submit-button").click();

      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
      expect(visits).toEqual([]);
    });

    test("are ignored after signing in with a passkey", async ({ page }) => {
      const visits = await watchExternalHost(page);
      await stubPasskeySignIn(page);
      await clearSession(page);
      await gotoSettled(page, loginUrl(EXTERNAL_CALLBACKS[0]));

      await page.getByTestId("passkey-login-button").click();

      // The stub creates no session, so the fallback /dashboard sends the
      // visitor back to login with its own callbackUrl.
      await expect(page).toHaveURL(
        /\/login\?callbackUrl=(%2F|\/)dashboard$/,
        { timeout: 20_000 }
      );
      expect(visits).toEqual([]);
    });
  });

  test.describe("destinations on this site", () => {
    test("are followed after signing in", async ({ page }) => {
      await clearSession(page);
      await gotoSettled(page, loginUrl("/shifts/mine?from=login"));

      await page.getByTestId("quick-login-volunteer-button").click();

      await expect(page).toHaveURL(/\/shifts\/mine\?from=login$/, {
        timeout: 20_000,
      });
    });

    test("are followed to an admin page", async ({ page }) => {
      await clearSession(page);
      await gotoSettled(page, loginUrl("/admin/shifts/new"));

      await page.getByTestId("quick-login-admin-button").click();

      await expect(page).toHaveURL(/\/admin\/shifts\/new$/, {
        timeout: 20_000,
      });
    });

    // NextAuth hands the login page this absolute form after a failed OAuth
    // attempt.
    test("are followed when written with this site's origin", async ({
      page,
      baseURL,
    }) => {
      await loginAsVolunteer(page);

      await page.goto(loginUrl(new URL("/shifts/mine", baseURL).href));

      await expect(page).toHaveURL(/\/shifts\/mine$/, { timeout: 20_000 });
    });
  });
});
