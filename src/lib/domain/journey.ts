/**
 * An appointment, step by step, as each side follows it on the day.
 *
 * There are two flows and they never share travel steps:
 *
 *   SHOP  the default. The client goes to the vendor, so the client says when
 *         they set off and when they're there. The vendor only starts work.
 *   HOME  home service. The vendor goes to the client, so the vendor says when
 *         they set off and when they're at the door.
 *
 * The client's two steps are kept in the booking's status history, not as
 * booking statuses: they tell the vendor something, but they move no money
 * and leave the cancellation and no-show rules exactly as they were.
 */

export type Flow = "SHOP" | "HOME";
export type Viewer = "CUSTOMER" | "PROVIDER";

export const CLIENT_EN_ROUTE = "CLIENT_EN_ROUTE";
export const CLIENT_ARRIVED = "CLIENT_ARRIVED";
export const CLIENT_STEPS = [CLIENT_EN_ROUTE, CLIENT_ARRIVED] as const;
export type ClientStep = (typeof CLIENT_STEPS)[number];

export function flowOf(serviceLocation: string): Flow {
  return serviceLocation === "VENDOR_PREMISES" ? "SHOP" : "HOME";
}

export const FLOW_LABELS: Record<Flow, Record<Viewer, string>> = {
  SHOP: { CUSTOMER: "You go to your vendor", PROVIDER: "Client comes to you" },
  HOME: { CUSTOMER: "Home service: your vendor comes to you", PROVIDER: "Home service: you go to the client" },
};

interface Copy {
  /** Short, for chips and the step list. */
  label: string;
  /** The line at the top of the booking. */
  headline: string;
  detail: string;
}

const AFTER_WORK: Array<[string, Record<Viewer, Copy>]> = [
  [
    "COMPLETED",
    {
      CUSTOMER: { label: "Job completed", headline: "Job completed", detail: "Happy with it? Give your vendor the PIN on this page." },
      PROVIDER: { label: "Job completed", headline: "Job completed", detail: "Ask the client for their 4-digit PIN to get paid." },
    },
  ],
  [
    "PAYMENT_RELEASED",
    {
      CUSTOMER: { label: "Payment released", headline: "All done", detail: "Your vendor has been paid. Leave a review if you'd like to." },
      PROVIDER: { label: "Payment released", headline: "All done", detail: "The payment has been released to you." },
    },
  ],
  [
    "REVIEWED",
    {
      CUSTOMER: { label: "Reviewed", headline: "All done", detail: "Thanks for your review." },
      PROVIDER: { label: "Reviewed", headline: "All done", detail: "The client has left you a review." },
    },
  ],
];

const IN_PROGRESS: [string, Record<Viewer, Copy>] = [
  "IN_PROGRESS",
  {
    CUSTOMER: { label: "Appointment in progress", headline: "Appointment in progress", detail: "Your vendor has started." },
    PROVIDER: { label: "Appointment in progress", headline: "Appointment in progress", detail: "Finish the job, then take your three photos." },
  },
];

