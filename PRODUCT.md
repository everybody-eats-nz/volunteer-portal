# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Scope: this record covers the web portal in `web/` (volunteer portal, admin dashboard, API backend). The Expo mobile app in `mobile/` gets its own scoped record later; it shares the brand fonts, colours and voice but is not documented here.

## Users

Primary: Everybody Eats volunteers in New Zealand. They browse and sign up for shifts (service nights), track their mahi through achievements, hours and a leaderboard, connect with friends, answer surveys, and manage their profile, often from a phone.

Also present in the codebase (not confirmed as design priority): admins and restaurant managers who run scheduling, signup approvals, volunteer management, and koha/budget/meals-served reporting under `/admin`.

## Product Purpose

Manage volunteers for a charitable, pay-what-you-can restaurant: scheduling shifts and signups, approving and waitlisting volunteers, recognising their contribution, and giving staff the operational picture (meals served, koha, budgets, events and catering). Success means shifts are filled by volunteers who feel welcomed and recognised, and staff spend less time on admin.

## Positioning

Built for a charity restaurant whānau, not a generic rota tool. Shifts are service nights at a pay-what-you-can restaurant, and warmth, belonging and Te Reo Māori are part of the product. A neighbouring volunteer-management tool could not truthfully claim that community.

## Operating Context

- All times default to `Pacific/Auckland`.
- Volunteers use the web portal and the mobile companion app against the same REST API.
- Multiple restaurant locations; admins schedule shifts per location from templates.
- Emails go out through Campaign Monitor; realtime notifications via SSE; analytics via PostHog.

## Capabilities and Constraints

- Next.js 16 (App Router, React 19), Prisma 7 + PostgreSQL, NextAuth (OAuth, credentials, passkeys), Tailwind v4 + shadcn/ui, motion.dev for animation (not CSS animation).
- Shift signups with status tracking, auto-approval rules, waitlists, regular volunteers, a cap on pending applications.
- Gamification (achievements, leaderboard), friends with privacy controls, notifications, surveys, resource hub, "Everybody Eats, Served" year-in-review video.
- Admin analytics: meals served, koha budget, events and catering, 48-hour response report.
- Te Reo Māori woven through copy: "Kia ora", "mahi", "whānau", "Ka pai", "Ngā mihi".

## Brand Commitments

Shared with the marketing site (everybodyeats.nz): Fraunces for headings (light weight, one italic accent word), Plus Jakarta Sans for body on web, cream paper surfaces with forest green. Te Reo Māori warmth is part of the voice. Specific visual decisions are not recorded here.

## Evidence on Hand

Logos and assets in `web/public/` (`everybody-eats-logo.svg`, `logo.svg`, `hero.jpg`, `og-image.png`, `patterns/`, `fonts/`). Real operational data exists in production; no testimonials or case studies are on file, so none should be invented.

## Product Principles

1. Volunteers are whānau, not headcount: copy and recognition should feel warm and personal.
2. Emphasise open spots and contribution, not scarcity or pressure.
3. Respect volunteer privacy: others' details are shown only per their chosen visibility.
4. Admin tools favour speed and clarity over expression.
5. Keep web and mobile feeling like one product.

## Accessibility & Inclusion

No product-specific standard has been established. Volunteers span ages and abilities, and the product serves a New Zealand audience; treat WCAG AA as the working floor until the user states otherwise.
