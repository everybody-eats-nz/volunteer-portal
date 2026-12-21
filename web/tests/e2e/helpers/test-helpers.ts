import { Locator, Page, expect } from "@playwright/test";
import { clearSession } from "./auth";
import { gotoSettled } from "./streaming";

/**
 * Locate a testid scoped to its visible instance.
 *
 * Next.js streaming can briefly render two copies of the page content
 * (loading + streamed tree), which trips Playwright's strict mode on
 * page-level testids — one copy is hidden, so scope to the visible one.
 */
export function visibleTestId(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

/**
 * Click `trigger` until `target` (usually a dialog) is visible.
 *
 * Server-rendered triggers are visible before React has hydrated and attached
 * their click handlers, so a click in that window is silently dropped - most
 * often on a cold dev-server compile in CI. Only re-clicks while the target is
 * still hidden, so a slow open is never toggled shut by a second click.
 */
export async function clickUntilVisible(
  trigger: Locator,
  target: Locator,
  timeout = 15_000
) {
  await expect(async () => {
    if (!(await target.isVisible())) {
      await trigger.click();
    }
    await expect(target).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout });
}

/**
 * Send an idempotent fixture request, retrying transport-level failures.
 *
 * Fixture requests run on Playwright's keep-alive connection pool, and the dev
 * server can close an idle socket just as a request is written to it, which
 * surfaces as "read ECONNRESET" and fails a test for no reason of its own.
 * GETs and DELETEs are idempotent, so a reset is safe to retry. HTTP error
 * responses are returned as before, never retried.
 */
async function idempotentRequest(
  page: Page,
  method: "get" | "delete",
  url: string
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.request[method](url);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isConnectionReset = /ECONNRESET|socket hang up|EPIPE/.test(message);
      if (!isConnectionReset || attempt >= 3) throw error;
    }
  }
}

/** DELETE a test fixture, retrying connection resets. */
function cleanupDelete(page: Page, url: string) {
  return idempotentRequest(page, "delete", url);
}

/**
 * Create a test user via test API endpoint
 * Uses /api/test/users which is only available in non-production
 */
export async function createTestUser(
  page: Page,
  email: string,
  role: "ADMIN" | "VOLUNTEER" = "VOLUNTEER",
  additionalData?: Record<string, string | boolean | number | string[] | null>
): Promise<void> {
  const response = await page.request.post("/api/test/users", {
    data: {
      email,
      password: "Test123456",
      firstName: "Test",
      lastName: "User",
      role,
      profileCompleted: true,
      emailVerified: true,
      phone: "+64 21 555 0001",
      dateOfBirth: "1999-12-21T09:15:53.416Z",
      emergencyContactName: "Test emergency contact",
      emergencyContactPhone: "0211234567",
      emergencyContactRelationship: "Partner",
      healthSafetyPolicyAccepted: true,
      volunteerAgreementAccepted: true,
      ...additionalData,
    },
  });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(
      `Failed to create test user: ${response.status()} - ${errorText}`
    );
  }
}

/**
 * Delete test users via API
 */
export async function deleteTestUsers(
  page: Page,
  emails: string[]
): Promise<void> {
  for (const email of emails) {
    await cleanupDelete(page, 
      `/api/test/users?email=${encodeURIComponent(email)}`
    );
  }
}

/**
 * Login with email and password
 */
export async function login(
  page: Page,
  email: string,
  password: string
): Promise<void> {
  // /login bounces an existing session to its home page, so start signed out
  await clearSession(page);
  // Settled, not just loaded: until React clears its hidden streaming copy,
  // every field exists twice and the locators below hit strict mode.
  await gotoSettled(page, "/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.includes("/login"));
}

/**
 * Ensure user has admin role (for test verification)
 */
export async function ensureAdmin(page: Page): Promise<void> {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin/);
}

/**
 * Create a test shift via admin API
 */
export async function createShift(
  page: Page,
  data: {
    location: string;
    start: Date;
    end?: Date;
    capacity: number;
    shiftTypeId?: string;
    notes?: string;
    /** Links the shift to a template, as the weekly schedule does */
    templateId?: string;
    /** False = hand-picked: signups always wait for an admin */
    autoApprovalEnabled?: boolean;
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/admin/shifts", {
    data: {
      shiftTypeId: data.shiftTypeId,
      location: data.location,
      start: data.start.toISOString(),
      end:
        data.end?.toISOString() ||
        new Date(data.start.getTime() + 3 * 60 * 60 * 1000).toISOString(),
      capacity: data.capacity,
      notes: data.notes || "Test shift",
      templateId: data.templateId,
      autoApprovalEnabled: data.autoApprovalEnabled,
    },
  });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(`Failed to create shift: ${response.status()} - ${errorText}`);
  }

  const result = await response.json();
  if (!result.id) {
    throw new Error(`Shift created but no ID returned: ${JSON.stringify(result)}`);
  }

  console.log(`Created shift ${result.id} for ${data.start.toISOString()}`);
  return { id: result.id };
}

/**
 * Delete test shifts via admin API
 */
export async function deleteTestShifts(
  page: Page,
  shiftIds: string[]
): Promise<void> {
  if (shiftIds.length === 0) return;

  // Delete shifts one by one using admin API
  for (const shiftId of shiftIds) {
    await cleanupDelete(page, `/api/admin/shifts/${shiftId}`);
  }
}

