import Link from "next/link";
import { Bullets, LegalPage } from "@/components/legal-page";
import { LEGAL, whoWeAre } from "@/lib/legal";
import { formatMoney } from "@/lib/format";
import { currentFeeRates, formatDay, getScheduledFeeChange } from "@/lib/server/fee-config";
import { AUTO_RELEASE_HOURS, FEE_DISPUTE_WINDOW_HOURS, SERVICE_DISPUTE_HOURS } from "@/lib/domain/completion";
import { HOLD_LEAD_DAYS } from "@/lib/domain/payment-rules";
import { FREE_CANCELLATION_HOURS, NO_SHOW_WAIT_MINUTES, noShowFeeWords } from "@/lib/domain/cancellation";
import { cardFeeLabel, COMMISSION_CHANGE_NOTICE_DAYS, feeChangeWords, MAX_DISCOVERY_COMMISSION_BPS, type FeeRates } from "@/lib/domain/fee-rates";
import { decideCommission, settle, trustFeeFor } from "@/lib/domain/settlement";

export const metadata = {
  title: "Terms & Conditions",
  description: "The terms for booking and offering beauty, hair, grooming and wellness services on GLAMNET.",
  alternates: { canonical: "/terms" },
};

const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;

/**
 * Terms & Conditions, following the GLAMNET policy document section by
 * section. The numbers are read from what the booking engine uses — the fee
 * rates an admin has set, and the fixed windows — so the terms can't drift
 * from what the app actually does.
 */
export const dynamic = "force-dynamic";

/** The policy's worked example: a £100.00 service booked through the marketplace. */
const workedExample = (rates: FeeRates) =>
  settle({
    totalMinor: 10_000 + trustFeeFor(rates),
    commissionableMinor: 10_000,
    trustFeeMinor: trustFeeFor(rates),
    tipMinor: 0,
    commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }, rates),
  });