const FLOWS: Record<Flow, Array<[string, Record<Viewer, Copy>]>> = {
  SHOP: [
    [
      "CONFIRMED",
      {
        CUSTOMER: { label: "Confirmed", headline: "You're booked", detail: "Let your vendor know when you set off." },
        PROVIDER: { label: "Confirmed", headline: "Booking confirmed", detail: "We'll tell you when the client sets off and when they arrive." },
      },
    ],
    [
      CLIENT_EN_ROUTE,
      {
        CUSTOMER: { label: "You're on your way", headline: "You're on your way", detail: "Your vendor knows you're coming." },
        PROVIDER: { label: "Client on the way", headline: "Your client is on the way", detail: "We'll tell you when they arrive." },
      },
    ],
    [
      CLIENT_ARRIVED,
      {
        CUSTOMER: { label: "You've arrived", headline: "You've arrived", detail: "Your vendor knows you're here and will start shortly." },
        PROVIDER: { label: "Client has arrived", headline: "Your client has arrived", detail: "Begin work when you're ready." },
      },
    ],
    IN_PROGRESS,
    ...AFTER_WORK,
  ],
  HOME: [
    [
      "CONFIRMED",
      {
        CUSTOMER: { label: "Confirmed", headline: "You're booked", detail: "Your vendor comes to you. We'll tell you when they set off." },
        PROVIDER: { label: "Confirmed", headline: "Booking confirmed", detail: "Unlock the client's address when you're about to set off." },
      },
    ],
    [
      "ADDRESS_UNLOCKED",
      {
        CUSTOMER: { label: "Vendor getting ready", headline: "Your vendor is getting ready", detail: "They have your address and will set off soon." },
        PROVIDER: { label: "Address unlocked", headline: "Ready to set off", detail: "Tell the client when you leave." },
      },
    ],
    [
      "PROVIDER_EN_ROUTE",
      {
        CUSTOMER: { label: "Vendor on the way", headline: "Your vendor is on the way", detail: "They're travelling to your address now." },
        PROVIDER: { label: "You're on your way", headline: "You're on your way", detail: "The client knows you're coming." },
      },
    ],
    [
      "ARRIVED",
      {
        CUSTOMER: { label: "Vendor has arrived", headline: "Your vendor has arrived", detail: "They're at your door." },
        PROVIDER: { label: "You've arrived", headline: "You've arrived", detail: "The client knows you're at the door." },
      },
    ],
    IN_PROGRESS,
    ...AFTER_WORK,
  ],
};

export function stageCopy(flow: Flow, stage: string, viewer: Viewer): Copy | null {
  // Older bookings may sit on a step their flow no longer has.
  const all = [...FLOWS[flow], ...FLOWS[flow === "SHOP" ? "HOME" : "SHOP"]];
  return all.find(([key]) => key === stage)?.[1][viewer] ?? null;
}

export interface HistoryEvent {
  fromStatus: string | null;
  toStatus: string;
  note: string;
  createdAt: Date;
}

/** What to load of the history to know the client's progress (all of it works too). */
export const PROGRESS_EVENTS = {
  where: { OR: [{ toStatus: { in: [...CLIENT_STEPS] as string[] } }, { note: { startsWith: "Moved from " } }] },
  orderBy: { createdAt: "asc" as const },
  select: { fromStatus: true, toStatus: true, note: true, createdAt: true },
};

/** When the client set off and arrived. Oldest event first. */
export function clientProgress(events: HistoryEvent[]): { enRouteAt: Date | null; arrivedAt: Date | null } {
  let enRouteAt: Date | null = null;
  let arrivedAt: Date | null = null;
  for (const event of events) {
    // Moved to another time or vendor: whatever they said was about the old one.
    if (event.fromStatus === event.toStatus && event.note.startsWith("Moved from ")) enRouteAt = arrivedAt = null;
    else if (event.toStatus === CLIENT_EN_ROUTE) enRouteAt = event.createdAt;
    else if (event.toStatus === CLIENT_ARRIVED) arrivedAt = event.createdAt;
  }
  return { enRouteAt, arrivedAt };
}

/** The booking's status, or how far the client has got on the way to it. */
export function journeyStage(booking: { status: string; serviceLocation: string }, events: HistoryEvent[]): string {
  if (booking.status !== "CONFIRMED" || flowOf(booking.serviceLocation) !== "SHOP") return booking.status;
  const { enRouteAt, arrivedAt } = clientProgress(events);
  return arrivedAt ? CLIENT_ARRIVED : enRouteAt ? CLIENT_EN_ROUTE : booking.status;
}

export interface JourneyStep {
  stage: string;
  label: string;
  at: Date | null;
  state: "DONE" | "CURRENT" | "TODO";
}