/**
 * Create a shift template via the admin API
 */
export async function createShiftTemplate(
  page: Page,
  data: {
    name: string;
    shiftTypeId: string;
    location: string;
    startTime: string;
    endTime: string;
    capacity: number;
    notes?: string;
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/admin/shift-templates", {
    data,
  });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(
      `Failed to create shift template: ${response.status()} - ${errorText}`
    );
  }

  return await response.json();
}

/**
 * Delete shift templates via admin API (soft delete)
 */
export async function deleteShiftTemplates(
  page: Page,
  templateIds: string[]
): Promise<void> {
  for (const templateId of templateIds) {
    await cleanupDelete(page, `/api/admin/shift-templates/${templateId}`);
  }
}

/**
 * Get user ID by email (for tests that need to reference users)
 */
export async function getUserByEmail(
  page: Page,
  email: string
): Promise<{ id: string; email: string } | null> {
  const response = await idempotentRequest(
    page,
    "get",
    `/api/test/users?email=${encodeURIComponent(email)}`
  );
  if (response.ok()) {
    return await response.json();
  }
  return null;
}

/**
 * Create a signup (volunteer registration for a shift)
 */
export async function createSignup(
  page: Page,
  data: {
    /** Pin the signup's id - used to cover legacy non-cuid ids */
    id?: string;
    userId: string;
    shiftId: string;
    status?: string;
    backupForShiftIds?: string[];
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/test/signups", {
    data,
  });
  return await response.json();
}

/**
 * Delete signups by shift IDs
 */
export async function deleteSignupsByShiftIds(
  page: Page,
  shiftIds: string[]
): Promise<void> {
  if (shiftIds.length === 0) return;
  await cleanupDelete(page, `/api/test/signups?shiftIds=${shiftIds.join(",")}`);
}

/**
 * Get shift type by name
 */
export async function getShiftTypeByName(
  page: Page,
  name: string
): Promise<{ id: string; name: string } | null> {
  const response = await idempotentRequest(
    page,
    "get",
    `/api/test/shift-types?name=${encodeURIComponent(name)}`
  );
  if (response.ok()) {
    return await response.json();
  }
  return null;
}

/**
 * Create a notification
 */
export async function createNotification(
  page: Page,
  data: {
    userId: string;
    type: string;
    title: string;
    message: string;
    shiftId?: string;
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/test/notifications", {
    data,
  });
  return await response.json();
}

/**
 * Delete notifications
 */
export async function deleteNotifications(
  page: Page,
  filters: { userId?: string; type?: string }
): Promise<void> {
  const params = new URLSearchParams();
  if (filters.userId) params.set("userId", filters.userId);
  if (filters.type) params.set("type", filters.type);

  await cleanupDelete(page, `/api/test/notifications?${params.toString()}`);
}

/**
 * Create a test survey via test API endpoint
 */
export async function createTestSurvey(
  page: Page,
  data: {
    title: string;
    description?: string;
    questions: Array<{
      id: string;
      type: string;
      text: string;
      required: boolean;
      options?: string[];
      minValue?: number;
      maxValue?: number;
      minLabel?: string;
      maxLabel?: string;
      placeholder?: string;
    }>;
    triggerType?: string;
    triggerValue?: number;
    triggerMaxValue?: number;
    isActive?: boolean;
    createdBy: string;
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/test/surveys", { data });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(
      `Failed to create test survey: ${response.status()} - ${errorText}`
    );
  }

  return await response.json();
}

/**
 * Assign a survey to a user (creates assignment + token, no email)
 */
export async function assignSurveyToUser(
  page: Page,
  data: {
    surveyId: string;
    userId: string;
    status?: string;
    expiresAt?: string;
  }
): Promise<{ assignmentId: string; token: string }> {
  const response = await page.request.post("/api/test/surveys/assign", {
    data,
  });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(
      `Failed to assign survey: ${response.status()} - ${errorText}`
    );
  }

  return await response.json();
}

/**
 * Delete test surveys via API
 */
export async function deleteTestSurveys(
  page: Page,
  surveyIds: string[]
): Promise<void> {
  for (const surveyId of surveyIds) {
    await cleanupDelete(page, 
      `/api/test/surveys?surveyId=${encodeURIComponent(surveyId)}`
    );
  }
}

/**
 * Create a test resource via test API endpoint
 */
export async function createTestResource(
  page: Page,
  data: {
    title: string;
    description?: string;
    type: string;
    category: string;
    tags?: string[];
    url?: string;
    fileUrl?: string;
    fileName?: string;
    fileSize?: number;
    isPublished?: boolean;
    uploadedBy: string;
  }
): Promise<{ id: string }> {
  const response = await page.request.post("/api/test/resources", { data });

  if (!response.ok()) {
    const errorText = await response.text();
    throw new Error(
      `Failed to create test resource: ${response.status()} - ${errorText}`
    );
  }

  return await response.json();
}

/**
 * Delete test resources via API
 */
export async function deleteTestResources(
  page: Page,
  resourceIds: string[]
): Promise<void> {
  for (const resourceId of resourceIds) {
    await cleanupDelete(page, 
      `/api/test/resources?resourceId=${encodeURIComponent(resourceId)}`
    );
  }
}