/** The rates in these terms are an admin setting, read live so they never drift. */
export default async function TermsPage() {
  const [rates, scheduled] = await Promise.all([currentFeeRates(), getScheduledFeeChange()]);
  const example = workedExample(rates);
  // A published change that hasn't started: the terms give its date and effect.
  const upcoming = scheduled ? feeChangeWords(rates, scheduled.rates) : [];
  const launch = rates.discoveryCommissionBps === 0 && rates.repeatCommissionBps === 0;
  const link = "font-bold text-ink underline decoration-line underline-offset-4 hover:decoration-ink";
  return (
    <LegalPage
      current="/terms"
      title="Terms & Conditions"
      intro={
        <>
          <p>
            Welcome to GLAMNET (&ldquo;we&rdquo;, &ldquo;us&rdquo; or &ldquo;our&rdquo;). {whoWeAre()} By accessing or
            using our website, progressive web app or booking tools — whether you&rsquo;re booking a service
            (&ldquo;Customer&rdquo;) or offering one (&ldquo;Vendor&rdquo;) — you agree to be bound by these Terms &amp;
            Conditions. They sit alongside our <Link href="/privacy" className={link}>privacy policy</Link> and{" "}
            <Link href="/cancellations" className={link}>cancellation and refund policy</Link>.
          </p>
          <p>Nothing in these terms affects your statutory rights as a consumer.</p>
        </>
      }
      sections={[
        {
          heading: "1. Introduction & platform role",
          body: (
            <>
              <p>
                <strong>Software utility only.</strong> GLAMNET operates strictly as a software-as-a-service (SaaS)
                scheduling directory and payment routing utility. We connect independent beauty, hair, grooming and
                wellness professionals (Vendors) with clients (Customers).
              </p>
              <p>
                <strong>Independent directory.</strong> GLAMNET is an independent directory. Each Vendor operates as
                their own self-employed business and is responsible for their own work.
              </p>
              <p>
                <strong>No employment relationship.</strong> GLAMNET does not employ Vendors, provide salon premises, or
                supervise treatments. Every Vendor operates as an independent, self-employed business. No contract of
                employment or partnership is created between {LEGAL.companyName || LEGAL.tradingName} and any Vendor,
                and GLAMNET is not the Vendor&rsquo;s agent for any purpose other than the limited one below.
              </p>
              <p>
                <strong>Limited payment collection.</strong> When you book, your contract for the service is with the
                Vendor. Each Vendor appoints GLAMNET as its limited payment collection agent, solely to collect payment
                from Customers through Stripe Connect and pass it on as these terms describe. So once a Customer has paid
                through GLAMNET, they have paid the Vendor for that booking, and the Vendor can&rsquo;t ask them for it
                again.
              </p>
            </>
          ),
        },
        {
          heading: "Your account",
          body: (
            <Bullets
              items={[
                "You must be 18 or over to have an account.",
                "Give accurate details and keep them up to date, including your phone number so your Vendor can reach you on the day.",
                "Keep your sign-in secure. You're responsible for bookings made from your account.",
                "We may suspend or close an account that breaks these terms, puts anyone at risk, or is used for fraud.",
              ]}
            />
          ),
        },
        {
          heading: "2. Vendor obligations, licensing & compliance",
          body: (
            <Bullets
              items={[
                <>
                  <strong>Legal &amp; visa compliance.</strong> Vendors are 100% personally responsible for holding the
                  legal right to work and operate as self-employed individuals in the United Kingdom, including strict
                  compliance with all UK Home Office immigration rules and visa conditions, and for their own HMRC tax
                  declarations.
                </>,
                <>
                  <strong>Insurance &amp; hygiene standards.</strong> Vendors are solely responsible for holding valid
                  public liability and treatment insurance, any local council registrations (including any special
                  treatment licence required for massage or aesthetics) and any qualification the law requires for a
                  service they list, and for keeping them current. GLAMNET does not check insurance before a service is
                  listed. Vendors offering licensed treatments (massage and wellness, chemical hair relaxing or bleaching,
                  lash extensions and cluster lashes, and acrylic or BIAB nails) are strongly encouraged to hold UK public
                  liability and treatment insurance and may upload it for the optional Verified badge. Vendors must maintain strict health, sanitation and
                  hygiene standards in every workspace.
                </>,
                <>
                  <strong>Studio &amp; Home Service (mobile).</strong> Vendors may offer any approved beauty, hair,
                  barbering, nail or massage treatment either at their registered commercial or home studio, or through
                  GLAMNET&rsquo;s Home Service (doorstep) option. For a Home Service booking the Vendor brings all the
                  sanitised equipment, portable set-up and products the treatment needs, and checks that the
                  Customer&rsquo;s home is safe and suitable before starting. A Vendor who finds it isn&rsquo;t may
                  decline to go ahead; the Customer is then refunded in full, as with any Vendor cancellation.
                </>,
                <>
                  <strong>Portfolio authenticity.</strong> Vendors may only upload photographs and videos of their own
                  genuine work. Uploading stolen imagery, stock photos or misleading content will result in immediate
                  account termination.
                </>,
                <>
                  <strong>Bookings you accept.</strong> Vendors set their own prices and availability and must honour
                  bookings they accept. A Vendor who has to cancel must give the Customer a reason. Cancelling
                  repeatedly, or at short notice, can lead to removal.
                </>,
                <>
                  <strong>Trust badges.</strong> A Vendor can go live once their storefront has the basics; no certificate
                  is needed to join. A Vendor with at least four photos of their own work, a linked Instagram or TikTok
                  and ID and bank checks completed through Stripe is shown as &ldquo;Portfolio checked&rdquo;. The
                  &ldquo;Verified&rdquo; badge is optional and means we have seen the Vendor&rsquo;s insurance, licence or
                  certificate. Neither badge is a guarantee of the Vendor&rsquo;s work. Earnings are paid once the
                  Vendor&rsquo;s bank is linked through Stripe; until then we keep them safe.
                </>,
                <>
                  <strong>No-shows.</strong> Only mark a Customer as a no-show if you were there (at their door, for a
                  home visit) and waited at least {NO_SHOW_WAIT_MINUTES} minutes. A no-show marked wrongly will be
                  refunded to the Customer and may lead to removal.
                </>,
                "Take the three finished-work photos at checkout. They are how disputes are judged. If a dispute is upheld, we may reduce or reverse your payout for that booking, up to what you were paid for it.",
                `A Customer who doesn't give you their PIN can't get their money back without reporting a problem, with photos, within ${SERVICE_DISPUTE_HOURS} hours of the appointment's end. Otherwise the payment is released to you automatically ${AUTO_RELEASE_HOURS} hours after the scheduled end.`,
              ]}
            />
          ),
        },
        {
          heading: "Non-circumvention",
          body: (
            <p>
              Vendors and Customers agree not to use the GLAMNET directory to discover each other and then cancel or
              bypass the platform to settle payment off-platform — in cash or by direct transfer — to avoid platform
              fees. Accounts that do so may be suspended or closed.
            </p>
          ),
        },
        {
          heading: "3. Bookings, privacy & address reveal",
          body: (
            <Bullets
              items={[
                <>
                  <strong>Home studios and shopfronts.</strong> Independent home-based Vendors show only their general
                  neighbourhood and outward postcode sector (for example S2 or S6) publicly. The exact street address,
                  door number and entry instructions are unlocked and shared with the Customer only once the booking is
                  confirmed and payment is secured.
                </>,
                <>
                  <strong>Doorstep and mobile appointments.</strong> Where a Vendor travels to the Customer, the
                  Customer&rsquo;s address is shared securely with the assigned Vendor solely to carry out the booked
                  service.
                </>,
              ]}
            />
          ),
        },
        {
          heading: "Prices",
          body: (
            <>
              <p>
                The price you see before you confirm is the full price: the Vendor&rsquo;s price for each service, any
                travel fee for a home visit, and{" "}
                {rates.trustFeeMinor > 0
                  ? <>a flat {formatMoney(rates.trustFeeMinor)} Customer Booking Fee on every booking, whether made through the GLAMNET marketplace or a Vendor&rsquo;s own link</>
                  : "no booking fee"}
                , less any promo code.
              </p>
              <p>
                Bookings made at short notice (inside the emergency window shown on the booking screen) carry an
                emergency rate. It is always shown, itemised, before you confirm, and never added afterwards.
              </p>
            </>
          ),
        },
        {
          heading: "4. Fees, payments & escrow release",
          body: (
            <>
              <p>
                <strong>Payment processing.</strong> All payments are processed securely through Stripe Connect.
                GLAMNET never stores raw credit or debit card details on its servers. Vendors must pass Stripe&rsquo;s
                Know Your Customer (KYC) identity and bank account checks to receive payouts.
              </p>
              <p>
                <strong>Platform fees{launch ? " (introductory launch offer)" : ""}.</strong>{" "}
                {launch
                  ? <>During GLAMNET&rsquo;s introductory launch period, Vendors pay 0% marketplace commission on both direct link bookings and new marketplace clients.</>
                  : <>For a new Customer who finds a Vendor through the GLAMNET marketplace, we keep a {pct(rates.discoveryCommissionBps)} New Client Discovery Fee on the service value. Bookings through a Vendor&rsquo;s own link, and repeat Customers, carry {rates.repeatCommissionBps === 0 ? "no commission" : `${pct(rates.repeatCommissionBps)} commission`}.</>}{" "}
                On every booking GLAMNET deducts a {cardFeeLabel(rates)} Payment Processing Allocation to cover
                banking and gateway costs. The percentage is worked out on what the Vendor is paid for (the service,
                any travel fee and any tip), not on the Customer&rsquo;s booking fee
                {rates.cardFeeFixedMinor > 0 ? ", and the fixed amount is taken once per booking" : ""}. On a{" "}
                {formatMoney(10_000)} service the Customer pays the listed{" "}
                {formatMoney(10_000)}
                {rates.trustFeeMinor > 0 ? ` (plus the ${formatMoney(rates.trustFeeMinor)} booking fee)` : ""}
                , and the Vendor receives {formatMoney(example.providerPayoutMinor)}. Each booking shows the Vendor&rsquo;s
                payout and any fees.
              </p>
              {scheduled?.effectiveFrom && upcoming.length > 0 ? (
                <p>
                  <strong>Fee change from {formatDay(scheduled.effectiveFrom)}.</strong> For bookings made from that
                  date, {upcoming.join("; ")}. On a {formatMoney(10_000)} service the Vendor will then receive{" "}
                  {formatMoney(workedExample(scheduled.rates).providerPayoutMinor)}. Bookings made before then keep the
                  current fees.
                </p>
              ) : null}
              <p>
                <strong>Future fee changes.</strong> GLAMNET may introduce a standard New Client Discovery Fee of up to{" "}
                {pct(MAX_DISCOVERY_COMMISSION_BPS)} on brand-new directory clients after the introductory launch period,
                with at least {COMMISSION_CHANGE_NOTICE_DAYS} days&rsquo; written notice to Vendors. Bookings already made
                keep the fees they were made under.
              </p>
              <Bullets
                items={[
                  <>When you book, we place a hold on your card for the total. A hold reserves the money; nothing is taken yet.</>,
                  <>
                    For appointments more than {HOLD_LEAD_DAYS} days away, we save your card securely with Stripe and
                    place the hold {HOLD_LEAD_DAYS} days before. If that hold fails we&rsquo;ll ask you to update your
                    card; if we still can&rsquo;t secure payment a day before, the booking is cancelled.
                  </>,
                  <>
                    <strong>Payment hold.</strong> GLAMNET LTD acts as a booking platform and payment facilitator
                    between you and your independent Vendor. Held funds are not released to the Vendor until completion
                    is confirmed under this section.
                  </>,
                  <>
                    <strong>Your 4-digit Completion PIN.</strong> Each booking has a unique 4-digit PIN, shown when the
                    Vendor finishes and uploads photos of the work. Giving it to your Vendor confirms that you attended
                    and that the booked service was delivered, and releases their payment. Giving the PIN is final: the
                    service can&rsquo;t be disputed through GLAMNET afterwards, so only give it once you&rsquo;re happy.
                  </>,
                  <>
                    <strong>No silent withholding (the &ldquo;Mirror Check&rdquo; rule).</strong> You may not withhold
                    your PIN simply to delay payment, to negotiate a discount after the work is done, or to claim general
                    dissatisfaction after leaving. If something isn&rsquo;t right, raise it clearly with the Vendor
                    before you leave the chair, studio, venue or home appointment, so they have a fair chance to put it
                    right there and then.
                  </>,
                  <>
                    <strong>Withholding the PIN is not a refund.</strong> If a problem can&rsquo;t be fixed at the
                    appointment, keep your PIN private and use <em>Report an issue</em> on your booking page within{" "}
                    {SERVICE_DISPUTE_HOURS} hours of the appointment&rsquo;s scheduled end (or of the PIN appearing, if
                    the appointment ran late). Attach clear, unedited photographs showing how the service was incomplete
                    or materially different from what you booked.
                  </>,
                  <>
                    <strong>{AUTO_RELEASE_HOURS}-hour automatic release.</strong> If you don&rsquo;t give your PIN and
                    don&rsquo;t report a problem with photos within that {SERVICE_DISPUTE_HOURS}-hour window, the payment
                    is released to the Vendor automatically {AUTO_RELEASE_HOURS} hours after the appointment&rsquo;s
                    scheduled end.
                  </>,
                  <>
                    <strong>If the Vendor doesn&rsquo;t turn up.</strong> No PIN is issued until the Vendor has uploaded
                    photos of the finished work, so if they never arrive nothing is released to them. Contact us and we
                    will cancel the booking and release the hold on your card.
                  </>,
                ]}
              />
            </>
          ),
        },
        {
          heading: "If something goes wrong",
          body: (
            <>
              <p>
                When a report with photos arrives in time, the automatic release is paused and we review the evidence
                from both sides: the booking details, your photographs, the Vendor&rsquo;s photos of the finished work
                and the messages on the booking. Depending on what it shows, we may release the full payment to the
                Vendor, refund part of it for an element that wasn&rsquo;t done, or refund it in full where the service
                wasn&rsquo;t delivered.
              </p>
              <p>
                Once you have given your PIN, or the {SERVICE_DISPUTE_HOURS}-hour window has passed without a report,
                the service can no longer be disputed through GLAMNET. Nothing in this section affects your statutory
                rights under the Consumer Rights Act 2015: services must be carried out with reasonable care and skill.
              </p>
              <p>
                <strong>Misuse of the PIN hold.</strong> Repeatedly withholding a PIN after receiving completed services,
                submitting altered photographs, or filing chargebacks in bad faith may result in suspension or permanent
                closure of your GLAMNET account.
              </p>
            </>
          ),
        },
        {
          heading: "5. Cancellations, no-shows & refunds",
          body: (
            <>
              <Bullets
                items={[
                  <>
                    <strong>Customer cancellations.</strong> Customers may cancel free of charge, for a full refund, up
                    to {FREE_CANCELLATION_HOURS} hours before the appointment starts.
                  </>,
                  <>
                    <strong>Late cancellations &amp; no-shows.</strong> Cancelling inside that window costs{" "}
                    {pct(rates.lateCancellationFeeBps)} of the service price, and a missed appointment (&ldquo;no-show&rdquo;)
                    costs {noShowFeeWords(rates.noShowFeeBps)} (the service price and any travel fee), to compensate the
                    Vendor for lost time. Fees come out of the amount already held on your card, are shown before you
                    confirm, and can be disputed for {FEE_DISPUTE_WINDOW_HOURS} hours.
                  </>,
                  <>
                    <strong>Vendor cancellations.</strong> If a Vendor cancels at any time, the Customer receives an
                    automatic 100% refund, including any booking fee paid.
                  </>,
                ]}
              />
              <p>
                The full detail is in our <Link href="/cancellations" className={link}>cancellation and refund policy</Link>.
              </p>
            </>
          ),
        },
        {
          heading: "Behaving well",
          body: (
            <Bullets
              items={[
                "Treat each other with respect. We don't tolerate harassment, discrimination or unsafe behaviour.",
                "Don't use GLAMNET to break the law, mislead anyone, or get around our fees.",
                "Reviews must be honest and about a real booking.",
              ]}
            />
          ),
        },
        {
          heading: "6. Limitation of liability",
          body: (
            <>
              <p>
                Because {LEGAL.companyName || LEGAL.tradingName} acts solely as an online venue and scheduling tool, we
                are not liable for the quality, safety, timing or outcome of any beauty, hair or wellness treatment
                performed by a Vendor, nor for any allergic reaction, property damage or personal dispute arising
                between Customers and Vendors. Those are matters between the Customer and the Vendor, who is
                responsible for their own work and insurance.
              </p>
              <p>
                We run the GLAMNET software with reasonable care and skill and handle payments securely. We&rsquo;re not
                responsible for losses we couldn&rsquo;t reasonably foresee, or for business losses. Nothing in these
                terms excludes or limits liability that cannot lawfully be excluded, including for death or personal
                injury caused by our negligence, or for fraud.
              </p>
            </>
          ),
        },
        {
          heading: "Changes and law",
          body: (
            <>
              <p>
                We may update these terms. We&rsquo;ll change the date at the top and, for significant changes, tell you
                by email or in the app. Bookings already made carry on under the terms in force when you made them.
              </p>
              <p>
                These terms are governed by and construed in accordance with the laws of England and Wales. If you live
                in Scotland or Northern Ireland, you can also bring proceedings there. Contact us first at{" "}
                {LEGAL.contactEmail} — most things can be sorted quickly.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
