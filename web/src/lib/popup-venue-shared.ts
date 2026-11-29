// Client-safe types and limits for pop-up venues (no Prisma import), shared by
// the server logic in popup-venues.ts and the shift-creation dialog.

/** A location as the shift-creation form needs it. */
export interface VenueOption {
  name: string;
  address: string;
  isPopup: boolean;
}

export type AddPopupVenueResult =
  | { status: "created"; venue: VenueOption }
  /** A venue with this name and address already exists, so it is reused (and re-enabled if it was disabled). */
  | { status: "existing"; venue: VenueOption; reenabled: boolean }
  /** The name belongs to a venue at a different address. */
  | { status: "name_taken"; existingAddress: string }
  /** The name and address match a restaurant that was disabled on the Locations page. */
  | { status: "restaurant_disabled"; name: string }
  | { status: "invalid"; field: "name" | "address"; message: string };

export const MAX_VENUE_NAME_LENGTH = 100;
export const MAX_VENUE_ADDRESS_LENGTH = 300;
