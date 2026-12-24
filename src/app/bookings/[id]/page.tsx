import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { confirmPayment, endLeftoverRequests } from "@/lib/server/payment-flow";
import { prisma } from "@/lib/server/prisma";
import { vendorPaymentState } from "@/lib/domain/booking-payment";
import { requireUser } from "@/lib/auth/session";
import { BookingTypeTag, SectionTitle, LifecycleChip } from "@/components/ui";
import { HOLD_LEAD_DAYS } from "@/lib/domain/payment-rules";
import {
  formatCustomerDayTime,
  formatCustomerTime,
  formatDuration,
  formatMoney,
  formatTime,
} from "@/lib/format";
import {
  CLIENT_ARRIVED,
  CLIENT_EN_ROUTE,
  FLOW_LABELS,
  clientStepBlocker,
  flowOf,
  isLive,
  journeyOpensAt,
  journeyStage,
  journeySteps,
  liveVersion,
  stageCopy,
} from "@/lib/domain/journey";
import { LiveBooking } from "@/components/live-booking";
import { JourneyCard } from "./journey-card";
import {
  AUTO_RELEASE_HOURS,
  autoReleaseAt,
  canDispute,
  canDisputeService,
  effectiveSettlementStatus,
  serviceDisputeClosesAt,
} from "@/lib/domain/completion";
import { isImageKitConfigured } from "@/lib/imagekit";
import { paymentGateway } from "@/lib/server/payments";
import { GlamImage } from "@/components/glam-image";
import { Directions } from "@/components/directions";
import { JobActions } from "./job-actions";
import { ReviewForm, TipForm } from "./review-form";
import { confirmTip } from "@/lib/server/tips";
import { CheckoutPin, DisputeForm } from "./customer-escrow";
import { UpdateCard } from "./update-card";
import { PushPrompt } from "@/components/push-prompt";
import { CancelBooking, CancelTooLate } from "./cancel-booking";
import { quoteCustomerCancellation, noShowAllowedFrom, providerMayCancel } from "@/lib/domain/cancellation";
import { formatAppointment } from "@/lib/server/notifications";
import { messagingOpen } from "@/lib/domain/messaging";
import { maySuggestNewTime, rescheduleBlocker } from "@/lib/domain/reschedule";
import { pendingReschedule } from "@/lib/server/reschedule";
import { BookingMessages } from "./booking-messages";
import { ReschedulePanel } from "./reschedule-panel";
import { ReviewReplyForm } from "@/components/review-reply-form";
import { ClientNoteEditor } from "@/components/client-note-editor";
import { clientNoteFor } from "@/lib/server/clients";
import { ratesForBooking } from "@/lib/server/fee-config";
import { releaseDuePayoutsQuietly } from "@/lib/server/escrow";

/**
 * Customer-facing booking record. Shows the classification and the surcharge
 * that was applied, retained from creation through completion (spec §8).
 */
