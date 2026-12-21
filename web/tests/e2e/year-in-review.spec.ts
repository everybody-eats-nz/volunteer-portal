import type { Browser, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { test, expect } from "./base";
import { loginAsAdmin, loginAsVolunteer } from "./helpers/auth";
import { gotoSettled } from "./helpers/streaming";
import {
  createShift,
  createSignup,
  createTestUser,
  deleteSignupsByShiftIds,
  deleteTestShifts,
  deleteTestUsers,
  getUserByEmail,
} from "./helpers/test-helpers";

/**
 * Everybody Eats, Served: releasing it from the admin page, the volunteer
 * page and dashboard banner, the admin's list of everyone's video, and one
 * person's video. The release is site-wide, so the file runs serially and
 * puts the original settings back afterwards. (The MP4 is rendered on the
 * server with the Remotion bundle and Chrome that only the production image
 * carries, so rendering itself isn't run here: batches are only checked while
 * paused, when nothing renders.)
 */
test.describe.configure({ mode: "serial" });

type Settings = { enabled: boolean; year: number };

test.describe("Everybody Eats, Served", () => {
  const runId = randomUUID().slice(0, 8);
  const volunteerEmail = `year-in-review-${runId}@example.com`;
  const shiftIds: string[] = [];

  // A finished shift three hours ago, so the volunteer has a video this year.
  const shiftStart = new Date(Date.now() - 6 * 60 * 60 * 1000);
  const year = Number(
    new Intl.DateTimeFormat("en-NZ", {
      timeZone: "Pacific/Auckland",
      year: "numeric",
    }).format(shiftStart),
  );
  let originalSettings: Settings | null = null;

  /** A weighting unlike the default, to prove a saved one is read back. */
  const tuned = {
    weights: { roles: 0.1, weekdays: 0.2, months: 0.3, volume: 0.4 },
    floor: 0.5,
  };

  async function saveSettings(page: Page, settings: Settings) {
    const response = await page.request.put("/api/admin/year-in-review", {
      data: settings,
    });
    expect(response.ok()).toBe(true);
  }

  /**
   * Confirms the release dialog and waits for the save to land. The admin
   * page shows the new state as soon as it's confirmed, before the save comes
   * back, so the page alone can't say it's done. Signing in as someone else
   * straight after leaves the page and can cancel a save still in flight.
   */
  async function confirmRelease(page: Page) {
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/admin/year-in-review" &&
        response.request().method() === "PUT",
    );
    await page.getByTestId("year-in-review-release-confirm").click();
    expect((await saved).ok()).toBe(true);
  }

  async function asAdmin<T>(
    browser: Browser,
    run: (page: Page) => Promise<T>,
  ): Promise<T> {
    const page = await browser.newPage();
    try {
      await loginAsAdmin(page);
      return await run(page);
    } finally {
      await page.close();
    }
  }

  test.beforeAll(async ({ browser }) => {
    await asAdmin(browser, async (page) => {
      // Remember how it was released, from the admin page's controls.
      await gotoSettled(page, "/admin/year-in-review");
      originalSettings = {
        enabled:
          (await page
            .getByTestId("year-in-review-release-state")
            .getAttribute("data-state")) === "live",
        year: Number(
          await page.getByTestId("year-in-review-year-select").textContent(),
        ),
      };

      await createTestUser(page, volunteerEmail, "VOLUNTEER", {
        firstName: "Aroha",
        lastName: `Mahi ${runId}`,
      });
      const volunteer = await getUserByEmail(page, volunteerEmail);
      if (!volunteer) throw new Error("Test volunteer not created");

      const shift = await createShift(page, {
        location: "Wellington",
        start: shiftStart,
        end: new Date(shiftStart.getTime() + 3 * 60 * 60 * 1000),
        capacity: 6,
      });
      shiftIds.push(shift.id);
      await createSignup(page, {
        userId: volunteer.id,
        shiftId: shift.id,
        status: "CONFIRMED",
      });
    });
  });

  test.afterAll(async ({ browser }) => {
    await asAdmin(browser, async (page) => {
      if (originalSettings) await saveSettings(page, originalSettings);
      await deleteSignupsByShiftIds(page, shiftIds);
      await deleteTestShifts(page, shiftIds);
      await deleteTestUsers(page, [volunteerEmail]);
    });
  });

  test("volunteers can't see it until it's switched on", async ({ page }) => {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: false, year });

    await loginAsVolunteer(page, volunteerEmail);
    await expect(
      page.getByTestId("dashboard-year-in-review-banner"),
    ).toHaveCount(0);

    await gotoSettled(page, "/year-in-review");
    await expect(page.getByTestId("year-in-review-empty")).toContainText(
      "Not quite ready",
    );
    await expect(page.getByTestId("year-in-review-player")).toHaveCount(0);
  });

  test("an admin releases it and the volunteer gets their video", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: false, year });
    await gotoSettled(page, "/admin/year-in-review");

    const state = page.getByTestId("year-in-review-release-state");
    await expect(state).toHaveAttribute("data-state", "off");

    // Releasing reaches everyone, so it asks first and says who it reaches.
    await page.getByTestId("year-in-review-release-button").click();
    const dialog = page.getByTestId("year-in-review-release-dialog");
    await expect(dialog).toContainText(`Release ${year} to everyone?`);
    await confirmRelease(page);

    await expect(
      page.getByText(`${year} is out for everyone`).first(),
    ).toBeVisible();
    await expect(state).toHaveAttribute("data-state", "live");

    await loginAsVolunteer(page, volunteerEmail);
    const banner = page.getByTestId("dashboard-year-in-review-banner");
    await expect(banner).toContainText(`Your ${year}, served`);
    // Followed by URL rather than a click: a fresh volunteer's first-shift
    // achievement celebration can open over the dashboard at any moment.
    await expect(banner).toHaveAttribute("href", "/year-in-review");

    await gotoSettled(page, "/year-in-review");
    await expect(page.getByTestId("year-in-review-heading")).toContainText(
      String(year),
    );
    await expect(page.getByTestId("year-in-review-player")).toBeVisible();
    await expect(
      page.getByTestId("year-in-review-export-button"),
    ).toBeVisible();
  });

  test("an admin can take it down again", async ({ page }) => {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: true, year });
    await gotoSettled(page, "/admin/year-in-review");

    await page.getByTestId("year-in-review-release-button").click();
    await expect(
      page.getByTestId("year-in-review-release-dialog"),
    ).toContainText(`Take ${year} down?`);
    await confirmRelease(page);

    await expect(
      page.getByTestId("year-in-review-release-state"),
    ).toHaveAttribute("data-state", "off");
  });

  /** One person's page: their video, and why they got their twin. */
  const PERSON_PAGE = /\/admin\/year-in-review\/[^/?]+\?year=/;

  /** An admin finds the volunteer in the list and opens their page. */
  async function openPerson(page: Page) {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: false, year });
    await gotoSettled(page, "/admin/year-in-review");

    // Everyone with a video is listed; the search narrows it to one person.
    await page.getByTestId("year-in-review-person-search").fill(volunteerEmail);
    const row = page.getByTestId("year-in-review-person-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(`Aroha Mahi ${runId}`);
    await expect(row).toContainText("Not made");

    await row.getByRole("link", { name: `Aroha Mahi ${runId}` }).click();
    await page.waitForURL(PERSON_PAGE);

    const preview = page.getByTestId("year-in-review-preview");
    const player = preview.getByTestId("year-in-review-player");
    await expect(player).toBeVisible();
    return { preview, player };
  }

  test("an admin can find anyone and watch their video", async ({ page }) => {
    const { preview } = await openPerson(page);
    await expect(preview).toContainText(`Aroha Mahi ${runId}'s ${year}`);
    await expect(
      preview.getByTestId("year-in-review-twin-ranking"),
    ).toBeVisible();
  });

  // The video's backgrounds are WebGL shaders, each on a canvas with the one
  // context it will ever have. The context used to be given up whenever
  // React ran the canvas's effect again (Strict Mode here, a page hidden and
  // shown again in production), leaving a flat colour.
  test("the video's shader background keeps drawing", async ({ page }) => {
    const { player } = await openPerson(page);
    const canvas = player.locator("canvas").first();
    await expect(canvas).toBeAttached();

    const hasWebGl = await canvas.evaluate(
      (el: HTMLCanvasElement) => el.getContext("webgl2") !== null,
    );
    test.skip(!hasWebGl, "This browser has no WebGL to draw the background");

    /** Whether the context is lost, and whether anything is on the canvas. */
    const surface = () =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const gl = el.getContext("webgl2")!;
        if (gl.isContextLost()) return { lost: true, drawn: false };
        const pixels = new Uint8Array(el.width * el.height * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(
          0,
          0,
          el.width,
          el.height,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          pixels,
        );
        return { lost: false, drawn: pixels.some((channel) => channel > 0) };
      });
    const live = { lost: false, drawn: true };
    await expect.poll(surface).toEqual(live);

    // Away and back: the router keeps the page, this canvas included, while
    // it is hidden.
    await canvas.evaluate((el) => el.setAttribute("data-kept", "true"));
    await page.getByRole("link", { name: "Site Settings" }).click();
    await page.waitForURL("**/admin/site-settings");
    await page.goBack();
    await page.waitForURL(PERSON_PAGE);
    await expect(player).toBeVisible();
    await expect(canvas).toHaveAttribute("data-kept", "true");
    await expect.poll(surface).toEqual(live);

    // The browser takes the context away and gives it back (a GPU reset, a
    // tab left in the background): a restored context comes back empty, so
    // anything on the canvas afterwards was set up and drawn again.
    await canvas.evaluate(
      (el: HTMLCanvasElement) =>
        new Promise<void>((resolve) => {
          const lose = el
            .getContext("webgl2")!
            .getExtension("WEBGL_lose_context")!;
          // A context can only be restored once its loss has been handled.
          el.addEventListener(
            "webglcontextlost",
            () => setTimeout(() => lose.restoreContext()),
            { once: true },
          );
          el.addEventListener("webglcontextrestored", () => resolve(), {
            once: true,
          });
          lose.loseContext();
        }),
    );
    await expect.poll(surface).toEqual(live);
  });

  test("the list filters to a kind of video", async ({ page }) => {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: false, year });
    await gotoSettled(page, "/admin/year-in-review");

    // The test volunteer has never had a video made.
    await page.getByTestId("year-in-review-filter-none").click();
    await page.getByTestId("year-in-review-person-search").fill(volunteerEmail);
    await expect(page.getByTestId("year-in-review-person-row")).toHaveCount(1);
    // The filter is in the address, so Back from a person lands on it again.
    await expect(page).toHaveURL(/state=NONE/);

    const overview = await page.request.get(
      `/api/admin/year-in-review/overview?year=${year}`,
    );
    expect(overview.ok()).toBe(true);
    const { counts, people } = await overview.json();
    expect(counts.NONE).toBeGreaterThan(0);
    expect(
      Object.values(counts as Record<string, number>).reduce(
        (sum, n) => sum + n,
        0,
      ),
    ).toBe(people);
  });

  // Batches are checked paused, so nothing renders: rendering needs the
  // Remotion bundle and Chrome that only the production image has. The pause
  // is site-wide, so this puts it back.
  test("an admin starts a batch, and stops it", async ({ page }) => {
    await loginAsAdmin(page);
    await saveSettings(page, { enabled: false, year });

    const render = (data: unknown) =>
      page.request.put("/api/admin/year-in-review/render", { data });
    const startBatch = (data: unknown) =>
      page.request.post("/api/admin/year-in-review/batch", { data });

    expect((await render({ pace: "ludicrous" })).status()).toBe(400);
    expect((await render({})).status()).toBe(400);
    expect(
      (await startBatch({ year, scope: "MISSING", size: 0 })).status(),
    ).toBe(400);
    expect((await startBatch({ year, scope: "SOME", size: 5 })).status()).toBe(
      400,
    );

    const before = await (
      await page.request.get(`/api/admin/year-in-review/overview?year=${year}`)
    ).json();
    expect((await render({ paused: true })).ok()).toBe(true);
    try {
      await gotoSettled(page, "/admin/year-in-review");
      const panel = page.getByTestId("year-in-review-rendering");
      await panel.getByTestId("year-in-review-batch-scope-missing").check();
      await panel.getByTestId("year-in-review-batch-start").click();

      // The panel turns from starting a batch to following it.
      await expect(
        panel.getByTestId("year-in-review-batch-status"),
      ).toContainText("0 of");
      await expect(panel.getByTestId("year-in-review-batch")).toContainText(
        "Paused",
      );

      // Batches run one at a time.
      expect(
        (await startBatch({ year, scope: "MISSING", size: 5 })).status(),
      ).toBe(409);

      await panel.getByTestId("year-in-review-batch-stop").click();
      await expect(
        panel.getByTestId("year-in-review-batch-start"),
      ).toBeVisible();
      await expect(
        panel.getByTestId("year-in-review-recent-batches"),
      ).toContainText("stopped early");
    } finally {
      await page.request.delete("/api/admin/year-in-review/batch");
      await render({ paused: before.paused, pace: before.pace });
    }
  });

  test("volunteers can't start batches or see the list", async ({ page }) => {
    await loginAsVolunteer(page, volunteerEmail);

    for (const path of ["overview", "people"]) {
      const response = await page.request.get(
        `/api/admin/year-in-review/${path}?year=${year}`,
      );
      expect(response.status()).toBe(403);
    }
    expect(
      (
        await page.request.post("/api/admin/year-in-review/batch", {
          data: { year, scope: "ALL", size: 5 },
        })
      ).status(),
    ).toBe(403);
    expect(
      (await page.request.delete("/api/admin/year-in-review/batch")).status(),
    ).toBe(403);
    expect(
      (
        await page.request.put("/api/admin/year-in-review/render", {
          data: { paused: true },
        })
      ).status(),
    ).toBe(403);
  });

  // The admin twin view has to explain the twin the video actually picked,
  // so it reads the ranking from the same code the video does.
  test("an admin can see why someone got their twin", async ({
    page,
    browser,
  }) => {
    const volunteer = await getUserByEmail(page, volunteerEmail);
    if (!volunteer) throw new Error("Test volunteer not created");

    const ranking = await asAdmin(browser, async (adminPage) => {
      const response = await adminPage.request.get(
        `/api/admin/year-in-review/${volunteer.id}/twin?year=${year}`,
      );
      expect(response.ok()).toBe(true);
      return (await response.json()).ranking;
    });

    // Null only without a home restaurant; this volunteer worked a shift.
    expect(ranking).not.toBeNull();
    expect(ranking.me.shifts).toBeGreaterThan(0);
    expect(ranking.weights.volume).toBeGreaterThan(0);

    // Everyone in band ranks above everyone out of it, and the pick is first.
    const inBand = ranking.candidates.map(
      (c: { score: { inBand: boolean } }) => c.score.inBand,
    );
    expect(inBand).toEqual([...inBand].sort((a, b) => Number(b) - Number(a)));
    if (ranking.candidates.length > 0) {
      expect(ranking.candidates[0].picked).toBe(true);
      expect(
        ranking.candidates.slice(1).some((c: { picked: boolean }) => c.picked),
      ).toBe(false);
    }
  });

  test("volunteers can't see the twin ranking", async ({ page }) => {
    await loginAsVolunteer(page, volunteerEmail);
    const volunteer = await getUserByEmail(page, volunteerEmail);
    if (!volunteer) throw new Error("Test volunteer not created");

    const response = await page.request.get(
      `/api/admin/year-in-review/${volunteer.id}/twin?year=${year}`,
    );
    expect(response.status()).toBe(403);
  });

  // The weighting is site-wide, so this puts back whatever it found.
  test("only admins can change what the twin is scored on", async ({
    page,
    browser,
  }) => {
    const volunteer = await getUserByEmail(page, volunteerEmail);
    if (!volunteer) throw new Error("Test volunteer not created");

    await loginAsVolunteer(page, volunteerEmail);
    const asVolunteer = await page.request.put(
      "/api/admin/year-in-review/twin-weighting",
      { data: { weights: tuned.weights, floor: tuned.floor } },
    );
    expect(asVolunteer.status()).toBe(403);

    await asAdmin(browser, async (adminPage) => {
      const put = (data: unknown) =>
        adminPage.request.put("/api/admin/year-in-review/twin-weighting", {
          data,
        });
      const ranking = async () =>
        (
          await (
            await adminPage.request.get(
              `/api/admin/year-in-review/${volunteer.id}/twin?year=${year}`,
            )
          ).json()
        ).ranking;

      const original = await ranking();
      const restore = { weights: original.weights, floor: original.floor };

      // A weighting that couldn't score anyone, and one out of range.
      expect(
        (
          await put({
            weights: { roles: 0, weekdays: 0, months: 0, volume: 0 },
            floor: 0.6,
          })
        ).status(),
      ).toBe(400);
      expect(
        (
          await put({ weights: { ...tuned.weights, volume: 4 }, floor: 0.6 })
        ).status(),
      ).toBe(400);
      expect((await put({ floor: 0.6 })).status()).toBe(400);

      try {
        const saved = await put(tuned);
        expect(saved.ok()).toBe(true);
        expect((await saved.json()).weighting).toEqual(tuned);

        // The ranking scores with it, so every video made from now does too.
        const after = await ranking();
        expect(after.weights).toEqual(tuned.weights);
        expect(after.floor).toBe(tuned.floor);
      } finally {
        expect((await put(restore)).ok()).toBe(true);
      }
    });
  });

  test("the mobile endpoint needs the app's token", async ({ request }) => {
    const response = await request.get("/api/mobile/year-in-review");
    expect(response.status()).toBe(401);
  });

  // Only checks access: asking for a video starts a server render, which
  // needs the Remotion bundle and Chrome that only the production image has.
  test("volunteers can only get their own video", async ({ page, request }) => {
    expect((await request.get("/api/year-in-review/video")).status()).toBe(401);

    await loginAsAdmin(page);
    await saveSettings(page, { enabled: true, year });

    await loginAsVolunteer(page, volunteerEmail);
    const own = await page.request.get("/api/year-in-review/video");
    expect(own.status()).toBe(200);
    expect(await own.json()).toMatchObject({ status: "NONE", fileUrl: null });

    for (const path of ["video", "video/file"]) {
      const someoneElse = await page.request.get(
        `/api/year-in-review/${path}?userId=someone-else`,
      );
      expect(someoneElse.status()).toBe(403);
    }
  });
});
