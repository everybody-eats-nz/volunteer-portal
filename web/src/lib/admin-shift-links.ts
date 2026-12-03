import { formatInNZT } from "@/lib/timezone";

/**
 * The permanent admin link to one shift. Notifications store this in
 * `actionUrl` (SHIFT_SIGNUP_REQUEST, SHIFT_CANCELLATION_MANAGER) because it
 * never goes stale when a shift is moved: `/admin/shifts/[id]` looks the shift
 * up and redirects to whichever roster day it sits on now. It is also the shape
 * `deleteNotificationsForDeletedShifts` matches, so keep the two in step.
 */
export function adminShiftHref(shiftId: string): string {
  return `/admin/shifts/${shiftId}`;
}

/**
 * The Restaurant Schedule roster (`/admin/shifts`) for the NZ day and
 * restaurant a shift sits on. With `highlight`, the roster scrolls to that
 * shift's card and rings it.
 */
export function adminRosterHref(
  shift: { id: string; start: Date; location: string | null },
  { highlight = false }: { highlight?: boolean } = {}
): string {
  const params = new URLSearchParams({
    date: formatInNZT(shift.start, "yyyy-MM-dd"),
  });
  if (shift.location) params.set("location", shift.location);
  if (highlight) params.set("shiftId", shift.id);
  return `/admin/shifts?${params.toString()}`;
}
