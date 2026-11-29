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
 * at the same address is reused (re-enabled if it was disabled); a name that
 * is taken by a venue elsewhere is refused so the admin can pick a distinct
 * name.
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
    if (!existing.isActive) {
      await prisma.location.update({
        where: { id: existing.id },
        data: { isActive: true },
      });
    }
    return {
      status: "existing",
      venue: {
        name: existing.name,
        address: existing.address,
        isPopup: existing.isPopup,
      },
      reenabled: !existing.isActive,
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
