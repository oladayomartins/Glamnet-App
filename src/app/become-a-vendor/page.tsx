import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  CalendarCheck,
  CaretDown,
  Check,
  Images,
  Link as LinkIcon,
  LockKey,
  MapPin,
  SealCheck,
  Sparkle,
  Star,
  Storefront,
} from "@phosphor-icons/react/dist/ssr";
import { getPricingContext } from "@/lib/server/emergency-config";
import { BrandImage } from "@/components/brand-image";
import { formatMoney } from "@/lib/format";
import { cardFeeLabel, COMMISSION_CHANGE_NOTICE_DAYS, feeChangeWords, percent } from "@/lib/domain/fee-rates";
import { formatDay, getScheduledFeeChange } from "@/lib/server/fee-config";
import { currentFeeRates } from "@/lib/server/fee-config";
import { AUTO_RELEASE_HOURS, REQUIRED_COMPLETION_PHOTOS, SERVICE_DISPUTE_HOURS } from "@/lib/domain/completion";
import { PAYOUT_WAIT_DAYS } from "@/lib/domain/vendor-payouts";
import {
  decideCommission,
  trustFeeFor,
  settle,
} from "@/lib/domain/settlement";
import { listCategories } from "@/lib/server/categories";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const rates = await currentFeeRates();
  return {
    title: "Become a vendor — list your beauty business free",
    description: `Claim a free storefront on the UK's marketplace for the Black and Asian beauty, wellness and celebrations community. ${percent(rates.repeatCommissionBps)} commission on clients from your own link, a calendar that cannot double-book, and payment released by your client's PIN.`,
    alternates: { canonical: "/become-a-vendor" },
  };
}

const SIGN_UP = "/sign-up?role=vendor";

/** The contained column every block sits in. */
function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`mx-auto w-full max-w-[var(--glam-page-max)] px-4 ${className}`}>{children}</div>
  );
}

/**
 * The vendor landing page.
 *
 * Laid out as a sequence of alternating bands — hero, two feature splits, a
 * feature grid, the money, the steps, FAQs and a closing CTA — so a vendor
 * can scan it top to bottom in under a minute.
 *
 * Every figure is computed from the constants the engine runs on (the
 * commission rules, the card fee, the trust fee, the dispute window, the
 * photo count), so the page cannot quietly drift from what the app does.
 * Nothing on it is an invented statistic or testimonial: where a real one
 * would go, the page states the platform's own terms instead.
 */
