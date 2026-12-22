# GLAMNET

A PWA marketplace for independent beauty professionals, built to two specs:

- *GLAMNET — Updated Booking, Calendar & Emergency Work Requirements* — the
  emergency classification, pricing and calendar engine described below; and
- *GLAMNET Open Marketplace Directory v1.0* — vendor storefronts, the
  directory, the dual-commission payout protocol and PIN-released escrow.
  See [Open Marketplace Directory](#open-marketplace-directory) for how each
  of its features maps to the code.

The defining rule: a booking requested **within 12 hours** of its appointment is
an **EMERGENCY** booking and carries a surcharge. That classification is
calculated server-side, shown to the customer before payment, carried through
the vendor's notifications and the whole lifecycle, and reportable in the admin
dashboard.

Every booking is made with **one vendor the customer chose**, from that
vendor's storefront (`/pro/[slug]`). An earlier on-demand flow that sent a
request to the top five vendors and let the first to accept take it has been
retired: its pages and endpoints are gone, old `/book` and `/providers/[id]`
links redirect to search or the vendor's storefront, and any request left
over from it is ended with its card hold released (see Lifecycle).

---

## Stack

| Concern | Choice |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS v4, with all brand values as CSS custom properties |
| Data | Prisma + PostgreSQL |
| Validation | zod on every request body |
| Payments | Stripe Connect Express over the REST API (simulated when unconfigured) |
| Tests | Vitest — 139 unit tests over the booking, commission and escrow rules |

## Getting started

You need a PostgreSQL database — any host will do (Supabase, Neon, Vercel
Postgres, or a local `postgres` container). Copy `.env.example` to `.env` and
fill in the two connection strings, then:

```bash
npm install
npm run db:migrate      # apply the schema
npm run db:seed         # hubs, services, providers, a sample booking
npm run dev
```

Then open http://localhost:3000. Useful scripts:

```bash
npm test                # run the unit tests
npm run db:reset        # drop, re-migrate and re-seed
npm run db:studio       # browse the data
npm run build           # production build
```

Two environment variables are required, both documented in `.env.example`:
`DATABASE_URL` (pooled, used by the app) and `DIRECT_URL` (unpooled, used only
by `prisma migrate`). Serverless hosts need the pooled URL for requests — a
lambda per request would otherwise exhaust Postgres connections — and a
transaction pooler cannot carry migrations, hence the second.

---

## Deploying

The build does **not** touch the database. `next build` only needs
`prisma generate` (wired into `postinstall`), and no page is prerendered from
live data — the root layout in particular is deliberately free of data access,
because it wraps the statically prerendered 404 and would otherwise drag that
page into needing a database at build time.

Migrations are therefore a deploy step, not a build step:

```bash
npm run db:migrate:deploy   # against DIRECT_URL
```

`20260923000000_open_marketplace_directory` adds the storefront, commission
and escrow columns and back-fills existing bookings' payouts. `vercel.json`
schedules two jobs: `/api/cron/releases` hourly (automatic payment releases
and closing dispute windows) and `/api/cron/settlements` daily (card holds,
reminders, held payouts). Set `CRON_SECRET` for them to run. Hourly jobs need
a paid Vercel plan; Hobby only allows daily ones.

Set `DATABASE_URL` and `DIRECT_URL` in the host's environment for every
environment you deploy to (on Vercel: Production, Preview and Development).

---

## Brand guide status

**The colours, type and shape tokens in this build are placeholders.**

The GlamNet Brand Guide lives in a Claude Design project that the build session
could not read (design-system authorisation is not available non-interactively).
Rather than guess and scatter values through the components, every brand value
is defined once:

- **`src/app/globals.css`** — all colours, radii and shadows, as CSS custom
  properties fed into Tailwind's `@theme`.
- **`src/app/layout.tsx`** — the two font families (`--font-brand-sans`,
  `--font-brand-display`).

No component hard-codes a colour or a font, so adopting the real brand guide
means editing those two files and nothing else. The emergency alert colour is
deliberately outside the brand palette: the spec requires it to be impossible
to miss.

---

## How the booking engine works

The core is a set of pure functions in `src/lib/domain`, with no database or
framework dependencies, so the business rules are testable in isolation.

### Classification — `classification.ts`

```
notice_period_minutes = appointment_start_at - booking_created_at

IF notice_period_minutes <= threshold  ->  EMERGENCY
ELSE                                   ->  NORMAL
```

The threshold defaults to 720 minutes (12 hours) but is read from admin config,
so it can be changed without a release. The boundary is inclusive: exactly 720
minutes is EMERGENCY.

The customer supplies the hub, the services and the appointment time — never the
classification, and never a price. Both are recomputed server-side when the
booking is created, so a tampered client cannot buy a NORMAL rate for a
short-notice job.

### Pricing — `pricing.ts`

```
NORMAL     = base services + add-ons + travel fee + other surcharges + £0.50 trust fee
EMERGENCY  = the same, plus the emergency surcharge
```

The surcharge is a commercial parameter, configurable as a percentage or a fixed
amount (§14 leaves the exact value to the client). All money is integer pence,
so repeated pricing never drifts. The breakdown is returned itemised, which is
what lets the checkout show the surcharge *before* payment authorisation.

### Availability — `availability.ts`

Every booking occupies **service duration + a 15-minute transition period**. A
12:00–14:00 booking reserves 12:00–14:15, and that reserved window — not the
service window — is what conflicts are tested against.

Overlap is half-open (`[start, end)`), so back-to-back work at 14:15 is legal
while anything earlier is not. The same `isProviderAvailable` gate serves the
customer's slot picker and the search offers, which is what makes
the spec's rule hold: **an emergency booking never overrides an existing
commitment.**

### Search — `lib/server/offers.ts`

Search lists verified vendors with a live storefront, each with their first
genuinely free time and the price that time costs at their own storefront
checkout. Choosing one opens that vendor's storefront with the service and
time picked; the storefront checkout re-checks the slot and re-prices it, and
takes a per-vendor lock so the slot cannot be double-booked. Vendors still
finishing their checks are listed separately, and booked the same way.

---

## Screens

| Route | Purpose |
|---|---|
| `/` | Home: search, featured vendors, cities |
| `/search` | Vendors with their first free time and price; choose one to book |
| `/bookings/[id]` | Customer booking record and lifecycle progress |
| `/provider` | Provider directory |
| `/provider/[id]` | Vendor dashboard: today, day/week calendar, bio link, vacation toggle |
| `/provider/onboarding` | The storefront wizard |
| `/sheffield/salons` | Marketplace directory: hub tiles + postcode sort |
| `/pro/[slug]` | Vendor storefront: lookbook, menu, calendar, checkout, reviews |
| `/admin` | Emergency reporting, pricing config, filtered booking ledger |

The date picker tags each slot NORMAL or EMERGENCY as it is rendered, so the
customer sees the emergency window before choosing, not after.

The provider calendar draws each booking twice: a solid block for the billable
service and a lighter tail for the transition period, so a provider can see
exactly why a following slot is not offered to them.

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/hubs`, `/api/services`, `/api/providers`, `/api/customers` | Catalogue |
| `GET` | `/api/pro/:slug/days`, `/api/pro/:slug/slots` | A vendor's bookable days and slots, each tagged NORMAL/EMERGENCY |
| `POST` | `/api/pro/:slug/quote` | Itemised price preview before payment |
| `POST` | `/api/pro/:slug/checkout` | Book this vendor and start the card hold |
| `GET` | `/api/bookings` | The caller's bookings |
| `GET` | `/api/bookings/:id` | Booking record (address withheld until unlocked) |
| `POST` | `/api/bookings/:id/status` | Advance the lifecycle |
| `POST` | `/api/bookings/:id/review` | Customer rating |
| `GET` | `/api/providers/:id/calendar` | Day or week view |
| `GET`/`POST` | `/api/admin/emergency-config` | Commercial parameters |
| `GET` | `/api/admin/bookings`, `/api/admin/reports` | Ledger and reporting |

Errors come back as `{ "error": { "code", "message" } }` with a meaningful
status code.

## Lifecycle

```
ACCEPTED → CONFIRMED → ADDRESS_UNLOCKED → PROVIDER_EN_ROUTE → ARRIVED
→ IN_PROGRESS → COMPLETED → PAYMENT_RELEASED → REVIEWED
```

A booking is created at `ACCEPTED` (its vendor chosen, its card not yet in
place) and moves to `CONFIRMED` once the card is secured. `ACCEPTED` is set
only by checkout, never through the status endpoint, and no job moves forward
without a secured payment.

`REQUESTED` and `BROADCAST` belong to the retired request-to-many flow and are
kept only so old rows still read correctly. No new booking enters them. A
leftover request can't start a card payment or be accepted, so it ends
(`EXPIRED`) with any hold released and the customer asked to choose a vendor:
as soon as its card is secured, its booking page or API record is opened, or
the hourly job (`/api/cron/releases`) runs, whichever comes first
(`endLeftoverRequests`).

Transitions are strictly linear — no skipping, no going backwards — with two
escapes: a booking may be `CANCELLED` any time before the provider arrives, and
`DISPUTED` after the work is done (for 24 hours after payment release). A
booking at the vendor's own premises skips `ADDRESS_UNLOCKED` and
`PROVIDER_EN_ROUTE`. `COMPLETED` needs three completion photos and
`PAYMENT_RELEASED` needs the customer's PIN, so neither can be set through the
generic status endpoint. Payment is released by the PIN, not by the review;
the review follows it. The NORMAL/EMERGENCY classification is set at
creation and never changes, so every booking stays reportable by type through to
payout.

The customer's address is withheld from the provider until `ADDRESS_UNLOCKED`.

---

## Open Marketplace Directory

How each feature in *GLAMNET Open Marketplace Directory v1.0* is covered.

### 1. Platform identity

| Spec | Where |
|---|---|
| Obsidian Black `#121212` canvas | `--glam-canvas` / `--glam-obsidian` in `globals.css`; dark is now the default theme (light remains available) |
| Champagne Gold `#D9B061` for CTAs, headlines, accents | `--glam-gold`, the metal CTA gradient, `--glam-champagne-500/700` |
| PWA manifest, `display: "standalone"` | `src/app/manifest.ts` (colours updated to obsidian) |

### 2A. Client directory — `/sheffield/salons`

| Spec | Where |
|---|---|
| 5-category hub grid, querying on click | `src/app/[city]/salons/page.tsx`; hubs defined in `src/lib/domain/specialty-hubs.ts` and stored as `Service.category` |
| Postcode sector filter, typed or geolocated, proximity sort | `sector-filter.tsx` + `src/lib/domain/postcode.ts` (Sheffield S-district centroids; coordinates never leave the browser) |
| Home salons / private rooms / chairs | `Provider.workspaceType`, `workspaceSector` |
| In-basket cross-sell (MUA/Bridal → dry-treatment nail overlay) | `crossSellFor()`; shown in the storefront basket, falling back to nearby nail vendors |

### 2B. Storefront — `/pro/:slug`

| Spec | Where |
|---|---|
| 3-image lookbook carousel | `ProviderLookbookImage`, `src/app/pro/[slug]/page.tsx` |
| Service menu with the vendor's own prices/durations, multi-select cart | `ProviderService.priceMinor/durationMinutes`, `storefront-booking.tsx` |
| Calendar matrix against real availability, no double bookings | `POST /api/pro/:slug/slots`; checkout re-checks under a per-vendor Postgres advisory lock |
| Read-only review log | read from the bookings themselves; `REVIEWED` is terminal |

### 2C. Pro Portal

| Spec | Where |
|---|---|
| Multi-step sign-up wizard | `/provider/onboarding` — profile, link & bio & socials, workspace, menu, lookbook, documents, payouts, submit |
| Certification upload gate (`accept="image/*,application/pdf"`) | `DocumentUpload`, stored as private ImageKit files; admins open them through 10-minute signed links; approval is refused with none on file |
| Unique landing link generator | `BioLink` on the dashboard and in the wizard |
| Weekly availability planner + vacation blocks | existing availability editor, plus a one-tap vacation toggle on the dashboard |

### 2D. Money

| Spec | Where |
|---|---|
| Rule A — direct link, 0% commission, minus the 2% payment processing allocation | `src/lib/domain/settlement.ts` |
| Rule B — first marketplace booking with a vendor; the new-client discovery fee (0% at launch, at most 20%), later bookings default to A | same; applied at storefront checkout |
| Card pre-authorisation hold | `src/lib/server/payments.ts` — manual-capture PaymentIntent, Stripe Elements in `CardHold` |
| 4-digit PIN releases escrow | `src/lib/server/escrow.ts`; `POST /api/bookings/:id/release` |
| PIN is final; service disputes within 2h of the end, with photos | `canDisputeService()`; button not rendered after the window, API refuses |
| Fee dispute lockout (24h) → `closed_uncontestable` | `canDispute()`; button not rendered after the window, API refuses, hourly cron writes the status |
| PIN never entered → payout releases itself 24h after the scheduled end, unless disputed | `autoReleaseUnclaimedPayouts()` in `escrow.ts`, run by the hourly cron (`/api/cron/releases`) |

The origin of a storefront booking is decided on the server. GLAMNET's
listings (directory, search, home page) link to storefronts with
`via=directory`; the proxy records that vendor in an HttpOnly `glam_found`
cookie for 30 days, and the quote and checkout routes read the cookie, never a
`source` in the request body (`booking-attribution.ts`). A browser with no
record of finding the vendor through GLAMNET books as a direct link. Only a
click inside GLAMNET counts: a `via=directory` link followed from another
website (`Sec-Fetch-Site: cross-site`, or a foreign Referer on browsers
without that header) records nothing and is redirected to the same address
without the marker, so a vendor who shares a directory URL on their own
socials is not charged marketplace commission for their own followers. A
GLAMNET email arrives from another website too (a mail app), so an email
that sends a customer to a storefront must build the link with
`signedStorefrontUrl()` (an admin campaign whose button points at
`/pro/<slug>` does this when it is emailed, via `campaignEmailLink()`; its
on-site banner adds the plain marker instead, via `campaignBannerLink()`): it
adds a token signed with
`DISCOVERY_LINK_SECRET`, valid for 60 days and for that vendor only, which
the proxy accepts from anywhere and then removes from the address. Without
the secret the helper returns the plain storefront address, which books as a
direct link. The
source sets the commission rule only: the customer's booking fee is one rate
for every booking, so the customer pays the same either way and has no reason
to hide where they found the vendor. (`PlatformFeeConfig.directTrustFeeMinor`
is retired and written equal to `trustFeeMinor`.)

### 3. Flows

All three flows run end to end on the simulated gateway. Onboarding sets
`is_verified` (`Provider.isVerified`) when an admin approves a vendor with
documents on file, which is what puts the storefront and its calendar live.

### Decisions worth knowing

- **One booking path.** Storefront booking replaced the emergency broadcast:
  every booking, short-notice ones included, is made with a vendor the
  customer chose. Emergency surcharges apply inside the 12-hour window as
  before.
- **Separate charges and transfers**, not destination charges: the vendor's
  payout is only settled at release (PIN, auto-release or a dispute ruling),
  and older bookings were authorised before any vendor was chosen. On PIN release the hold is captured and the vendor's payout is
  transferred with `source_transaction`.
- **Processing fee on every booking.** The GLAMNET policy (§4.2) takes the
  flat 2% payment processing allocation from the vendor under both rules, on
  the charge less the customer booking fee: a £100 service pays the vendor
  £98. (The original spec had the platform absorb it under Rule B.)
- **Payment now releases on the PIN, not the review**, so the lifecycle order
  changed to `COMPLETED → PAYMENT_RELEASED → REVIEWED`.

## GLAMNET policy (Terms & Conditions)

The terms at `/terms` follow the GLAMNET policy document section by section,
and the rules it sets are enforced in code:

| Policy | Where |
|---|---|
| §4.2 launch rates: 0% commission, 2% processing, £0.50 booking fee | `DEFAULT_FEE_RATES`; migration `20261129000000_policy_launch_rates` publishes them over any admin-set rates |
| §4.2 future discovery fee up to 20% | admin form refuses more (`MAX_DISCOVERY_COMMISSION_BPS`) |
| §4.2 30 days' written notice of a fee rise | a rise in commission or processing (`costsVendorsMore()`) is published with `effectiveFrom` ≥ 30 days out, every vendor is emailed, and the vendor dashboard shows it; an admin can cancel it before it starts |
| §4.3 auto-release 24h after scheduled end | `autoReleaseUnclaimedPayouts()` — hourly cron, plus on opening the booking page or the vendor's dashboard |
| §5.2 late cancellation / no-show forfeit up to 50% | defaults 50%, admin cap `MAX_FORFEIT_BPS`; a no-show is 50% of services + travel |
| §5.3 vendor cancels → 100% refund incl. booking fee | unchanged: the hold is released in full |
| §2.3 safety opt-out on arrival at a client's home | `providerMayCancel()` allows a mobile vendor to cancel from `ARRIVED` |
| §2.1–2.4 vendor obligations | the vendor declaration is a setup item needed to be listed and approved; stored as `Provider.declarationAcceptedAt` + `declarationVersion` (bump `VENDOR_DECLARATION_VERSION` in `lib/legal.ts` to ask everyone again) |
| §1.3 no employment, partnership or agency | terms keep one narrow exception: GLAMNET is the vendor's limited payment collection agent, so a customer who has paid through GLAMNET has paid the vendor |
| §5.1 "or the Vendor's specified notice window" | not used: one platform-wide 24-hour window, so customers see the same rule everywhere |
| §3 address reveal | unchanged: sector only in public, street address once payment is secured |

## Payments: holds, saved cards, webhooks and disputes

Every checkout is a vendor's storefront checkout, and takes the card through
one path, `src/lib/server/payment-flow.ts`:

- **Within 5 days of the appointment:** a manual-capture PaymentIntent (a
  hold). The booking confirms with its vendor once the hold is in place.
- **More than 5 days away:** Stripe drops uncaptured holds after about seven
  days, so the card is saved instead (a SetupIntent on a Stripe Customer). The
  daily job (`/api/cron/settlements`) holds it off-session five days before.
  If the bank declines, the customer is emailed to update their card from the
  booking page; still no card a day before, and the booking is cancelled and
  the vendor told.
- **Housekeeping:** requests left over from the retired request-to-many flow
  are ended and their holds released by the hourly job (and this daily one).
- **Webhooks:** `POST /api/webhooks/stripe`, verified against
  `STRIPE_WEBHOOK_SECRET`. Stripe needs two destinations (events from your
  account, and `account.updated` from connected accounts), each with its own
  signing secret: put both in the variable, comma-separated. Handles `payment_intent.amount_capturable_updated`,
  `payment_intent.succeeded` (vendor promotions and tips after a review,
  both paid in the page),
  `setup_intent.succeeded`, `payment_intent.canceled`, `account.updated`,
  `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`,
  `checkout.session.completed` and `checkout.session.expired` (tips and
  promotions started on the hosted Checkout page they used before moving
  into the page).
  Each event is handled once.
- **Disputes:** an admin rules from the booking page (Admin → Bookings →
  Disputed). Before release, only what's owed is captured and the vendor is
  paid their reduced share; after release, the customer is refunded and the
  vendor's transfer partly reversed. GLAMNET absorbs whatever it refunds but
  doesn't recover.

Environment for real payments: `STRIPE_SECRET_KEY`,
`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, and
`CRON_SECRET` for the scheduled jobs. `DISCOVERY_LINK_SECRET` (32+ characters) signs
storefront links in GLAMNET's emails so they count as marketplace
discoveries.

## Vendor promotions (paid placements)

A second revenue line beside commission: vendors pay a fixed price to be
seen first for 7, 14 or 30 days, like a classified-ads bump. One-off
payments on Stripe Checkout; nothing renews. Three placements, each with a
fixed number of slots so a spot stays worth buying:

| Placement | Where it shows | Slots |
| --- | --- | --- |
| Top of search | Up to 3 rows pinned above search results, only when the vendor genuinely matches the search | per city |
| Featured in your city | First in the city directory (`/[city]/salons`, or a postcode search) with a highlighted map pin | per city |
| Home page spotlight | A "Sponsored pros" row on the home page, separate from "Featured pros", which stays unpaid | UK-wide |

Every paid spot is labelled **Sponsored**. Buyers of the same placement take
turns at the top (shuffled per page view).

- **Admin → Vendor promotions:** set prices, slot counts and wording, switch
  each placement on or off (all three ship **off**), see revenue, and take a
  promotion down with or without a full refund.
- **Vendor → Promote** (from the dashboard or Profile): shows what's on sale
  in their city, slots left, and the start date. If every slot is taken the
  purchase queues for the first date one frees up for the whole run; buying
  again while one is running extends it.
- **How a slot is held:** starting checkout reserves the slot for 40 minutes
  (the Stripe page closes after 31), so two vendors can't pay for the last
  slot. Payment is confirmed by the return page or the webhook, whichever
  comes first; an abandoned checkout gives the slot back.
- Code: `src/lib/domain/promotions.ts` (slots and pricing),
  `src/lib/server/promotions.ts` (purchase flow and live placements).

## Not built

Scoped out deliberately, and worth naming so the gaps are not mistaken for
oversights:

- **Real push notifications.** Notification records are written to the database
  (including "your checkout PIN is ready"), and the customer's booking page
  refreshes itself while a PIN is live, but there is no Web Push service
  worker, so nothing is pushed to a locked phone.
- **Offline support.** No service worker; the app is installable but needs a
  connection.
- **External calendar sync.** Explicitly out of scope per §14.

The seeded emergency surcharge (25%) is a placeholder pending the client's
commercial decision. Change it in the admin dashboard — it is configuration, not
code.
