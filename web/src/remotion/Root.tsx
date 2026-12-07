import { Composition, type CalculateMetadataFunction } from "remotion";
import { YearInReview } from "./year-in-review/YearInReview";
import {
  yearInReviewSchema,
  type YearInReviewProps,
} from "./year-in-review/schema";
import { FPS, getDurationInFrames } from "./year-in-review/timeline";

// Scenes come and go with the volunteer's data, so the length does too.
const calculateMetadata: CalculateMetadataFunction<YearInReviewProps> = ({
  props,
}) => ({
  durationInFrames: getDurationInFrames(props),
  defaultOutName: `everybody-eats-served-${props.year}-${props.firstName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}`,
});

/**
 * Remotion Studio entry. The default props are a sample volunteer; load a
 * real one with `npm run video:props` and pass `--props` to Studio or render.
 */
export const RemotionRoot = () => (
  <Composition
    id="YearInReview"
    component={YearInReview}
    schema={yearInReviewSchema}
    calculateMetadata={calculateMetadata}
    durationInFrames={1500}
    fps={FPS}
    width={1080}
    height={1920}
    defaultProps={{
      year: 2026,
      firstName: "Aroha",
      photoUrl: null,
      shifts: {
        completed: 38,
        hours: 121,
        nights: 34,
        first: {
          date: "2026-01-15T04:30:00.000Z",
          location: "Wellington",
          role: "Kitchen Prep",
        },
      },
      impact: { mealsServed: 2140, foodSavedKg: 1070 },
      rhythm: {
        months: [2, 3, 4, 3, 5, 4, 6, 3, 2, 3, 2, 1],
        busiestMonth: 6,
        favouriteWeekday: 4,
        favouriteWeekdayCount: 17,
      },
      roles: [
        { name: "Kitchen Prep", count: 14 },
        { name: "Front of House", count: 11 },
        { name: "Dishwasher", count: 8 },
        { name: "FOH Set-Up & Service", count: 5 },
      ],
      locations: [
        { name: "Wellington", count: 30 },
        { name: "Onehunga", count: 8 },
      ],
      crew: {
        alongside: 142,
        newFriends: 6,
        newFriendFaces: [
          { name: "Aroha", photoUrl: null },
          { name: "Wiremu", photoUrl: null },
          { name: "Priya", photoUrl: null },
          { name: "Josh", photoUrl: null },
          { name: "Lena", photoUrl: null },
        ],
        friends: [
          {
            name: "Mere",
            photoUrl: null,
            nights: 9,
            months: [0, 1, 2, 1, 0, 1, 2, 0, 1, 0, 1, 0],
            weekday: 4,
            role: "Kitchen Prep",
          },
          {
            name: "Sam",
            photoUrl: null,
            nights: 6,
            months: [0, 0, 0, 1, 1, 2, 0, 0, 1, 1, 0, 0],
            weekday: 4,
            role: "Front of House",
          },
          {
            name: "Tama",
            photoUrl: null,
            nights: 4,
            months: [2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0],
            weekday: 2,
            role: null,
          },
        ],
      },
      achievements: [
        {
          name: "First Steps",
          icon: "🌟",
          description: "Complete your first volunteer shift",
        },
        {
          name: "Getting Started",
          icon: "⭐",
          description: "Complete 5 volunteer shifts",
        },
        {
          name: "Making a Difference",
          icon: "🎯",
          description: "Complete 10 volunteer shifts",
        },
        {
          name: "Veteran Volunteer",
          icon: "🏆",
          description: "Complete 25 volunteer shifts",
        },
        {
          name: "Century Club",
          icon: "💯",
          description: "Volunteer for 100 hours",
        },
      ],
      topPercent: 8,
      organisation: {
        mealsServed: 31480,
        serviceNights: 412,
        volunteers: 640,
        volunteerHours: 9870,
      },
      twin: {
        initials: "HW",
        place: "Wellington",
        role: "Kitchen Prep",
        weekday: 4,
        busiestMonth: 5,
        shifts: 36,
        since: 2023,
      },
    }}
  />
);