export default async function BecomeVendorPage() {
  const [{ thresholdMinutes, feeRates: rates }, categories, scheduled] = await Promise.all([
    getPricingContext(),
    listCategories(),
    getScheduledFeeChange(),
  ]);
  const upcoming = scheduled ? feeChangeWords(rates, scheduled.rates) : [];
  const thresholdHours = Math.round(thresholdMinutes / 60);

  // Worked example on a £100 service, through the real settlement engine.
  // Each example carries the trust fee its route charges the client.
  const example = (source: "DIRECT_LINK" | "MARKETPLACE") => ({
    totalMinor: 10_000 + trustFeeFor(rates),
    commissionableMinor: 10_000,
    trustFeeMinor: trustFeeFor(rates),
    tipMinor: 0,
    commission: decideCommission({ source, hasPriorBooking: false }, rates),
  });
  const ruleA = settle(example("DIRECT_LINK"));
  const ruleB = settle(example("MARKETPLACE"));
  // Rates are an admin setting: the page states whatever is in force.
  const commissionPct = percent(rates.discoveryCommissionBps);
  const repeatPct = percent(rates.repeatCommissionBps);
  const cardFeePct = cardFeeLabel(rates);
  const trustFee = rates.trustFeeMinor;

  return (
    <div data-page-width="full" className="-mt-6">
      {/* ---- Hero ------------------------------------------------------ */}
      <section className="relative overflow-hidden bg-canvas">
        <Container className="relative py-20 text-center sm:py-28">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-accent-700">
            For Black and Asian hair, beauty &amp; wellness vendors
          </p>
          <h1 className="mx-auto mt-4 max-w-4xl font-display text-[2.75rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[4.5rem]">
            Get booked by clients who value what you do.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-ink-muted sm:text-lg">
            GLAMNET is the UK&rsquo;s marketplace for the Black and Asian beauty, wellness and
            celebrations community. Give
            your home salon, private room or chair a storefront of its own — your looks, your
            menu, your prices and a calendar clients can book straight into.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <CtaLink href={SIGN_UP}>Claim my free storefront page</CtaLink>
            <Link
              href="/sign-in/vendor"
              className="inline-flex min-h-12 items-center rounded-full px-6 text-[15px] font-semibold text-ink ring-1 ring-line transition duration-[180ms] ease-glam hover:bg-surface"
            >
              I already have one
            </Link>
          </div>
          <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-ink-muted">
            <TrustItem>Free to list</TrustItem>
            <TrustItem>{repeatPct} commission on your own link</TrustItem>
            <TrustItem>Paid by PIN, never chased</TrustItem>
          </ul>
        </Container>
      </section>

      {/* ---- Reach clients who get it ---------------------------------- */}
      <Band>
        <Split
          text={
            <>
              <Eyebrow>A marketplace that gets it</Eyebrow>
              <Heading>Reach clients who already understand your work</Heading>
              <p className="mt-4 text-[15px] text-ink-muted">
                Clients browse by the craft they want, not a generic &ldquo;beauty&rdquo; list — so
                the person booking your knotless braids or your bridal gele already knows what
                good looks like, and is looking for you.
              </p>
              <ul className="mt-5 space-y-2.5">
                {categories.map((hub) => (
                  <CheckItem key={hub.slug}>
                    <span className="font-semibold text-ink">{hub.name}</span> — {hub.blurb.toLowerCase()}
                  </CheckItem>
                ))}
              </ul>
            </>
          }
          visual={
            <div className="relative">
              <div className="overflow-hidden rounded-glam-lg shadow-raised">
                <BrandImage
                  path="/Glamorous Makeup Application Portrait  .png"
                  alt="A makeup artist finishing a client's glam look"
                  width={720}
                  height={600}
                  sizes="(max-width: 1024px) 100vw, 520px"
                  className="aspect-[6/5] w-full object-cover"
                />
              </div>
              <MockCard className="absolute -bottom-6 left-4 w-64 sm:left-[-1.5rem]">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent-700">
                  New booking · example
                </p>
                <p className="mt-1.5 text-sm font-semibold text-ink">Asian Bridal Makeup + Gele Tie</p>
                <p className="mt-0.5 text-xs text-ink-muted">Sat 10:00 · at your studio, S10</p>
                <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <LockKey size={13} weight="fill" aria-hidden /> Card hold in place
                </p>
              </MockCard>
            </div>
          }
        />
      </Band>

      {/* ---- Run your business professionally --------------------------- */}
      <Band tone="sunken">
        <Split
          reverse
          text={
            <>
              <Eyebrow>Built-in tools</Eyebrow>
              <Heading>Run your business professionally</Heading>
              <p className="mt-4 text-[15px] text-ink-muted">
                Set your own menu, times and prices. Clients see one transparent price card before
                they book, and the full amount is held on their card — nothing to invoice, nothing
                to chase. When you finish, you take {REQUIRED_COMPLETION_PHOTOS} photos of the look,
                your client reads you a 4-digit PIN, and the money is released.
              </p>
              <Link
                href={SIGN_UP}
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-700 hover:underline"
              >
                Set up my menu <ArrowRight size={14} weight="bold" aria-hidden />
              </Link>
            </>
          }
          visual={
            <MockCard className="mx-auto w-full max-w-sm">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                What your client sees · example
              </p>
              <dl className="mt-3 space-y-1.5 text-sm">
                <MockRow label="Asian Bridal Makeup" value="£180.00" />
                <MockRow label="Gele Tie" value="£30.00" />
                {trustFee > 0 ? <MockRow label="Trust fee" value={formatMoney(trustFee)} /> : null}
                <MockRow label="Tip" value="£10.00" />
              </dl>
              <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
                <span className="text-sm font-bold text-ink">Held on card</span>
                <span data-numeric className="text-2xl font-bold text-accent-700">
                  {formatMoney(18_000 + 3_000 + trustFee + 1_000)}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <span className="flex min-h-10 items-center justify-center rounded-full text-xs font-semibold text-ink ring-1 ring-line">
                  {REQUIRED_COMPLETION_PHOTOS} finish photos
                </span>
                <span className="flex min-h-10 items-center justify-center gap-1 rounded-full bg-metal text-xs font-bold text-metal-ink">
                  <LockKey size={12} weight="fill" aria-hidden /> Release with PIN
                </span>
              </div>
            </MockCard>
          }
        />
      </Band>

      {/* ---- Feature grid ----------------------------------------------- */}
      <Band>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Feature icon={<Storefront size={22} weight="bold" />} title="A storefront that sells for you">
            Your three best transformations, your bio and socials, and a menu with your own prices
            and times — at glamnetapp.com/pro/your-name.
          </Feature>
          <Feature icon={<LinkIcon size={22} weight="bold" />} title={`${repeatPct} commission on your link`}>
            Put your link in your Instagram or TikTok bio. Clients who book through it — and every
            client who comes back — cost you {rates.repeatCommissionBps === 0 ? "no commission" : `only ${repeatPct} commission`}, plus the {cardFeePct} card fee.
          </Feature>
          <Feature icon={<CalendarCheck size={22} weight="bold" />} title="A calendar that can't double-book">
            Set your weekly hours and block holidays. Clients only see times you are genuinely free,
            with 15 minutes kept between every appointment.
          </Feature>
          <Feature icon={<LockKey size={22} weight="bold" />} title="Paid by PIN, never chased">
            The client&rsquo;s card is held at booking. Their 4-digit PIN at the end releases the
            money to you, and Stripe pays it to your bank {PAYOUT_WAIT_DAYS} days later.
          </Feature>
          <Feature icon={<Star size={22} weight="bold" />} title="Reviews that build trust">
            Only clients who actually had an appointment can review you, and reviews can&rsquo;t be
            edited afterwards — so your rating means something.
          </Feature>
          <Feature icon={<SealCheck size={22} weight="bold" />} title="A trusted profile, no certificates needed">
            Go live straight away. Show 4 photos of your own work, link your Instagram or TikTok
            and your bank, and you&rsquo;re Portfolio checked. Add your insurance, licence or
            certificate for the Verified badge if you have them — it&rsquo;s optional.
          </Feature>
        </div>
      </Band>

      {/* ---- Get discovered --------------------------------------------- */}
      <Band tone="sunken">
        <Split
          text={
            <>
              <Eyebrow>The directory</Eyebrow>
              <Heading>Get discovered by clients ready to book</Heading>
              <p className="mt-4 text-[15px] text-ink-muted">
                Verified storefronts appear in the UK directory under the hubs you work in,
                sorted by distance from the client&rsquo;s postcode. Short-notice bookings inside{" "}
                {thresholdHours} {thresholdHours === 1 ? "hour" : "hours"} carry an emergency rate, shown to the client before they pay.
              </p>
              <ul className="mt-5 space-y-2.5">
                <CheckItem>Listed by specialty hub and postcode sector</CheckItem>
                <CheckItem>Nearest vendors shown first — your local clients find you</CheckItem>
                <CheckItem>Bridal clients are offered nail overlays from vendors nearby</CheckItem>
              </ul>
            </>
          }
          visual={
            <MockCard className="mx-auto w-full max-w-sm p-0">
              <div className="relative aspect-[16/9] rounded-t-glam bg-metal">
                <span className="absolute left-3 top-3 rounded-full bg-obsidian/85 px-2.5 py-1 text-xs font-semibold text-on-obsidian">
                  1.2 km
                </span>
                <Images size={28} className="absolute bottom-3 right-3 text-metal-ink/50" aria-hidden />
              </div>
              <div className="p-4">
                <p className="flex items-center gap-1.5 font-display text-base font-bold text-ink">
                  Your name here
                  <SealCheck size={15} weight="fill" className="text-accent-500" aria-label="Verified" />
                </p>
                <p className="mt-1 flex items-center gap-3 text-xs text-ink-muted">
                  <span className="flex items-center gap-1">
                    <Star size={12} weight="fill" className="text-accent-500" aria-hidden /> New
                  </span>
                  <span className="flex items-center gap-1">
                    <MapPin size={12} aria-hidden /> Home salon · S10
                  </span>
                </p>
                <p className="mt-2 flex justify-between text-xs">
                  <span className="text-ink-muted">Afro &amp; Textured</span>
                  <span className="font-bold text-accent-700">from £95.00</span>
                </p>
              </div>
            </MockCard>
          }
        />
      </Band>

      {/* ---- The money ---------------------------------------------------- */}
      <Band>
        <div className="text-center">
          <Eyebrow>How the money works</Eyebrow>
          <Heading>Two simple rules, on a £100 service</Heading>
        </div>
        <div className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-2">
          <MoneyCard
            badge="Your own link"
            title="Clients from your link, and every repeat client"
            payout={ruleA.providerPayoutMinor}
            lines={[
              [`Marketplace commission (${repeatPct})`, rates.repeatCommissionBps === 0 ? "0%" : formatMoney(ruleA.platformCommissionMinor)],
              [`Payment processing (${cardFeePct})`, formatMoney(ruleA.processingFeeMinor)],
            ]}
            highlight
          />
          <MoneyCard
            badge="First marketplace booking"
            title="A new client who found you on GLAMNET"
            payout={ruleB.providerPayoutMinor}
            lines={[
              [
                `New-client discovery fee (${commissionPct})`,
                rates.discoveryCommissionBps === 0 ? "0% at launch" : formatMoney(ruleB.platformCommissionMinor),
              ],
              [`Payment processing (${cardFeePct})`, formatMoney(ruleB.processingFeeMinor)],
            ]}
          />
        </div>
        <p className="mx-auto mt-5 max-w-2xl text-center text-sm text-ink-muted">
          Tips always go to you in full, and so does any travel fee when you visit a client at
          home.{" "}
          {trustFee > 0
            ? `The client pays a ${formatMoney(trustFee)} trust fee on every booking, through the marketplace or your own link — it never comes out of your pay.`
            : "Clients pay no booking fee."}{" "}
          After that first booking, the same client is yours at {repeatPct} for good.
          {rates.discoveryCommissionBps === 0
            ? ` During our introductory launch there is no commission on any booking. If a new-client discovery fee (up to 20%) is ever introduced, you'll have at least ${COMMISSION_CHANGE_NOTICE_DAYS} days' written notice.`
            : ""}
        </p>
        {scheduled?.effectiveFrom && upcoming.length > 0 ? (
          <p className="mx-auto mt-3 max-w-2xl text-center text-sm font-semibold text-ink">
            For bookings made from {formatDay(scheduled.effectiveFrom)}, {upcoming.join("; ")}.
          </p>
        ) : null}
      </Band>

      {/* ---- Steps ---------------------------------------------------------- */}
      <Band tone="sunken">
        <div className="text-center">
          <Eyebrow>Simple from day one</Eyebrow>
          <Heading>From sign-up to your first booking</Heading>
        </div>
        <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <StepItem n="01" title="Create your storefront">
            Your link, bio, socials, workspace and menu — in a few minutes.
          </StepItem>
          <StepItem n="02" title="Upload your documents">
            Insurance or practitioner licence, as a photo or PDF. Stored privately.
          </StepItem>
          <StepItem n="03" title="Link your bank">
            Connect payouts securely with Stripe, then we verify you and you go live.
          </StepItem>
          <StepItem n="04" title="Share your link and get booked">
            Paste it in your bio. Clients book, you do what you do best, the PIN pays you.
          </StepItem>
        </ol>
        <div className="mt-10 text-center">
          <Link
            href="/how-it-works"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-700 hover:underline"
          >
            See how bookings work <ArrowRight size={14} weight="bold" aria-hidden />
          </Link>
        </div>
      </Band>

      {/* ---- Promise --------------------------------------------------------- */}
      <Band>
        <figure className="mx-auto max-w-3xl text-center">
          <Sparkle size={28} weight="fill" className="mx-auto text-ink" aria-hidden />
          <blockquote className="mt-5 font-display text-[1.75rem] font-extrabold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[2.5rem]">
            &ldquo;You set the price. The client&rsquo;s card is held before you pick up a brush,
            and it&rsquo;s released the moment they tell you they&rsquo;re happy.&rdquo;
          </blockquote>
          <figcaption className="mt-5 text-sm text-ink-muted">The GLAMNET promise to every vendor</figcaption>
        </figure>
      </Band>

      {/* ---- FAQ ---------------------------------------------------------------- */}
      <Band tone="sunken">
        <div className="text-center">
          <Eyebrow>Questions?</Eyebrow>
          <Heading>Everything else you might be wondering</Heading>
        </div>
        <div className="mx-auto mt-8 max-w-2xl divide-y divide-line border-y border-line">
          <Faq q="Is it really free to list?">
            Yes. There is no sign-up fee or subscription. You only ever pay the {cardFeePct} payment
            processing allocation on bookings{rates.repeatCommissionBps > 0 ? ` and ${repeatPct} commission on your own clients` : ""}
            {rates.discoveryCommissionBps > 0
              ? `, plus a ${commissionPct} discovery fee on the first booking from a new client who found you through GLAMNET.`
              : ". During our introductory launch there is 0% commission on every booking, including new clients who find you through GLAMNET."}
          </Faq>
          <Faq q="Who are the clients on GLAMNET?">
            The Black and Asian community near you, anywhere in the UK, looking for a specific
            craft — protective styling, fades, Asian bridal and gele, BIAB, sports massage, or a
            photographer for the day — who want to see your work and your prices before they
            book.
          </Faq>
          <Faq q="What kinds of services can I list?">
            Anything across our hubs:{" "}
            {categories.map((hub) => hub.name).join(", ")}. You set your own price and duration
            for each one.
          </Faq>
          <Faq q="How do I receive bookings and get paid?">
            Clients book an open slot on your calendar and their card is held. At the end you
            upload {REQUIRED_COMPLETION_PHOTOS} photos, they read you a 4-digit PIN, and the money
            is released to you, then paid to your bank through Stripe {PAYOUT_WAIT_DAYS} days later. The PIN is final. Even if a client forgets or refuses
            to give it, they can&rsquo;t get their money back without reporting a problem with photo
            proof within {SERVICE_DISPUTE_HOURS} hours — otherwise the payment releases to you
            automatically after {AUTO_RELEASE_HOURS} hours.
          </Faq>
          <Faq q="How long does it take to set up?">
            The storefront takes a few minutes, and you can go live as soon as your menu, link,
            area and hours are in — no certificates or diplomas needed. Add 4 photos of your own
            work, your Instagram or TikTok and your bank (Stripe checks your ID) and you&rsquo;re shown
            as &ldquo;Portfolio checked&rdquo;. Have insurance or a certificate? Upload it for the
            optional Verified badge. Offering massage, chemical relaxers and bleaching, lash extensions and cluster
            lashes, or acrylic or BIAB nails? You can list them straight away — we recommend UK public
            liability and treatment insurance, and uploading it earns the Verified badge.
          </Faq>
          <Faq q="Do I need my own website?">
            No. Your storefront is your website — a link you can share anywhere, with your lookbook,
            menu, calendar and reviews on it.
          </Faq>
          <Faq q="Can I take time off?">
            Any time. Block specific dates, or switch on vacation mode to pause your storefront in
            one tap. Bookings you already have are kept.
          </Faq>
        </div>
      </Band>

      {/* ---- Closing CTA ------------------------------------------------------ */}
      <section className="on-dark bg-black">
        <Container className="py-16 text-center sm:py-20">
          <h2 className="font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[3.25rem]">
            Your craft deserves a bigger stage.
          </h2>
          <p className="mx-auto mt-3 max-w-md text-[15px] text-ink/80">
            Join the independent vendors building their client list on GLAMNET. Free to list, set up in
            minutes.
          </p>
          <Link
            href={SIGN_UP}
            className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-full bg-cta px-8 text-[15px] font-bold text-on-cta transition duration-[180ms] ease-glam active:scale-[0.98]"
          >
            Claim my free storefront page
            <ArrowRight size={16} weight="bold" aria-hidden />
          </Link>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-ink/75">
            <Check size={13} weight="bold" aria-hidden /> Free to list · No card needed to sign up
          </p>
        </Container>
      </section>
    </div>
  );
}

