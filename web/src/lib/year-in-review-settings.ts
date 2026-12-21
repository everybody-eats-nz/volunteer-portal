import { prisma } from "@/lib/prisma";
import { nowInNZT } from "@/lib/timezone";
import {
  readRenderSettings,
  type RenderSettings,
} from "@/lib/year-in-review-batch";
import {
  DEFAULT_TWIN_WEIGHTING,
  TWIN_PARTS,
  type TwinWeighting,
  type TwinWeights,
} from "@/lib/year-in-review";

/**
 * Whether volunteers can see their "Everybody Eats, Served" video, and which
 * year it covers. Stored as site settings under their own category; the admin
 * page at /admin/year-in-review edits them (the generic site-settings form
 * skips this category).
 */

export const YEAR_IN_REVIEW_CATEGORY = "YEAR_IN_REVIEW";

const KEYS = {
  enabled: "YEAR_IN_REVIEW_ENABLED",
  year: "YEAR_IN_REVIEW_YEAR",
  twinWeighting: "YEAR_IN_REVIEW_TWIN_WEIGHTING",
  render: "YEAR_IN_REVIEW_RENDER",
} as const;

export type YearInReviewSettings = {
  /** Shown to everyone with a completed shift that year, admin or not. */
  enabled: boolean;
  year: number;
};

/** Years an admin can pick: this NZ year and the four before it. */
export function selectableYears(): number[] {
  const current = nowInNZT().getFullYear();
  return Array.from({ length: 5 }, (_, i) => current - i);
}

export async function getYearInReviewSettings(): Promise<YearInReviewSettings> {
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: Object.values(KEYS) } },
    select: { key: true, value: true },
  });
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  const year = Number(value(KEYS.year));

  return {
    enabled: value(KEYS.enabled) === "true",
    year: Number.isInteger(year) ? year : nowInNZT().getFullYear(),
  };
}

export async function saveYearInReviewSettings(
  settings: YearInReviewSettings,
  adminId: string,
): Promise<void> {
  const rows = [
    {
      key: KEYS.enabled,
      value: String(settings.enabled),
      description: "Show volunteers their Everybody Eats, Served video",
    },
    {
      key: KEYS.year,
      value: String(settings.year),
      description: "Which year the Everybody Eats, Served video covers",
    },
  ];
  await prisma.$transaction(
    rows.map((row) =>
      prisma.siteSetting.upsert({
        where: { key: row.key },
        create: {
          ...row,
          category: YEAR_IN_REVIEW_CATEGORY,
          updatedBy: adminId,
        },
        update: { value: row.value, updatedBy: adminId },
      }),
    ),
  );
}

/**
 * A weighting the twin scene can actually be scored with: every part and
 * the floor a share between 0 and 1, and at least one part counting for
 * something. Null for anything else.
 */
export function validTwinWeighting(value: unknown): TwinWeighting | null {
  const share = (value: unknown) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
      ? value
      : null;
  const raw = value as { weights?: Record<string, unknown>; floor?: unknown };
  const weights = Object.fromEntries(
    TWIN_PARTS.map((part) => [part, share(raw?.weights?.[part])]),
  ) as Record<keyof TwinWeights, number | null>;
  const floor = share(raw?.floor);
  if (floor === null || TWIN_PARTS.some((part) => weights[part] === null)) {
    return null;
  }
  // All-zero weights would score everyone the same.
  const total = TWIN_PARTS.reduce((sum, part) => sum + weights[part]!, 0);
  if (total <= 0) return null;
  return { weights: weights as TwinWeights, floor };
}

/**
 * How the twin scene matches people, as an admin left it at
 * /admin/year-in-review. Anything missing or out of range falls back to the
 * video's own weighting, so a bad row can never stop a video being made.
 */
export function readTwinWeighting(stored: string | undefined): TwinWeighting {
  try {
    return (
      validTwinWeighting(JSON.parse(stored ?? "")) ?? DEFAULT_TWIN_WEIGHTING
    );
  } catch {
    return DEFAULT_TWIN_WEIGHTING;
  }
}

export async function getTwinWeighting(): Promise<TwinWeighting> {
  const row = await prisma.siteSetting.findUnique({
    where: { key: KEYS.twinWeighting },
    select: { value: true },
  });
  return readTwinWeighting(row?.value);
}

/**
 * Stores a weighting for every video made from here on. Checks it rather
 * than trusting the caller: a row that didn't score would be read back as
 * the default, which looks like the save silently doing nothing.
 */
export async function saveTwinWeighting(
  weighting: TwinWeighting,
  adminId: string,
): Promise<void> {
  const checked = validTwinWeighting(weighting);
  if (!checked) throw new Error("Twin weighting out of range");
  const row = {
    key: KEYS.twinWeighting,
    value: JSON.stringify(checked),
    description:
      "How the Everybody Eats, Served twin scene matches two volunteers",
  };
  await prisma.siteSetting.upsert({
    where: { key: row.key },
    create: { ...row, category: YEAR_IN_REVIEW_CATEGORY, updatedBy: adminId },
    update: { value: row.value, updatedBy: adminId },
  });
}

/**
 * How batches render: whether they're paused, and how much of the server
 * each video may use. Read by the render loop before every batch video, so a
 * change takes effect from the next one.
 */
export async function getRenderSettings(): Promise<RenderSettings> {
  const row = await prisma.siteSetting.findUnique({
    where: { key: KEYS.render },
    select: { value: true },
  });
  return readRenderSettings(row?.value);
}

export async function saveRenderSettings(
  change: Partial<RenderSettings>,
  adminId: string,
): Promise<RenderSettings> {
  const next = readRenderSettings(
    JSON.stringify({ ...(await getRenderSettings()), ...change }),
  );
  const row = {
    key: KEYS.render,
    value: JSON.stringify(next),
    description:
      "Whether Everybody Eats, Served batches are paused, and their pace",
  };
  await prisma.siteSetting.upsert({
    where: { key: row.key },
    create: { ...row, category: YEAR_IN_REVIEW_CATEGORY, updatedBy: adminId },
    update: { value: row.value, updatedBy: adminId },
  });
  return next;
}

/**
 * Admins manage Everybody Eats, Served: the admin page, watching anyone's
 * video, generating videos in batches, and seeing theirs before it's
 * switched on.
 */
export type YearInReviewViewer = {
  role?: string | null;
  email?: string | null;
};

export function canManageYearInReview(viewer: YearInReviewViewer): boolean {
  return viewer.role === "ADMIN";
}

/**
 * Everyone can open their video once it's switched on. Managers can open
 * theirs before that, to check the year before everyone else sees it.
 */
export function canViewYearInReview(
  settings: YearInReviewSettings,
  viewer: YearInReviewViewer,
): boolean {
  return settings.enabled || canManageYearInReview(viewer);
}