export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tip?: string }>;
}) {
  const { id } = await params;
  const { tip: tipReturn } = await searchParams;

  // A PIN never given releases the payout 24h after the appointment (policy
  // §4.3). Settled here when it's due, so the page never shows a stale hold.
  await releaseDuePayoutsQuietly({ bookingId: id });

  const booking = await prisma.booking.findUnique({
    where: { id },
    include: {
      items: true,
      hub: true,
      provider: {
        select: {
          name: true,
          slug: true,
          rating: true,
          workspaceAddress: true,
          basePostcode: true,
          workspaceSector: true,
          howToFindMe: true,
        },
      },
      events: { orderBy: { createdAt: "asc" } },
      completionPhotos: { orderBy: { position: "asc" } },
      disputePhotos: { orderBy: { position: "asc" } },
      promoCode: { select: { code: true } },
      customer: { select: { name: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        take: 500,
        select: { id: true, senderRole: true, body: true, createdAt: true },
      },
    },
  });

  if (!booking) notFound();

  // Ownership, not just sign-in: a booking carries an address and a price.
  // notFound() rather than a forbidden page, so an outsider cannot learn that
  // a given booking id exists.
  const viewer = await requireUser(`/bookings/${id}`);
  const unpaidCheckout = vendorPaymentState(booking) === "HELD";
  const mayView =
    viewer.role === "ADMIN" ||
    viewer.customerId === booking.customerId ||
    // Not the vendor's booking until it is paid for.
    (booking.providerId !== null && viewer.providerId === booking.providerId && !unpaidCheckout);
  if (!mayView) notFound();

  // A request left over from the retired request-to-many flow can't go ahead
  // (no vendor can take it, and it can't take a card): end it now and
  // release any hold, then show it as ended.
  if (
    (booking.status === "REQUESTED" || booking.status === "BROADCAST") &&
    booking.providerId === null &&
    (await endLeftoverRequests(booking.id)) > 0
  ) {
    redirect(`/bookings/${booking.id}`);
  }

  // Back from a bank's approval page (3-D Secure), or a checkout left
  // half-way: ask Stripe whether the card went through, and if it did, move
  // the booking on before showing it.
  if (viewer.customerId === booking.customerId && booking.paymentStatus === "PENDING_AUTHORISATION") {
    const secured = await confirmPayment(booking.id, booking.customerId).then(
      () => true,
      // Not through yet: the page offers to finish adding the card.
      () => false,
    );
    if (secured) redirect(`/bookings/${booking.id}`);
  }

  // Just paid a tip in the page (or back from a bank's approval step), or one
  // left half-way on the old hosted page: record it if Stripe says it's paid.
  if (isTipPending(booking, tipReturn === "paid") && viewer.customerId === booking.customerId) {
    const tip = await confirmTip(booking.id).catch(() => "PENDING" as const);
    if (tip === "PAID") redirect(`/bookings/${booking.id}`);
  }

  const atPremises = booking.serviceLocation === "VENDOR_PREMISES";
  const now = new Date();
  const settlement = effectiveSettlementStatus(booking, now);

  // The same record is two screens: the customer's booking (§C-09) and the
  // vendor's job (§P-05). Which one you get is decided here, from the
  // viewer's relationship to the booking, not from a query parameter.
  const isTheProvider =
    booking.providerId !== null && viewer.providerId === booking.providerId;
  const isTheCustomer = viewer.customerId === booking.customerId;
  // The day, step by step. Home service and a visit to the vendor are two
  // different flows with their own steps and words (domain/journey.ts).
  const flow = flowOf(booking.serviceLocation);
  const journeyViewer = isTheCustomer ? "CUSTOMER" : "PROVIDER";
  const stage = journeyStage(booking, booking.events);
  const stageText = stageCopy(flow, stage, journeyViewer);
  const steps = journeySteps(booking, booking.events, journeyViewer);
  const stepBlocker = clientStepBlocker(booking, now);
  const clientActions =
    !isTheCustomer || stepBlocker || stage === CLIENT_ARRIVED
      ? []
      : stage === CLIENT_EN_ROUTE
        ? [CLIENT_ARRIVED as typeof CLIENT_ARRIVED]
        : [CLIENT_EN_ROUTE as typeof CLIENT_EN_ROUTE, CLIENT_ARRIVED as typeof CLIENT_ARRIVED];
  const journeyOpens = journeyOpensAt(booking.appointmentStartAt);
  // Reviews follow the PIN release now, rather than gating it.
  const awaitingReview = booking.status === "PAYMENT_RELEASED";
  // About the service: only while holding the PIN, within 2 hours of the end.
  // Otherwise only money already taken in the 24 hours after it was taken: a
  // fee, or a payment released before the PIN became final.
  const mayDisputeService = isTheCustomer && canDisputeService(booking, now);
  const mayDispute = mayDisputeService || (isTheCustomer && canDispute(booking, now));
  const ended = ["CANCELLED", "EXPIRED", "NO_SHOW"].includes(booking.status);
  // What cancelling costs right now; the endpoint charges exactly this.
  const cancelQuote =
    isTheCustomer && !ended
      ? quoteCustomerCancellation(booking, now, await ratesForBooking(booking.feeConfigId))
      : null;
  const arrivedAt = booking.events.findLast((event) => event.toStatus === "ARRIVED")?.createdAt ?? null;
  const noShowFrom = isTheProvider
    ? noShowAllowedFrom(booking, booking.serviceLocation === "VENDOR_PREMISES" ? null : arrivedAt)
    : null;

  // Where the appointment happens, for the people allowed to know. A client
  // gets the vendor's street address once their card is secured — not on a
  // bare request, so the address cannot be harvested by booking and walking
  // away. The vendor's own job view handles the client's address unlock.
  const paid = !["NOT_STARTED", "PENDING_AUTHORISATION", "AUTHORISATION_FAILED"].includes(booking.paymentStatus);
  const place = (() => {
    if (atPremises) {
      const provider = booking.provider;
      if (!provider) return null;
      const street = [provider.workspaceAddress, provider.basePostcode].filter(Boolean).join(", ");
      // The vendor's own job: the client comes to them, so there is nowhere to
      // send them, only an address to add if clients couldn't find it.
      if (isTheProvider) {
        return provider.workspaceAddress
          ? null
          : { line: "Add your workspace's street address in setup, so clients can find you.", directions: "", map: false };
      }
      const mayKnow = viewer.role === "ADMIN" || (isTheCustomer && paid && !ended);
      if (mayKnow && street) return { line: street, directions: provider.howToFindMe, map: true };
      return {
        line: mayKnow
          ? `${provider.workspaceSector || booking.sector} — ask ${provider.name} for the exact address in Messages below`
          : `${provider.workspaceSector || booking.sector} — the full address shows here once your card is secured`,
        directions: "",
        map: false,
      };
    }
    if ((isTheCustomer || viewer.role === "ADMIN") && booking.addressLine) {
      return { line: booking.addressLine, directions: "", map: true };
    }
    return null;
  })();

  // A client going to the vendor gets the way there up front, from the moment
  // the booking is secured until the appointment is over, rather than tucked
  // into the details below.
  const gettingThere =
    isTheCustomer &&
    atPremises &&
    place?.map &&
    !["COMPLETED", "REVIEWED", "PAYMENT_RELEASED", "DISPUTED"].includes(booking.status)
      ? place
      : null;

  // Messages and moving the appointment are between the two people on it.
  const party: "CUSTOMER" | "PROVIDER" | null = isTheCustomer ? "CUSTOMER" : isTheProvider ? "PROVIDER" : null;
  const otherName = isTheCustomer
    ? (booking.provider?.name ?? "your vendor")
    : booking.customer.name.split(/\s+/)[0] || "your client";
  const threadOpen = messagingOpen(booking, now);
  // The vendor's own private note on this client, beside the job.
  const clientNote = isTheProvider && booking.providerId ? await clientNoteFor(booking.providerId, booking.customerId) : null;
  const showThread =
    booking.providerId !== null && (party !== null || viewer.role === "ADMIN") && (threadOpen || booking.messages.length > 0);
  const rescheduleOffer = pendingReschedule(booking);
  const mayReschedule = party !== null && maySuggestNewTime(party) && rescheduleBlocker(booking) === null;

  const priceRows = [
    ...booking.items.map((item) => ({
      label: item.kind === "ADDON" ? `${item.name} (add-on)` : item.name,
      amount: item.priceMinor,
      emphasis: false,
    })),
    // Nobody travels to a workspace booking, so there is no travel line.
    ...(atPremises && booking.travelFeeMinor === 0
      ? []
      : [{ label: "Travel fee", amount: booking.travelFeeMinor, emphasis: false }]),
    ...(booking.emergencySurchargeMinor > 0
      ? [
          {
            label: "Emergency booking surcharge",
            amount: booking.emergencySurchargeMinor,
            emphasis: true,
          },
        ]
      : []),
    ...(booking.otherSurchargesMinor > 0
      ? [
          {
            label: "Other surcharges",
            amount: booking.otherSurchargesMinor,
            emphasis: false,
          },
        ]
      : []),
    ...(booking.trustFeeMinor > 0
      ? [{ label: "Trust fee", amount: booking.trustFeeMinor, emphasis: false }]
      : []),
    ...(booking.tipMinor > 0
      ? [{ label: "Tip", amount: booking.tipMinor, emphasis: false }]
      : []),
    ...(booking.discountMinor > 0
      ? [
          {
            label: `Promo${booking.promoCode ? ` ${booking.promoCode.code}` : ""}`,
            amount: -booking.discountMinor,
            emphasis: false,
          },
        ]
      : []),
    ...(booking.reviewTipMinor > 0
      ? [{ label: "Tip after the job", amount: booking.reviewTipMinor, emphasis: false }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/" className="tap-44 text-sm text-ink-muted hover:text-ink">
          ← Home
        </Link>
        <h1 className="mt-2 font-display text-[2.25rem] font-extrabold leading-[0.98] tracking-[-0.045em] text-ink sm:text-[3rem]">
          {formatCustomerDayTime(booking.appointmentStartAt)}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          {booking.hub.name} · {booking.hub.sector} ·{" "}
          {formatDuration(booking.serviceDurationMinutes)} of services
        </p>

        {/*
          Status and type are two fields, never merged into one label. The
          operational chip moves through the lifecycle on its own colour scale
          while the red EMERGENCY tag rides alongside it the whole way — a
          single combined label would have to choose between them.
        */}
        <dl className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Status
            </dt>
            <dd>
              {unpaidCheckout ? (
                <span className="text-sm font-semibold text-warning">Awaiting payment, not booked yet</span>
              ) : (
                <LifecycleChip status={stage} label={stageText?.label} />
              )}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Type
            </dt>
            <dd>
              <BookingTypeTag bookingType={booking.bookingType} />
            </dd>
          </div>
        </dl>
      </div>

      <LiveBooking
        bookingId={booking.id}
        version={liveVersion({ ...booking, eventCount: booking.events.length })}
        live={isLive(booking, now)}
      />

      {(isTheCustomer || isTheProvider) && stageText && vendorPaymentState(booking) === "OK" ? (
        <JourneyCard
          bookingId={booking.id}
          flow={flow}
          flowLabel={FLOW_LABELS[flow][journeyViewer]}
          headline={stageText.headline}
          detail={stageText.detail}
          steps={steps.map(({ label, state }) => ({ label, state }))}
          actions={clientActions}
          opensLabel={
            isTheCustomer && flow === "SHOP" && stage === "CONFIRMED" && now < journeyOpens
              ? formatCustomerDayTime(journeyOpens)
              : null
          }
        />
      ) : null}

      {gettingThere ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle>Getting there</SectionTitle>
          <p className="text-[15px] font-medium text-ink">{gettingThere.line}</p>
          {gettingThere.directions ? (
            <div className="mt-2 rounded-glam-sm bg-surface p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                From {booking.provider?.name.split(/\s+/)[0] ?? "your vendor"}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink">{gettingThere.directions}</p>
            </div>
          ) : null}
          <Directions address={gettingThere.line} />
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle>Your appointment</SectionTitle>
          <ul className="space-y-1 text-sm text-ink">
            {booking.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span>{item.name}</span>
                <span className="text-ink-muted">
                  {formatDuration(item.durationMinutes)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
            <Row label="Booked">
              {formatCustomerDayTime(booking.bookingCreatedAt)}
            </Row>
            <Row label="Notice given">
              {formatDuration(Math.max(0, booking.noticePeriodMinutes))}
            </Row>
            <Row label="Emergency threshold">
              {formatDuration(booking.thresholdMinutesUsed)}
            </Row>
            <Row label="Vendor time reserved">
              {formatCustomerTime(booking.appointmentStartAt)}–
              {formatCustomerTime(booking.reservedUntilAt)} (
              {formatDuration(booking.reservedDurationMinutes)}, incl. transition)
            </Row>
            {booking.provider ? (
              <Row label="Provider">
                {booking.provider.name} · {booking.provider.rating.toFixed(1)}★
              </Row>
            ) : null}
          </dl>
          {place && !gettingThere ? (
            <div className="mt-3 rounded-glam-sm bg-surface p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                {!atPremises ? "Your address" : isTheProvider ? "Your workspace" : "Where to go"}
              </p>
              <p className="mt-1 text-[15px] text-ink">{place.line}</p>
              {place.directions ? (
                <p className="mt-1 whitespace-pre-line text-sm text-ink-muted">{place.directions}</p>
              ) : null}
              {place.map ? (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.line)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
                >
                  Open in maps
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle>What you paid</SectionTitle>
          <dl className="space-y-1.5">
            {priceRows.map((row) => (
              <div
                key={row.label}
                className={`flex justify-between gap-4 text-sm ${
                  row.emphasis ? "font-semibold text-emergency-ink" : "text-ink"
                }`}
              >
                <dt>{row.label}</dt>
                <dd className="tabular-nums">{formatMoney(row.amount)}</dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3 text-base font-bold">
              <dt>Total</dt>
              <dd data-numeric className="font-display text-2xl font-extrabold tracking-[-0.02em] sm:text-[1.75rem]">
                {formatMoney(
                  booking.totalInvoicePriceMinor + booking.tipMinor - booking.discountMinor + booking.reviewTipMinor,
                )}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-ink-muted">
            {paymentLabel(booking.paymentStatus, booking.holdMethod, isTheProvider)}
            {paymentGateway().mode === "simulated" && booking.paymentStatus !== "NOT_STARTED"
              ? " · test mode, no card was charged"
              : ""}
            {settlement === "CLOSED_UNCONTESTABLE" ? " · closed, no longer contestable" : ""}
            {settlement === "DISPUTED" ? " · under dispute" : ""}
            {settlement === "RESOLVED" ? " · dispute resolved" : ""}
          </p>
          {isTheProvider || viewer.role === "ADMIN" ? (
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-xs text-ink-muted">
              <Row label="Booked via">
                {SOURCE_LABELS[booking.source] ?? booking.source}
                {booking.firstDiscoveryBooking ? " · first discovery booking" : ""}
              </Row>
              <Row label="Marketplace commission">
                {booking.commissionBps / 100}% ({formatMoney(booking.platformCommissionMinor)})
              </Row>
              {booking.processingFeeMinor > 0 ? (
                <Row label="Card processing">{formatMoney(booking.processingFeeMinor)}</Row>
              ) : null}
              <Row label="Vendor payout">{formatMoney(booking.providerPayoutMinor)}</Row>
            </dl>
          ) : null}
        </div>
      </div>

      {isTheCustomer &&
      (booking.paymentStatus === "AUTHORISATION_FAILED" ||
        (booking.paymentStatus === "PENDING_AUTHORISATION" && booking.status === "ACCEPTED")) &&
      (!["CANCELLED", "EXPIRED", "NO_SHOW", "COMPLETED", "DISPUTED"].includes(booking.status) ||
        // A finished job whose hold expired before release: it still needs paying.
        (booking.status === "COMPLETED" && booking.paymentStatus === "AUTHORISATION_FAILED")) ? (
        <UpdateCard
          bookingId={booking.id}
          amountMinor={booking.totalInvoicePriceMinor + booking.tipMinor - booking.discountMinor}
          reason={booking.paymentFailureReason}
          unfinished={booking.paymentStatus === "PENDING_AUTHORISATION"}
        />
      ) : null}

      {isTheCustomer && !["CANCELLED", "EXPIRED", "NO_SHOW", "REVIEWED"].includes(booking.status) ? (
        <PushPrompt audience="CUSTOMER" />
      ) : null}

      {ended && booking.status !== "EXPIRED" ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle hint={booking.cancelledAt ? formatAppointment(booking.cancelledAt) : undefined}>
            {booking.status === "NO_SHOW" ? "Missed appointment" : "Booking cancelled"}
          </SectionTitle>
          <p className="text-sm text-ink">
            {booking.status === "NO_SHOW"
              ? isTheCustomer
                ? "Your vendor waited and marked this appointment as missed."
                : "You marked the client as a no-show."
              : booking.cancelledBy === "CUSTOMER"
                ? isTheCustomer
                  ? "You cancelled this booking."
                  : "The client cancelled this booking."
                : booking.cancelledBy === "PROVIDER"
                  ? isTheCustomer
                    ? "Your vendor had to cancel this booking."
                    : "You cancelled this booking."
                  : "This booking was cancelled."}{" "}
            {booking.cancellationFeeMinor > 0
              ? isTheProvider
                ? `Under the cancellation policy you receive ${formatMoney(booking.cancellationFeePayoutMinor)}.`
                : `A ${booking.status === "NO_SHOW" ? "missed-appointment" : "late-cancellation"} fee of ${formatMoney(booking.cancellationFeeMinor)} was charged; the rest of the hold was released.`
              : isTheProvider
                ? ""
                : "Nothing was charged."}
          </p>
          {booking.cancelledBy === "PROVIDER" && isTheCustomer && booking.cancelledReason ? (
            <p className="mt-2 text-sm text-ink-muted">{booking.cancelledReason.replace(/^Cancelled by the vendor: /, "")}</p>
          ) : null}
        </div>
      ) : null}

      {party && (rescheduleOffer || mayReschedule) ? (
        <ReschedulePanel
          bookingId={booking.id}
          viewerRole={party}
          otherName={otherName}
          pending={rescheduleOffer}
          canSuggest={mayReschedule}
        />
      ) : null}

      {cancelQuote?.allowed ? (
        <CancelBooking
          bookingId={booking.id}
          feeMinor={cancelQuote.feeMinor}
          explanation={cancelQuote.explanation}
          freeUntilLabel={cancelQuote.freeUntil ? formatAppointment(cancelQuote.freeUntil) : null}
        />
      ) : cancelQuote && booking.status === "ARRIVED" ? (
        <CancelTooLate explanation={cancelQuote.explanation} />
      ) : null}

      {booking.settlementStatus === "RESOLVED" && (isTheCustomer || isTheProvider) ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle>Dispute resolved</SectionTitle>
          <p className="text-sm text-ink">
            {isTheCustomer
              ? booking.refundedMinor > 0
                ? `${formatMoney(booking.refundedMinor)} ${booking.refundId ? "has been refunded to your card" : "was taken off what you were charged"}.`
                : "The GLAMNET team reviewed this booking and no refund was due."
              : booking.clawbackMinor > 0
                ? `${formatMoney(booking.clawbackMinor)} was deducted from your payout for this booking.`
                : "The GLAMNET team reviewed this booking and your payout stands."}
          </p>
          {booking.disputeResolution ? (
            <p className="mt-2 text-sm text-ink-muted">&ldquo;{booking.disputeResolution}&rdquo;</p>
          ) : null}
        </div>
      ) : null}

      {isTheCustomer && booking.status === "COMPLETED" && booking.completionPin ? (
        <CheckoutPin
          pin={booking.completionPin}
          providerName={booking.provider?.name ?? "your vendor"}
          autoReleaseLabel={formatAppointment(autoReleaseAt(booking))}
          disputeClosesLabel={formatAppointment(serviceDisputeClosesAt(booking))}
        />
      ) : null}

      {booking.completionPhotos.length > 0 ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle hint="Taken by the vendor at checkout">Finished work</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            {booking.completionPhotos.map((photo, index) => (
              <GlamImage
                key={photo.id}
                src={photo.url}
                alt={`Finished work, photo ${index + 1}`}
                width={400}
                height={500}
                className="aspect-[4/5] w-full rounded-glam-sm object-cover"
              />
            ))}
          </div>
        </div>
      ) : null}

      {isTheProvider ? (
        <JobActions
          bookingId={booking.id}
          status={booking.status}
          serviceLocation={booking.serviceLocation}
          // Props are serialised into the page, so the address is only sent
          // once it is unlocked, not merely hidden on screen until then.
          addressLine={booking.addressUnlocked ? booking.addressLine : ""}
          addressUnlocked={booking.addressUnlocked}
          paymentStatus={booking.paymentStatus}
          imageUploadsEnabled={isImageKitConfigured()}
          clientStage={stage === CLIENT_EN_ROUTE || stage === CLIENT_ARRIVED ? stage : null}
          mayCancel={providerMayCancel(booking)}
          noShowFrom={noShowFrom?.toISOString() ?? null}
          noShowFromLabel={noShowFrom ? formatAppointment(noShowFrom) : null}
        />
      ) : null}

      {isTheProvider && clientNote !== null && !ended ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle
            hint={
              <Link
                href={`/provider/${booking.providerId}/clients/${booking.customerId}`}
                className="inline-flex min-h-9 items-center rounded-full bg-surface px-3.5 text-[13px] font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line"
              >
                Client history →
              </Link>
            }
          >
            Your notes on {booking.customer.name.split(/\s+/)[0] || "this client"}
          </SectionTitle>
          <ClientNoteEditor
            customerId={booking.customerId}
            clientName={booking.customer.name}
            initialNote={clientNote}
            compact
          />
        </div>
      ) : null}

      {showThread ? (
        <BookingMessages
          bookingId={booking.id}
          viewerRole={party ?? "ADMIN"}
          otherName={otherName}
          initial={booking.messages.map((message) => ({ ...message, createdAt: message.createdAt.toISOString() }))}
          open={party !== null && threadOpen}
        />
      ) : null}

      {isTheCustomer && awaitingReview && booking.provider ? (
        <ReviewForm bookingId={booking.id} providerName={booking.provider.name} />
      ) : null}

      {isTheCustomer && booking.status === "REVIEWED" && !booking.reviewTipPaidAt && booking.provider ? (
        <TipForm bookingId={booking.id} providerName={booking.provider.name} />
      ) : null}

      {mayDispute ? (
        <DisputeForm
          bookingId={booking.id}
          closesAt={
            mayDisputeService
              ? serviceDisputeClosesAt(booking).toISOString()
              : (booking.disputeWindowClosesAt?.toISOString() ?? null)
          }
          feeOnly={!mayDisputeService && booking.cancellationFeeMinor > 0}
          imageUploadsEnabled={isImageKitConfigured()}
        />
      ) : null}

      {booking.status === "DISPUTED" && booking.disputeReason ? (
        <div className="rounded-glam-lg border-l-4 border-warning bg-sunken p-5 sm:p-6">
          <SectionTitle>Dispute filed</SectionTitle>
          <p className="text-[15px] text-ink">{booking.disputeReason}</p>
          {booking.disputePhotos.length > 0 ? (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {booking.disputePhotos.map((photo, index) => (
                <GlamImage
                  key={photo.id}
                  src={photo.url}
                  alt={`Dispute photo ${index + 1}`}
                  width={240}
                  height={240}
                  className="aspect-square w-full rounded-glam-sm object-cover"
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {booking.rating ? (
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle hint={`${booking.rating}/5`}>{isTheCustomer ? "Your review" : "Client's review"}</SectionTitle>
          {booking.reviewNote ? (
            <p className="text-[15px] text-ink">{booking.reviewNote}</p>
          ) : (
            <p className="text-[15px] text-ink-muted">
              {isTheCustomer ? "You" : "They"} rated this {booking.rating} out of 5 without writing anything.
            </p>
          )}
          {isTheProvider ? (
            <ReviewReplyForm bookingId={booking.id} initialReply={booking.reviewReply} />
          ) : booking.reviewReply ? (
            <div className="mt-3 rounded-glam-sm border-l-2 border-ink bg-surface p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Reply from {booking.provider?.name ?? "your vendor"}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-ink">{booking.reviewReply}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {isTheCustomer && booking.provider?.slug && ["REVIEWED", "PAYMENT_RELEASED"].includes(booking.status) ? (
        <Link
          href={`/pro/${booking.provider.slug}`}
          className="flex min-h-12 items-center justify-center rounded-full bg-cta px-6 text-[15px] font-bold text-on-cta transition duration-[180ms] ease-glam active:scale-[0.98]"
        >
          Book {booking.provider.name.split(/\s+/)[0]} again
        </Link>
      ) : null}

      <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
        <SectionTitle hint={FLOW_LABELS[flow][journeyViewer]}>Progress</SectionTitle>
        <ol className="sm:columns-2 sm:gap-8">
          {steps.map((step, index) => {
            const current = step.state === "CURRENT";
            const reached = step.state !== "TODO";
            return (
              <li
                key={step.stage}
                aria-current={current ? "step" : undefined}
                className="relative flex min-h-10 break-inside-avoid items-center gap-3 pl-1"
              >
                {index < steps.length - 1 ? (
                  <span
                    aria-hidden
                    className={`absolute left-[9px] top-[26px] h-[calc(100%-12px)] w-0.5 rounded-full sm:hidden ${
                      step.state === "DONE" ? "bg-cta" : "bg-line"
                    }`}
                  />
                ) : null}
                <span
                  aria-hidden
                  className={`relative flex size-3.5 shrink-0 items-center justify-center rounded-full ${
                    current
                      ? "bg-cta ring-4 ring-ink/15"
                      : reached
                        ? "bg-cta"
                        : "border-2 border-line bg-sunken"
                  }`}
                />
                {current ? (
                  <LifecycleChip status={step.stage} label={step.label} size="sm" />
                ) : (
                  <span className={`text-[15px] ${reached ? "font-semibold text-ink" : "text-ink-muted/70"}`}>
                    {step.label}
                  </span>
                )}
                {step.at ? (
                  <span data-numeric className="ml-auto text-[13px] text-ink-muted sm:pr-2">
                    {isTheProvider ? formatTime(step.at) : formatCustomerTime(step.at)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

const PAYMENT_LABELS: Record<string, string> = {
  NOT_STARTED: "No payment on this booking yet",
  PENDING_AUTHORISATION: "Waiting for your card to be authorised",
  AUTHORISED: `Held on your card, not taken — released to your vendor by your PIN after the appointment, or automatically ${AUTO_RELEASE_HOURS} hours after it unless you report a problem`,
  ESCROW_RELEASED: "Paid to your vendor",
  VOIDED: "Card hold released — nothing was charged",
  CARD_SAVED: `Card saved, not charged — we'll hold the amount ${HOLD_LEAD_DAYS} days before your appointment`,
  AUTHORISATION_FAILED: "We couldn't hold your card — please update it",
  REFUNDED: "Refunded to your card",
  PARTIALLY_REFUNDED: "Partly refunded to your card",
};

/** The same states, for the vendor: it is the client's card, and their payout. */
const VENDOR_PAYMENT_LABELS: Record<string, string> = {
  NOT_STARTED: "No payment from the client yet",
  PENDING_AUTHORISATION: "Waiting for the client's card",
  AUTHORISED: "Client's payment held by GLAMNET — released to you when they give you their PIN",
  ESCROW_RELEASED: "Paid out to you",
  VOIDED: "Client's hold released — nothing was charged",
  CARD_SAVED: `Client's card saved — held ${HOLD_LEAD_DAYS} days before the appointment`,
  AUTHORISATION_FAILED: "The client's card couldn't be held — we've asked them to update it",
  REFUNDED: "Refunded to the client",
  PARTIALLY_REFUNDED: "Partly refunded to the client",
};

/** A Klarna payment is approved by Klarna, not held on a card. */
const KLARNA_PAYMENT_LABELS: Record<string, string> = {
  AUTHORISED: `Approved by Klarna, not taken — released to your vendor by your PIN after the appointment, or automatically ${AUTO_RELEASE_HOURS} hours after it unless you report a problem`,
  VOIDED: "Klarna payment cancelled — nothing was charged",
  REFUNDED: "Refunded through Klarna",
  PARTIALLY_REFUNDED: "Partly refunded through Klarna",
};

function paymentLabel(paymentStatus: string, holdMethod: string, forVendor: boolean): string {
  const klarna = !forVendor && holdMethod === "klarna" ? KLARNA_PAYMENT_LABELS[paymentStatus] : undefined;
  return klarna ?? (forVendor ? VENDOR_PAYMENT_LABELS : PAYMENT_LABELS)[paymentStatus] ?? paymentStatus;
}

const SOURCE_LABELS: Record<string, string> = {
  BROADCAST: "Request broadcast",
  MARKETPLACE: "Marketplace directory",
  DIRECT_LINK: "Your direct link",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/**
 * A tip was started and Stripe hasn't been asked whether it's paid. An
 * in-page tip is only asked about when the customer has just paid it: a card
 * form opened and left alone never expires, so asking on every visit would
 * call Stripe forever. The webhook records one paid with the tab closed.
 */
function isTipPending(
  booking: { reviewTipCheckoutId: string; reviewTipPaymentIntentId: string; reviewTipPaidAt: Date | null },
  justPaid: boolean,
) {
  if (booking.reviewTipPaidAt) return false;
  return Boolean(booking.reviewTipCheckoutId) || (justPaid && Boolean(booking.reviewTipPaymentIntentId));
}
