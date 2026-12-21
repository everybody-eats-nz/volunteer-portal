import { z } from "zod";

/**
 * Most volunteers one bulk action may touch: the largest table page. Shared
 * by the API and the page-size options, so a full page is always actionable.
 */
export const BULK_ACTION_MAX_USERS = 100;

/** A selection of volunteers for a bulk action: one table page at most. */
export const bulkUserIdsSchema = z
  .array(z.string().min(1))
  .min(1, "Select at least one volunteer")
  .max(
    BULK_ACTION_MAX_USERS,
    `Select at most ${BULK_ACTION_MAX_USERS} volunteers at a time`
  )
  .transform((ids) => [...new Set(ids)]);