/* ---- Building blocks ------------------------------------------------------ */

function Band({ children, tone = "canvas" }: { children: ReactNode; tone?: "canvas" | "sunken" }) {
  return (
    <section className={tone === "sunken" ? "bg-sunken" : "bg-canvas"}>
      <Container className="py-16 sm:py-24">{children}</Container>
    </section>
  );
}

function Split({ text, visual, reverse }: { text: ReactNode; visual: ReactNode; reverse?: boolean }) {
  return (
    <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
      <div className={reverse ? "lg:order-2" : ""}>{text}</div>
      <div className={reverse ? "lg:order-1" : ""}>{visual}</div>
    </div>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-accent-700">
      {children}
    </p>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mt-3 font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[3rem]">
      {children}
    </h2>
  );
}

function CtaLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-12 items-center gap-2 rounded-full bg-cta px-7 text-[15px] font-bold text-on-cta transition duration-[180ms] ease-glam active:scale-[0.98]"
    >
      {children}
      <ArrowRight size={16} weight="bold" aria-hidden />
    </Link>
  );
}

function TrustItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <Check size={14} weight="bold" className="text-ink" aria-hidden />
      {children}
    </li>
  );
}

function CheckItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-[15px] text-ink-muted">
      <span
        aria-hidden
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-line"
      >
        <Check size={11} weight="bold" className="text-ink" />
      </span>
      <span>{children}</span>
    </li>
  );
}

function MockCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-glam border border-line bg-surface p-4 shadow-raised ${className}`}>
      {children}
    </div>
  );
}

function MockRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd data-numeric className="text-ink">
        {value}
      </dd>
    </div>
  );
}

function Feature({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="h-full rounded-glam-lg bg-sunken p-6">
      <span
        aria-hidden
        className="flex h-12 w-12 items-center justify-center rounded-full bg-cta text-on-cta"
      >
        {icon}
      </span>
      <h3 className="mt-5 font-display text-lg font-extrabold leading-tight tracking-[-0.02em] text-ink">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{children}</p>
    </div>
  );
}

function MoneyCard({
  badge,
  title,
  payout,
  lines,
  highlight,
}: {
  badge: string;
  title: string;
  payout: number;
  lines: [string, string][];
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-glam-lg border bg-surface p-6 ${
        highlight ? "border-ink shadow-raised" : "border-line"
      }`}
    >
      <span
        className={`inline-flex rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
          highlight ? "bg-metal text-metal-ink" : "bg-sunken text-ink-muted ring-1 ring-line"
        }`}
      >
        {badge}
      </span>
      <p className="mt-3 text-[15px] font-semibold text-ink">{title}</p>
      <dl className="mt-4 space-y-1.5 text-sm">
        {lines.map(([label, value]) => (
          <MockRow key={label} label={label} value={value} />
        ))}
      </dl>
      <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3">
        <span className="text-sm font-bold text-ink">You receive</span>
        <span data-numeric className="font-display text-[2rem] font-extrabold tracking-[-0.03em] text-ink">
          {formatMoney(payout)}
        </span>
      </div>
    </div>
  );
}

function StepItem({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <li>
      <span aria-hidden data-numeric className="font-display text-6xl font-extrabold leading-none tracking-[-0.05em] text-ink">
        {n}
      </span>
      <h3 className="mt-3 font-display text-lg font-extrabold tracking-[-0.02em] text-ink">{title}</h3>
      <p className="mt-1 text-sm text-ink-muted">{children}</p>
    </li>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group py-1">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
        {q}
        <CaretDown
          size={16}
          className="shrink-0 text-ink-muted transition duration-[180ms] ease-glam group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <p className="pb-5 pr-8 text-sm leading-relaxed text-ink-muted">{children}</p>
    </details>
  );
}
