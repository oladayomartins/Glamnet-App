import { prisma } from "./prisma";
import { PAYMENT_NOT_IN_PLACE } from "@/lib/domain/booking-payment";
import { autoReleaseAt, canDisputeService, serviceDisputeClosesAt } from "@/lib/domain/completion";
import {
  FLOW_LABELS,
  JOURNEY_OPENS_HOURS,
  PROGRESS_EVENTS,
  clientActions,
  flowOf,
  journeyStage,
  stageCopy,
  type ClientStep,
} from "@/lib/domain/journey";
import { messagingOpen } from "@/lib/domain/messaging";
import { formatCustomerDayTime, formatCustomerTime, formatDuration, formatMoney } from "@/lib/format";

/** Everything a customer reaches for during an appointment, ready to show. */
export interface ActiveAppointment {
  id: string;
  /** The vendor is getting ready, travelling, working or finished. */
  underWay: boolean;
  headline: string;
  detail: string;
  flowLabel: string;
  vendorName: string;
  vendorSlug: string | null;
  /** The checkout PIN, once the vendor has finished; null before that. */
  pin: string | null;
  /** Changes when a new PIN is issued. */
  pinIssuedAt: string | null;
  autoReleaseLabel: string | null;
  /** Until when a problem can be reported; null when it can't be. */
  reportByLabel: string | null;
  dayLabel: string;
  timeLabel: string;
  durationLabel: string;
  services: string[];
  totalLabel: string;
  notes: string;
  place: { label: string; line: string; directions: string; map: boolean } | null;
  actions: ClientStep[];
  canMessage: boolean;
  paymentProblem: boolean;
}

const UNDER_WAY = ["ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE", "ARRIVED", "IN_PROGRESS"];
const HOUR_MS = 60 * 60_000;
/** A job the vendor never marked as finished stops showing this long after its slot. */
const STALE_HOURS = 24;

/**
 * The customer's appointments happening now: from a few hours before the
 * start until the PIN is given. The most pressing comes first.
 *
 * Holds the PIN and the address, so it is only ever called with the signed-in
 * customer's own id.
 */
export async function activeAppointments(customerId: string, now = new Date()): Promise<ActiveAppointment[]> {
  const bookings = await prisma.booking.findMany({
    where: {
      customerId,
      providerId: { not: null },
      OR: [
        {
          status: "CONFIRMED",
          appointmentStartAt: { lte: new Date(now.getTime() + JOURNEY_OPENS_HOURS * HOUR_MS) },
          reservedUntilAt: { gt: now },
        },
        { status: { in: UNDER_WAY }, reservedUntilAt: { gt: new Date(now.getTime() - STALE_HOURS * HOUR_MS) } },
        { status: "COMPLETED", completionPin: { not: "" } },
      ],
    },
    orderBy: { appointmentStartAt: "asc" },
    take: 5,
    include: {
      items: { select: { name: true } },
      provider: {
        select: { name: true, slug: true, workspaceAddress: true, basePostcode: true, workspaceSector: true, howToFindMe: true },
      },
      events: PROGRESS_EVENTS,
    },
  });

  const urgency = (status: string) => (status === "COMPLETED" ? 0 : status === "CONFIRMED" ? 2 : 1);
  return bookings
    .sort((a, b) => urgency(a.status) - urgency(b.status))
    .map((booking): ActiveAppointment => {
      const flow = flowOf(booking.serviceLocation);
      const stage = journeyStage(booking, booking.events);
      const copy = stageCopy(flow, stage, "CUSTOMER");
      const finished = booking.status === "COMPLETED";
      const paymentProblem = PAYMENT_NOT_IN_PLACE.includes(booking.paymentStatus);
      const vendorName = booking.provider?.name ?? "your vendor";
      const end = new Date(booking.appointmentStartAt.getTime() + booking.serviceDurationMinutes * 60_000);

      return {
        id: booking.id,
        underWay: booking.status !== "CONFIRMED",
        headline: copy?.headline ?? "Your appointment",
        detail: finished ? "Happy with it? Give your vendor your PIN." : (copy?.detail ?? ""),
        flowLabel: FLOW_LABELS[flow].CUSTOMER,
        vendorName,
        vendorSlug: booking.provider?.slug ?? null,
        pin: finished ? booking.completionPin : null,
        pinIssuedAt: finished ? (booking.completionPinIssuedAt?.toISOString() ?? null) : null,
        autoReleaseLabel: finished ? formatCustomerDayTime(autoReleaseAt(booking)) : null,
        reportByLabel: canDisputeService(booking, now) ? formatCustomerDayTime(serviceDisputeClosesAt(booking)) : null,
        dayLabel: formatCustomerDayTime(booking.appointmentStartAt).split(",")[0],
        timeLabel: `${formatCustomerTime(booking.appointmentStartAt)} – ${formatCustomerTime(end)}`,
        durationLabel: formatDuration(booking.serviceDurationMinutes),
        services: booking.items.map((item) => item.name),
        totalLabel: formatMoney(booking.totalInvoicePriceMinor + booking.tipMinor - booking.discountMinor),
        notes: booking.notes,
        place: placeFor(booking, paymentProblem),
        actions: clientActions(booking, stage, now),
        canMessage: messagingOpen(booking, now),
        paymentProblem,
      };
    });
}

/** Where it happens. The vendor's street address needs the payment in place, as on the booking page. */
function placeFor(
  booking: {
    serviceLocation: string;
    addressLine: string;
    provider: { workspaceAddress: string; basePostcode: string; workspaceSector: string; howToFindMe: string } | null;
  },
  paymentProblem: boolean,
): ActiveAppointment["place"] {
  if (flowOf(booking.serviceLocation) === "HOME") {
    return booking.addressLine
      ? { label: "Your vendor comes to", line: booking.addressLine, directions: "", map: false }
      : null;
  }
  const provider = booking.provider;
  if (!provider) return null;
  const street = [provider.workspaceAddress, provider.basePostcode].filter(Boolean).join(", ");
  if (paymentProblem || !street) {
    return provider.workspaceSector
      ? { label: "Where to go", line: provider.workspaceSector, directions: "", map: false }
      : null;
  }
  return { label: "Where to go", line: street, directions: provider.howToFindMe, map: true };
}
