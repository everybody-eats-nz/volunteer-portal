import Image, { type StaticImageData } from "next/image";
import restaurantTables from "@/assets/photos/restaurant-tables.webp";
import wellingtonLadle from "@/assets/photos/wellington-ladle.webp";
import volunteerCrew from "@/assets/photos/volunteer-crew.webp";
import platedDish from "@/assets/photos/plated-dish.webp";
import wellingtonDiningRoom from "@/assets/photos/wellington-dining-room.webp";
import platingUp from "@/assets/photos/plating-up.webp";
import communityHongi from "@/assets/photos/community-hongi.webp";
import wellingtonServing from "@/assets/photos/wellington-serving.webp";
import kohaTin from "@/assets/photos/koha-tin.webp";
import wellingtonLaughing from "@/assets/photos/wellington-laughing.webp";
import communityDining from "@/assets/photos/community-dining.webp";
import soupStir from "@/assets/photos/soup-stir.webp";

type Photo = { image: StaticImageData; alt: string };

const ROWS: { duration: number; photos: Photo[] }[] = [
  {
    duration: 260,
    photos: [
      {
        image: restaurantTables,
        alt: "People enjoying meals together at Everybody Eats restaurant",
      },
      {
        image: wellingtonLadle,
        alt: "A smiling volunteer holding a ladle in the Wellington kitchen",
      },
      {
        image: volunteerCrew,
        alt: "A crew of Everybody Eats volunteers smiling together after service",
      },
      {
        image: platedDish,
        alt: "A restaurant-quality plated meal of pasta with fresh basil",
      },
      {
        image: wellingtonDiningRoom,
        alt: "Everybody Eats' warm dining room set with communal tables",
      },
      { image: platingUp, alt: "A volunteer plating up dishes during dinner service" },
    ],
  },
  {
    duration: 320,
    photos: [
      {
        image: communityHongi,
        alt: "A volunteer greeting the room with hands together at a community dinner",
      },
      {
        image: wellingtonServing,
        alt: "A volunteer serving a plated dessert over the kitchen pass",
      },
      {
        image: kohaTin,
        alt: "A koha tin thanking diners for their pay-what-you-can support",
      },
      {
        image: wellingtonLaughing,
        alt: "Two volunteers laughing together over a tray of kai",
      },
      {
        image: communityDining,
        alt: "Diners sharing kai outside the Everybody Eats restaurant",
      },
      { image: soupStir, alt: "A volunteer laughing while stirring a big pot of soup" },
    ],
  },
];

/**
 * The long table, in motion: two rows of real dining photos slide slowly
 * sideways, both the same way, a few pixels a second. Each row holds its
 * photos twice so the loop is seamless; the second copy is hidden from
 * assistive tech. Motion pauses on hover and stops under reduced-motion
 * (see .mosaic-row). Pure CSS, so the server HTML is the finished page.
 */
export function HomeMosaic() {
  return (
    <div
      className="mosaic grid h-full grid-rows-2 gap-2.5 lg:gap-3"
      data-testid="hero-mosaic"
    >
      {ROWS.map((row, r) => (
        <div key={r} className="min-h-0 overflow-hidden">
          <div
            className="mosaic-row flex h-full w-max"
            style={{ "--mosaic-dur": `${row.duration}s` } as React.CSSProperties}
          >
            {[0, 1].map((copy) =>
              row.photos.map((photo, i) => (
                <div
                  key={`${copy}-${i}`}
                  aria-hidden={copy === 1 || undefined}
                  className="relative mr-2.5 aspect-[4/5] h-full shrink-0 overflow-hidden rounded-[1.5rem] bg-forest-500 lg:mr-3 lg:rounded-[2rem]"
                >
                  <Image
                    src={photo.image}
                    alt={copy === 1 ? "" : photo.alt}
                    fill
                    // Only the first three tiles of each row are on screen at
                    // load; the rest (and the whole second copy) stay lazy.
                    priority={copy === 0 && i < 3}
                    // Tile width follows row height (aspect 4/5), not the viewport.
                    sizes="(max-width: 1024px) 120px, 256px"
                    className="object-cover"
                    style={{ objectPosition: "center 30%" }}
                    data-testid={r === 0 && copy === 0 && i === 0 ? "hero-image" : undefined}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
