import { z } from "zod";

/**
 * Everything the "Everybody Eats, Served" video shows, for one volunteer and
 * one calendar year. Built server-side by `getVolunteerYearInReview()` and
 * passed to the composition as input props, so it must stay JSON-serialisable
 * (dates are ISO strings).
 *
 * Optional stories are carried as empty arrays / nulls and the timeline skips
 * their scene, so a volunteer with no friends or no new achievements still gets a
 * video that flows.
 */

const rankedSchema = z.object({
  name: z.string(),
  count: z.number().int().nonnegative(),
});

export const yearInReviewSchema = z.object({
  year: z.number().int(),
  firstName: z.string(),
  /**
   * Their profile photo as stored: a base64 `data:` URI (older uploads), a
   * Supabase Storage URL, or the photo from a Google sign-in.
   */
  photoUrl: z.string().nullable(),
  shifts: z.object({
    completed: z.number().int().positive(),
    /** Whole hours, rounded down like everywhere else in the portal. */
    hours: z.number().int().nonnegative(),
    /** Distinct service nights (day + location) they volunteered on. */
    nights: z.number().int().nonnegative(),
    first: z.object({
      date: z.string(),
      location: z.string().nullable(),
      role: z.string(),
    }),
  }),
  impact: z.object({
    /** People served on the nights they volunteered. */
    mealsServed: z.number().int().nonnegative(),
    foodSavedKg: z.number().int().nonnegative(),
  }),
  rhythm: z.object({
    /** Completed shifts per month, January first. */
    months: z.array(z.number().int().nonnegative()).length(12),
    busiestMonth: z.number().int().min(0).max(11),
    /** 0 = Sunday ... 6 = Saturday (NZ time). */
    favouriteWeekday: z.number().int().min(0).max(6),
    favouriteWeekdayCount: z.number().int().nonnegative(),
  }),
  /** Most-worked shift types, busiest first. */
  roles: z.array(rankedSchema),
  /** Restaurants they volunteered at, busiest first. */
  locations: z.array(rankedSchema),
  crew: z.object({
    /** Other volunteers on the same nights at the same restaurant. */
    alongside: z.number().int().nonnegative(),
    /** Friends they made this year: friend requests accepted either way. */
    newFriends: z.number().int().nonnegative(),
    /**
     * The first few of those friends, in the order they were made, leaving
     * out anyone who keeps their activity private.
     */
    newFriendFaces: z.array(
      z.object({ name: z.string(), photoUrl: z.string().nullable() }),
    ),
    /**
     * Their regular crew: the friends they shared the most nights with
     * (visible friends only), and how those nights break down.
     */
    friends: z.array(
      z.object({
        name: z.string(),
        photoUrl: z.string().nullable(),
        nights: z.number().int().positive(),
        /** Shared nights per month, January first. */
        months: z.array(z.number().int().nonnegative()).length(12),
        /** 0 = Sunday ... 6 = Saturday (NZ time). */
        weekday: z.number().int().min(0).max(6),
        /** The shift type they most often both worked that night. */
        role: z.string().nullable(),
      }),
    ),
  }),
  achievements: z.array(
    z.object({
      name: z.string(),
      icon: z.string(),
      description: z.string(),
    }),
  ),
  /** "Top X%" of volunteers by shifts this year, or null when not notable. */
  topPercent: z.number().int().min(1).max(100).nullable(),
  organisation: z.object({
    mealsServed: z.number().int().nonnegative(),
    serviceNights: z.number().int().nonnegative(),
    volunteers: z.number().int().nonnegative(),
    volunteerHours: z.number().int().nonnegative(),
  }),
  /**
   * Their "mahi twin": the volunteer whose year was most like theirs among
   * those at a different home restaurant. Kept close to anonymous, like
   * Spotify's Audio Twin: their initials, never a name or a photo. Null
   * without a home restaurant or anyone to match.
   */
  twin: z
    .object({
      /** "MS" for Mere Smith; null when they have no name on file. */
      initials: z.string().nullable(),
      /** Their home restaurant, never the volunteer's own. */
      place: z.string(),
      /** Their most-worked shift type this year. */
      role: z.string(),
      /** 0 = Sunday ... 6 = Saturday (NZ time). */
      weekday: z.number().int().min(0).max(6),
      busiestMonth: z.number().int().min(0).max(11),
      shifts: z.number().int().positive(),
      /** The year they first volunteered with Everybody Eats. */
      since: z.number().int(),
    })
    .nullable(),
});

export type YearInReviewProps = z.infer<typeof yearInReviewSchema>;
