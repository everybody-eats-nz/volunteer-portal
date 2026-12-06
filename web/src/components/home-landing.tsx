import Link from "next/link";
import Image from "next/image";
import {
  HomePageWrapper,
  HeroContent,
} from "@/components/home-animated";
import { HomeMosaic } from "@/components/home-mosaic";
import { getHomeStats } from "@/lib/home-stats";
import { APP_STORE_URL, GOOGLE_PLAY_URL } from "@/lib/app-links";
// Static imports → Next fingerprints each file with a content hash in its URL,
// so updating an image busts every cache (browser, optimizer, CDN) on its own.
import appHomeScreen from "@/assets/app-home-screen.png";
import communityDining from "@/assets/photos/community-dining.webp";
import platingUp from "@/assets/photos/plating-up.webp";
import kohaTin from "@/assets/photos/koha-tin.webp";
import wellingtonServing from "@/assets/photos/wellington-serving.webp";
import { Sparkle } from "@/components/sparkle";

/* Pill buttons — shared brand system with the marketing site
   (marketing-cms STYLEGUIDE.md: btn-primary / btn-accent / btn-ghost). */
const pill =
  "inline-flex items-center justify-center rounded-full px-7 py-3.5 text-sm font-medium transition-all duration-200";
const pillPrimary = `${pill} bg-forest-500 text-cream-50 hover:bg-forest-600 dark:bg-cream-50 dark:text-forest-700 dark:hover:bg-cream-200 motion-safe:hover:-translate-y-0.5 hover:shadow-lg motion-safe:active:translate-y-0`;
const pillGhost = `${pill} border border-forest-500/30 text-forest-700 hover:bg-forest-700 hover:text-cream-50 hover:border-forest-700 dark:border-cream-50/30 dark:text-cream-50 dark:hover:bg-cream-50 dark:hover:text-forest-700`;

