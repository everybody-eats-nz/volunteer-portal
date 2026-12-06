import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireMobileUser } from "@/lib/mobile-auth";
import { hasLiveWaitlistOffer } from "@/lib/waitlist-offers.server";
import { needsWaitlistConfirmation, offerDeadlineLabel } from "@/lib/waitlist";
import {
  getShiftEffectiveCount,
  shiftCapacityCountSelect,
  SPOT_TAKING_STATUSES,
} from "@/lib/placeholder-utils";
import {
  getMissingProfileFields,
  isProfileComplete,
} from "@/lib/profile-completion";
import { requiresGuardianName } from "@/lib/guardian-validation";
import { getCmsEventsForShift } from "@/lib/services/marketing-cms";
import { getDayLeadsForShifts } from "@/lib/day-leads.server";
import { formatInNZT } from "@/lib/timezone";
import { isSignupVisible } from "@/lib/signup-visibility";
import { apiPhotoUrl } from "@/lib/profile-photo-urls";

/**
 * GET /api/mobile/shifts/[id]
 *
 * Returns detailed shift information for the mobile app, including:
 * - Basic shift info (id, start, end, location, capacity, notes, shiftType)
 * - signedUp count (CONFIRMED signups)
 * - waitlistCount (volunteers waiting for a place)
 * - The current user's signup status for this shift (if any)
 * - List of signups with friend status
 * - Marketing CMS events at the same restaurant on the same day
 * - dayLeads: the Chef and FOH Manager (first names) running the shift's day,
 *   or null when neither is listed
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireMobileUser(request);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const { userId } = auth;

  // Fetch the shift with all related data
  const shift = await prisma.shift.findUnique({
    where: { id },
    include: {
      shiftType: true,
      signups: {
        where: {
          status: {
            in: ["CONFIRMED", "PENDING", "WAITLISTED", "REGULAR_PENDING"],
          },
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              firstName: true,
              lastName: true,
              profilePhotoUrl: true,
              friendVisibility: true,
            },
          },
        },
      },
      _count: shiftCapacityCountSelect(SPOT_TAKING_STATUSES),
    },
  });

  if (!shift) {
    return NextResponse.json({ error: "Shift not found" }, { status: 404 });
  }

  // Account-level signup eligibility (mirrors the gates in the signup POST
  // route) so the app can disable the CTA up front instead of only surfacing
  // a server error on submit.
  const userRecord = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      emailVerified: true,
      profileCompleted: true,
      requiresParentalConsent: true,
      parentalConsentReceived: true,
      firstName: true,
      phone: true,
      dateOfBirth: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      volunteerAgreementAccepted: true,
      healthSafetyPolicyAccepted: true,
    },
  });

  // Get the current user's friendship data to determine who is a friend
  const friendships = await prisma.friendship.findMany({
    where: {
      status: "ACCEPTED",
      OR: [{ userId }, { friendId: userId }],
    },
    select: {
      userId: true,
      friendId: true,
    },
  });

  // Build a set of friend IDs
  const friendIds = new Set<string>();
  for (const f of friendships) {
    if (f.userId === userId) {
      friendIds.add(f.friendId);
    } else {
      friendIds.add(f.userId);
    }
  }

  // Marketing CMS events at this restaurant on the shift's day, so volunteers
  // know when a special event runs during their service.
  // ...and who's running that day, so they know who they'll be working with.
  const [cmsEvents, dayLeadsMap] = await Promise.all([
    getCmsEventsForShift(shift.location, shift.start),
    getDayLeadsForShifts([shift]),
  ]);
  const dayLeads = shift.location
    ? (dayLeadsMap[shift.location]?.[formatInNZT(shift.start, "yyyy-MM-dd")] ??
      null)
    : null;

  // Find the current user's signup for this shift (any active status)
  const userSignup = shift.signups.find((s) => s.userId === userId);
  const userStatus = userSignup?.status ?? null;

  // A live waitlist offer: a place is being held for them until this moment,
  // and the screen shows accept/decline instead of the usual standby copy.
  const hasOffer = Boolean(userSignup && hasLiveWaitlistOffer(userSignup));
  const waitlistOfferExpiresAt = hasOffer
    ? userSignup!.waitlistOfferExpiresAt!.toISOString()
    : null;
  // Worded server-side in NZ time. "today"/"tomorrow" computed on the phone
  // would be wrong for a volunteer whose device is in another timezone.
  const waitlistOfferExpiresLabel = hasOffer
    ? offerDeadlineLabel(userSignup!.waitlistOfferExpiresAt!)
    : null;

  // Put on the waitlist by the team and not yet kept: the screen asks them to
  // keep their place or leave, and no place is offered until they keep it.
  const waitlistNeedsConfirmation = Boolean(
    userSignup && needsWaitlistConfirmation(userSignup)
  );

  // Count confirmed signups + unregistered placeholders
  const signedUpCount = getShiftEffectiveCount(shift);

  // How many volunteers are waiting for a place. Sent as its own field rather
  // than counted off `signups` so the app never has to infer it from a list
  // that gets filtered for privacy before it is rendered.
  const waitlistCount = shift.signups.filter(
    (s) => s.status === "WAITLISTED"
  ).length;

  // Build signups list (all active signups) for the "Who's on this mahi" section.
  // Each entry carries its status so the app can separate volunteers who are
  // confirmed from those still waiting on an admin. REGULAR_PENDING is folded
  // into PENDING because volunteers see no difference between the two.
  // Anyone the viewer isn't allowed to see (signup-visibility.ts) is sent
  // as an anonymous entry - the signup's own id, no name, photo or friend
  // flag - so the app can count them but has nothing to look them up by.
  const signups = shift.signups.map((s) => {
    const isSelf = s.user.id === userId;
    const visible = isSelf || isSignupVisible(s, friendIds);
    const displayName =
      s.user.name ??
      [s.user.firstName, s.user.lastName].filter(Boolean).join(" ") ??
      "Volunteer";

    return {
      id: visible ? s.user.id : s.id,
      name: isSelf ? "You" : visible ? displayName : "Volunteer",
      profilePhotoUrl: visible
        ? apiPhotoUrl(s.user.id, s.user.profilePhotoUrl)
        : null,
      isFriend: visible && friendIds.has(s.user.id),
      status: s.status === "REGULAR_PENDING" ? "PENDING" : s.status,
    };
  });

  return NextResponse.json({
    id: shift.id,
    shiftType: {
      id: shift.shiftType.id,
      name: shift.shiftType.name,
      description: shift.shiftType.description ?? "",
    },
    start: shift.start.toISOString(),
    end: shift.end.toISOString(),
    location: shift.location ?? "TBC",
    capacity: shift.capacity,
    signedUp: signedUpCount,
    waitlistCount,
    status: userStatus,
    waitlistOfferExpiresAt,
    waitlistOfferExpiresLabel,
    waitlistNeedsConfirmation,
    notes: shift.notes,
    signups,
    dayLeads,
    events: cmsEvents.map((event) => ({
      id: event.id,
      name: event.name,
      date: event.date,
      displayTime: event.displayTime,
      description: event.shortDescription,
      imageUrl: event.imageUrl,
      url: event.url,
      priceLabel: event.priceLabel,
      ticketUrl: event.ticketUrl,
    })),
    eligibility: {
      emailVerified: Boolean(userRecord?.emailVerified),
      // Derived from the required fields rather than the `profileCompleted`
      // flag: a stale flag left volunteers staring at "your profile is
      // incomplete" with an empty list of things to fix.
      profileComplete: Boolean(userRecord && isProfileComplete(userRecord)),
      // Which required profile fields still need filling in, so the signup
      // sheet can tell the volunteer exactly what to complete.
      missingProfileFields: userRecord
        ? getMissingProfileFields(userRecord)
        : [],
      needsParentalConsent: Boolean(
        userRecord?.requiresParentalConsent &&
          !userRecord?.parentalConsentReceived
      ),
      // Volunteers aged 14 and under must name a parent/guardian on signup,
      // so the sheet can collect it up front. Computed server-side to keep
      // the age rule in one place (the signup routes enforce it).
      guardianRequired: requiresGuardianName(userRecord?.dateOfBirth),
    },
  });
}
