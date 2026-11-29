import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/client";
import { normalizeLocationName } from "@/lib/locations";
import {
  MAX_VENUE_ADDRESS_LENGTH,
  MAX_VENUE_NAME_LENGTH,
  type AddPopupVenueResult,
} from "@/lib/popup-venue-shared";

function comparableAddress(address: string): string {
  return address.replace(/[\s,]+/g, " ").trim().toLowerCase();
}

/**
 * Add a pop-up venue from the shift-creation form.
 *
 * Shifts store their location as a name and look the address up from the
 * Location row, so each venue must keep its own row: renaming or re-addressing
 * a shared "pop-up" row would rewrite every past shift that used it. This
 * never edits an existing row's name or address. A venue that already exists
 * at the same address is reused (a disabled pop-up is re-enabled; a disabled
 * restaurant is left for the Locations page); a name that is taken by a venue
 * elsewhere is refused so the admin can pick a distinct name.
 *
 * Names are matched case-insensitively here, but the unique index on
 * Location.name is case-sensitive, so two admins adding "St Peters" and
 * "st peters" in the same instant could both succeed. That needs a race no
 * one will hit and only leaves a merge-able duplicate (see the Locations merge
 * tool), so it isn't worth a functional index.
 */
export async function addPopupVenue(
  input: { name: string; address: string },
  retried = false
): Promise<AddPopupVenueResult> {
  const name = normalizeLocationName(input.name);
  const address = input.address.replace(/\s+/g, " ").trim();

  if (name === "") {
    return {
      status: "invalid",
      field: "name",
      message: "Enter the venue's name.",
    };
  }
  if (name.length > MAX_VENUE_NAME_LENGTH) {
    return {
      status: "invalid",
      field: "name",
      message: `Keep the name under ${MAX_VENUE_NAME_LENGTH} characters.`,
    };
  }
  if (address === "") {
    return {
      status: "invalid",
      field: "address",
      message: "Enter the address volunteers should go to.",
    };
  }
  if (address.length > MAX_VENUE_ADDRESS_LENGTH) {
    return {
      status: "invalid",
      field: "address",
      message: `Keep the address under ${MAX_VENUE_ADDRESS_LENGTH} characters.`,
    };
  }

  // Case-insensitive, so "St Peters Hall" can't sit beside "St peters hall"
  // as two venues that look the same in every dropdown.
  const existing = await prisma.location.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: {
      id: true,
      name: true,
      address: true,
      isActive: true,
      isPopup: true,
    },
  });

  if (existing) {
    if (comparableAddress(existing.address) !== comparableAddress(address)) {
      return { status: "name_taken", existingAddress: existing.address };
    }
    // A restaurant that was disabled on the Locations page stays disabled:
    // bringing one back is a decision for that page, not a side effect here.
    if (!existing.isActive && !existing.isPopup) {
      return { status: "restaurant_disabled", name: existing.name };
    }
    // Conditional, so two admins re-enabling at once agree on who did it.
    const { count } = existing.isActive
      ? { count: 0 }
      : await prisma.location.updateMany({
          where: { id: existing.id, isActive: false },
          data: { isActive: true },
        });
    return {
      status: "existing",
      venue: {
        name: existing.name,
        address: existing.address,
        isPopup: existing.isPopup,
      },
      reenabled: count > 0,
    };
  }

  try {
    const created = await prisma.location.create({
      data: { name, address, isActive: true, isPopup: true },
      select: { name: true, address: true, isPopup: true },
    });
    return { status: "created", venue: created };
  } catch (error) {
    // Another admin added the same name between the lookup and the insert:
    // run the lookup again so they get the reuse / name-taken answer.
    if (
      !retried &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return addPopupVenue(input, true);
    }
    throw error;
  }
}