function AppStoreBadge({ className }: { className?: string }) {
  return (
    <a
      href={APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="app-store-badge"
      className={`group inline-flex items-center gap-3 rounded-2xl bg-[#1a1410] px-5 py-3 text-cream-50 ring-1 ring-cream-50/20 transition-all duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-lg hover:ring-sun-200/60 ${className ?? ""}`}
    >
      <svg viewBox="0 0 384 512" fill="currentColor" aria-hidden className="h-7 w-7">
        <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
      </svg>
      <span className="text-left leading-tight">
        <span className="block text-[0.65rem] uppercase tracking-[0.08em] text-cream-50/70">
          Download on the
        </span>
        <span className="block font-accent text-lg font-medium">App Store</span>
      </span>
    </a>
  );
}

function GooglePlayBadge({ className }: { className?: string }) {
  return (
    <a
      href={GOOGLE_PLAY_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="google-play-badge"
      className={`group inline-flex items-center gap-3 rounded-2xl bg-[#1a1410] px-5 py-3 text-cream-50 ring-1 ring-cream-50/20 transition-all duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-lg hover:ring-sun-200/60 ${className ?? ""}`}
    >
      <svg viewBox="0 0 512 512" fill="currentColor" aria-hidden className="h-6 w-6">
        <path d="M325.3 234.3 104.6 13l280.8 161.2-60.1 60.1zM47 0C34 6.8 25.3 19.2 25.3 35.3v441.3c0 16.1 8.7 28.5 21.7 35.3l256.6-256L47 0zm425.2 225.6-58.9-34.1-65.7 64.5 65.7 64.5 60.1-34.1c18-14.3 18-46.5-1.2-60.8zM104.6 499l280.8-161.2-60.1-60.1L104.6 499z" />
      </svg>
      <span className="text-left leading-tight">
        <span className="block text-[0.65rem] uppercase tracking-[0.08em] text-cream-50/70">
          Get it on
        </span>
        <span className="block font-accent text-lg font-medium">Google Play</span>
      </span>
    </a>
  );
}

/** App preview — real home-screen screenshot in a slim device frame. */
function PhoneMock() {
  return (
    <div aria-hidden className="relative mx-auto w-[250px] sm:w-[270px]">
      {/* Sun disc peeking out behind the device */}
      <div className="absolute -top-8 -left-10 h-28 w-28 rounded-full bg-sun-200 rotate-12 shadow-xl" />
      <div className="relative rotate-2 overflow-hidden rounded-[2.75rem] border border-cream-50/15 bg-forest-800 p-2 shadow-2xl">
        <Image
          src={appHomeScreen}
          alt=""
          sizes="270px"
          className="h-auto w-full rounded-[2.25rem]"
        />
      </div>
    </div>
  );
}

const FEATURES = [
  {
    title: "Community Impact",
    copy: "Join hundreds of volunteers making a real difference in our communities across New Zealand.",
    testId: "feature-community-impact",
  },
  {
    title: "Flexible Scheduling",
    copy: "Choose shifts that fit your schedule. From prep work to service, find opportunities that work for you.",
    testId: "feature-flexible-scheduling",
  },
  {
    title: "Meaningful Work",
    copy: "Help fight food waste and food insecurity while building connections in your local community.",
    testId: "feature-meaningful-work",
  },
] as const;

const CTA_PHOTOS = [
  {
    image: wellingtonServing,
    alt: "A volunteer serving a plated dessert over the kitchen pass",
  },
  {
    image: kohaTin,
    alt: "A koha tin thanking diners for their pay-what-you-can support",
  },
  {
    image: platingUp,
    alt: "A volunteer plating up dishes during dinner service",
  },
] as const;

const nf = new Intl.NumberFormat("en-NZ");

/**
 * Public landing page — single canonical version, styled to match the
 * marketing site (new.everybodyeats.nz): cream paper surfaces, forest
 * panels, sun-yellow accents, Fraunces light display headings.
 */
export async function HomeLanding() {
  const stats = await getHomeStats();

  return (
    <HomePageWrapper data-testid="home-page">
      {/* ============ Hero: the open seat ============ */}
      <section
        className="relative px-2.5 pb-14 pt-2 sm:px-4 sm:pb-20 lg:px-6"
        data-testid="hero-section"
      >
        <div className="relative mx-auto max-w-[96rem]">
          <div className="h-72 sm:h-96 lg:h-[40rem]">
            <HomeMosaic />
          </div>
          <HeroContent className="relative z-10 mx-3 -mt-14 sm:mx-8 sm:-mt-20 lg:absolute lg:bottom-12 lg:left-12 lg:mx-0 lg:mt-0 lg:w-[min(46rem,58%)]">
            <div className="relative rounded-[2rem] bg-cream-50 px-6 pb-8 pt-9 shadow-[0_30px_60px_-30px_rgba(14,42,28,0.45)] sm:rounded-[2.5rem] sm:px-12 sm:pb-12 sm:pt-12 dark:bg-forest-700">
              {/* A place card, propped on the table */}
              <span aria-hidden className="absolute -top-4 right-6 inline-block -rotate-3 rounded-xl bg-sun-200 px-4 py-2 font-accent text-sm font-medium text-forest-700 shadow-sm sm:right-12">
                Reserved for you
              </span>
              <h1
                className="display text-5xl leading-[0.98] tracking-tight text-forest-700 sm:text-6xl lg:text-7xl dark:text-cream-50"
                data-testid="hero-title"
              >
                There&apos;s a <em>seat</em> with your name on it
              </h1>
              <p
                className="mt-6 max-w-xl text-lg leading-relaxed text-forest-700/85 dark:text-cream-50/85"
                data-testid="hero-description"
              >
                Everybody Eats is an innovative, charitable restaurant turning
                rescued food into 3-course meals, pay what you can. Come and
                help us set the table.
              </p>
              <div
                className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
                data-testid="hero-actions"
              >
                <Link
                  href="/shifts"
                  className={`${pillPrimary} group gap-2 text-base`}
                  data-testid="hero-browse-shifts-button"
                >
                  <span>Browse volunteer shifts</span>
                  <svg
                    className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-1"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M13 7l5 5m0 0l-5 5m5-5H6"
                    />
                  </svg>
                </Link>
                <Link
                  href="/register"
                  className={pillGhost}
                  data-testid="hero-join-volunteer-button"
                >
                  Join as volunteer
                </Link>
              </div>
              {stats.openSpots > 0 && (
                <p
                  className="mt-6 inline-flex rounded-full bg-sun-200 px-4 py-2 text-sm font-semibold text-forest-700 tabular-nums"
                  data-testid="hero-open-spots"
                >
                  {nf.format(stats.openSpots)} open{" "}
                  {stats.openSpots === 1 ? "spot" : "spots"} across{" "}
                  {nf.format(stats.openShiftsCount)}{" "}
                  {stats.openShiftsCount === 1 ? "shift" : "shifts"}
                </p>
              )}
            </div>
          </HeroContent>
        </div>
      </section>

      {/* ============ Impact stats ============ */}
      <section
        className="mx-auto max-w-[88rem] px-5 py-20 sm:px-8 sm:py-24 lg:px-12"
        data-testid="stats-section"
      >
        <div className="mb-12">
          <h2 className="display text-4xl tracking-tight text-forest-700 sm:text-6xl dark:text-cream-50">
            The <em>mahi</em>, in numbers
          </h2>
        </div>
        <div className="grid divide-y divide-forest-500/15 rounded-[2rem] bg-cream-100 shadow-[0_30px_60px_-30px_rgba(14,42,28,0.35)] sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:rounded-[2.5rem] dark:divide-cream-50/15 dark:bg-forest-700">
          {[
            { value: stats.volunteers, label: "Volunteers strong" },
            { value: stats.mealsServed, label: "Meals served" },
            { value: stats.hoursLogged, label: "Hours of mahi" },
          ].map((s) => (
            <div key={s.label} className="px-8 py-10 sm:px-10 sm:py-14">
              <div className="display text-5xl tracking-tight text-forest-700 tabular-nums sm:text-6xl lg:text-7xl dark:text-cream-50">
                {nf.format(s.value)}
              </div>
              <div className="mt-3 text-sm uppercase tracking-[0.15em] text-forest-500/85 dark:text-cream-50/55">
                {s.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ============ Why volunteer ============ */}
      <section
        className="mx-auto max-w-[88rem] px-5 pb-20 sm:px-8 sm:pb-24 lg:px-12"
        data-testid="features-section"
      >
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="relative aspect-[3/2] overflow-hidden rounded-[2rem] sm:rounded-[3rem] lg:col-span-7">
            <Image
              src={communityDining}
              alt="Diners sharing kai outside the Everybody Eats restaurant"
              fill
              sizes="(max-width: 1024px) 100vw, 58vw"
              className="object-cover"
            />
          </div>
          <div className="lg:col-span-5">
            <h2 className="display text-4xl tracking-tight text-forest-700 sm:text-5xl dark:text-cream-50">
              Good kai, good <em>company</em>
            </h2>
            <div className="mt-10 space-y-8">
              {FEATURES.map((f) => (
                <div key={f.testId} data-testid={f.testId}>
                  <h3 className="display display-medium text-2xl tracking-tight text-forest-700 dark:text-cream-50">
                    {f.title}
                  </h3>
                  <p className="mt-2 max-w-md leading-relaxed text-forest-700/80 dark:text-cream-50/75">
                    {f.copy}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ============ Mobile app ============ */}
      <section
        className="mx-auto max-w-[88rem] px-5 pb-20 sm:px-8 sm:pb-24 lg:px-12"
        data-testid="app-section"
      >
        <div className="grain relative overflow-hidden rounded-[3rem] bg-forest-700 px-8 py-16 text-cream-50 sm:px-16 sm:py-20">
          {/* Warm sun glow — radial gradient rather than a blur filter, which
              escapes the rounded-corner clip on composited layers in Chromium */}
          <div
            className="absolute -bottom-32 -right-32 h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(closest-side,rgb(248_251_105/0.18),transparent)]"
            aria-hidden
          />
          <Image
            src="/patterns/kawakawa.avif"
            alt=""
            width={416}
            height={153}
            aria-hidden
            className="pointer-events-none absolute -right-8 top-0 w-80 opacity-20 sm:w-[26rem]"
          />
          <div className="relative grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <h2
                className="display text-4xl tracking-tight sm:text-6xl"
                data-testid="app-section-title"
              >
                Take the <em>mahi</em> with you
              </h2>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-cream-50/85">
                Browse shifts, book in seconds and get a nudge before service —
                the Everybody Eats app keeps your volunteering whānau in your
                pocket, wherever you are.
              </p>
              <ul className="mt-8 space-y-3 text-cream-50/85">
                {[
                  "Book and manage shifts on the go",
                  "Reminders so you never miss a service",
                  "Track your hours and achievements",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <Sparkle className="mt-1 h-4 w-4 shrink-0 text-sun-200" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div
                className="mt-10 flex flex-wrap items-center gap-4"
                data-testid="app-store-buttons"
              >
                <AppStoreBadge />
                <GooglePlayBadge />
              </div>
            </div>
            <div className="hidden lg:col-span-5 lg:block">
              <PhoneMock />
            </div>
          </div>
        </div>
      </section>

      {/* ============ Final CTA ============ */}
      <section
        className="mx-auto max-w-[88rem] px-5 pb-24 sm:px-8 sm:pb-32 lg:px-12"
        data-testid="cta-section"
      >
        <div data-testid="final-cta-section">
          <div className="grid h-44 grid-cols-2 gap-2.5 sm:h-72 sm:grid-cols-3 lg:gap-3">
            {CTA_PHOTOS.map((t, i) => (
              <div
                key={t.alt}
                className={`relative overflow-hidden rounded-[1.5rem] sm:rounded-[2rem] ${i === 2 ? "hidden sm:block" : ""}`}
              >
                <Image
                  src={t.image}
                  alt={t.alt}
                  fill
                  sizes="(max-width: 640px) 50vw, 33vw"
                  className="object-cover"
                  style={{ objectPosition: "center 30%" }}
                />
              </div>
            ))}
          </div>
          <div className="relative z-10 mx-3 -mt-12 rounded-[2rem] bg-cream-100 px-6 pb-10 pt-12 text-center shadow-[0_30px_60px_-30px_rgba(14,42,28,0.45)] sm:mx-auto sm:-mt-24 sm:max-w-3xl sm:rounded-[2.5rem] sm:px-12 sm:pb-14 sm:pt-14 dark:bg-forest-700">
            <span aria-hidden className="absolute -top-4 left-1/2 inline-block -translate-x-1/2 rotate-2 rounded-xl bg-sun-200 px-4 py-2 font-accent text-sm font-medium text-forest-700 shadow-sm">
              Still open
            </span>
            <h2
              className="display text-4xl tracking-tight text-forest-700 sm:text-5xl dark:text-cream-50"
              data-testid="final-cta-title"
            >
              Ready to Make a <em>Difference</em>?
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-forest-700/85 dark:text-cream-50/85">
              Every volunteer hour contributes to stronger, more connected
              communities. Join us in our mission to ensure everybody eats.
            </p>
            <div
              className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"
              data-testid="final-cta-buttons"
            >
              <Link
                href="/register"
                className={`${pillPrimary} text-base`}
                data-testid="final-get-started-button"
              >
                Get Started
              </Link>
              <Link
                href="/login"
                className={pillGhost}
                data-testid="final-sign-in-button"
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>
    </HomePageWrapper>
  );
}