/** Every step of this booking's own flow, with the time each was reached. */
export function journeySteps(
  booking: { status: string; serviceLocation: string },
  events: HistoryEvent[],
  viewer: Viewer,
): JourneyStep[] {
  const flow = flowOf(booking.serviceLocation);
  const stage = journeyStage(booking, events);
  const client = clientProgress(events);
  const reachedAt = (key: string) => {
    if (key === CLIENT_EN_ROUTE) return client.enRouteAt;
    const at = events.findLast((event) => event.toStatus === key && event.fromStatus !== key)?.createdAt ?? null;
    // The vendor starting work is itself the record that the client was there.
    if (key === CLIENT_ARRIVED) {
      return client.arrivedAt ?? events.findLast((event) => event.toStatus === "IN_PROGRESS")?.createdAt ?? null;
    }
    return at;
  };
  const steps = FLOWS[flow];
  const current = steps.findIndex(([key]) => key === stage);
  // Paid is the end: every step is ticked, none is still going on.
  const over = stage === "PAYMENT_RELEASED" || stage === "REVIEWED";
  return steps
    .map(([key, copy], index): JourneyStep => {
      const at = reachedAt(key);
      const done = current >= 0 ? index < current : at !== null;
      return {
        stage: key,
        label: copy[viewer].label,
        at: index <= current || done ? at : null,
        state: index === current ? (over ? "DONE" : "CURRENT") : done ? "DONE" : "TODO",
      };
    })
    // Reviews are optional, so an unwritten one isn't a step left to do.
    .filter((step) => !(step.stage === "REVIEWED" && step.state === "TODO"))
    // A client who never said they'd set off: don't claim they did.
    .filter((step) => !(step.stage === CLIENT_EN_ROUTE && step.state === "DONE" && !step.at));
}

/** How long before the start a client can say they're on their way. */
export const JOURNEY_OPENS_HOURS = 4;

export function journeyOpensAt(appointmentStartAt: Date): Date {
  return new Date(appointmentStartAt.getTime() - JOURNEY_OPENS_HOURS * 60 * 60_000);
}

/** Why the client can't say they're on their way or here, or null if they can. */
export function clientStepBlocker(
  booking: {
    status: string;
    paymentStatus: string;
    serviceLocation: string;
    appointmentStartAt: Date;
    reservedUntilAt: Date;
  },
  now = new Date(),
): string | null {
  if (flowOf(booking.serviceLocation) !== "SHOP") return "Your vendor is coming to you, so there's nothing to tell them.";
  if (booking.status !== "CONFIRMED") return "This appointment has already moved on.";
  if (booking.paymentStatus !== "AUTHORISED" && booking.paymentStatus !== "CARD_SAVED") {
    return "Your payment needs to be in place first.";
  }
  if (now < journeyOpensAt(booking.appointmentStartAt)) {
    return `You can do this from ${JOURNEY_OPENS_HOURS} hours before your appointment.`;
  }
  if (now > booking.reservedUntilAt) return "This appointment's time has passed.";
  return null;
}

/** What the client can tell the vendor now: nothing once they're there. */
export function clientActions(
  booking: Parameters<typeof clientStepBlocker>[0],
  stage: string,
  now = new Date(),
): ClientStep[] {
  if (clientStepBlocker(booking, now) || stage === CLIENT_ARRIVED) return [];
  return stage === CLIENT_EN_ROUTE ? [CLIENT_ARRIVED] : [CLIENT_EN_ROUTE, CLIENT_ARRIVED];
}

/** Whether the day's steps are happening now, so screens should follow closely. */
export function isLive(booking: { status: string; appointmentStartAt: Date }, now = new Date()): boolean {
  if (["ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE", "ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(booking.status)) return true;
  return booking.status === "CONFIRMED" && now >= journeyOpensAt(booking.appointmentStartAt);
}

/** Changes whenever anything on the booking's page would. */
export function liveVersion(booking: {
  status: string;
  paymentStatus: string;
  rescheduleStartAt: Date | null;
  eventCount: number;
}): string {
  return [booking.status, booking.paymentStatus, booking.rescheduleStartAt?.getTime() ?? 0, booking.eventCount].join(".");
}

/** What the client is told as the vendor moves the job on. */
export function customerNotice(to: string, serviceLocation: string): { title: string; body: string } | null {
  if (to === "IN_PROGRESS") {
    return { title: "Appointment in progress", body: "Your vendor has started your appointment." };
  }
  if (flowOf(serviceLocation) !== "HOME") return null;
  if (to === "PROVIDER_EN_ROUTE") return { title: "Your vendor is on the way", body: "They've set off and are travelling to you now." };
  if (to === "ARRIVED") return { title: "Your vendor has arrived", body: "They're at your door." };
  return null;
}
