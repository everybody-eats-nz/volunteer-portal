"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { addPopupVenue } from "@/lib/popup-venues";
import type { AddPopupVenueResult } from "@/lib/popup-venue-shared";

export type AddPopupVenueActionResult =
  | AddPopupVenueResult
  | { status: "unauthorized" }
  | { status: "error" };

/** Add a pop-up venue from the shift-creation form (admins only). */
export async function addPopupVenueAction(input: {
  name: string;
  address: string;
}): Promise<AddPopupVenueActionResult> {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") return { status: "unauthorized" };

  try {
    return await addPopupVenue({
      name: String(input?.name ?? ""),
      address: String(input?.address ?? ""),
    });
  } catch (error) {
    console.error("Failed to add pop-up venue:", error);
    return { status: "error" };
  }
}
