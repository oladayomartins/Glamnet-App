import { prisma } from "./prisma";
import { addDays, startOfLocalDay, startOfWeek } from "@/lib/domain/availability";
import { NOT_HELD_CHECKOUT, vendorPaymentState } from "@/lib/domain/booking-payment";
import { CALENDAR_HOLDING_STATUSES } from "./schedules";

/**
 * The three figures a vendor checks before anything else (§P-01). An unpaid
 * checkout is in none of them; a booking whose card has since failed still
 * counts as a job, but not towards earnings.
 */
export interface ProviderToday {
  isAcceptingWork: boolean;
  /** The next job that has not started yet, or null. */
  nextJob: {
    bookingId: string;
    bookingType: string;
    startAt: string;
    customerName: string;
    sector: string;
    services: string[];
    /** The client's card failed and is being sorted out. */
    paymentProblem: boolean;
  } | null;
  /** Earnings from today's jobs, in pence. */
  todayEarningsMinor: number;
  todayJobCount: number;
  /** Earnings from this week's jobs (Monday to Sunday), in pence. */
  weekEarningsMinor: number;
  weekJobCount: number;
  /** Booked jobs from now on, today's still to come included. */
  upcomingJobCount: number;
}

export async function getProviderToday(
  providerId: string,
  now = new Date(),
): Promise<ProviderToday | null> {
  const dayStart = startOfLocalDay(now);
  const dayEnd = addDays(dayStart, 1);
  // Weeks start on Monday, as a UK diary does.
  const weekStart = startOfWeek(dayStart);
  const weekEnd = addDays(weekStart, 7);

  const [provider, weeksJobs, nextJob, upcomingJobCount] = await Promise.all([
    prisma.provider.findUnique({
      where: { id: providerId },
      select: { isAcceptingWork: true },
    }),
    prisma.booking.findMany({
      where: {
        providerId,
        status: { in: [...CALENDAR_HOLDING_STATUSES] },
        ...NOT_HELD_CHECKOUT,
        appointmentStartAt: { gte: weekStart, lt: weekEnd },
      },
      select: { providerEarningsMinor: true, appointmentStartAt: true, status: true, paymentStatus: true },
    }),
    prisma.booking.findFirst({
      where: {
        providerId,
        status: { in: [...CALENDAR_HOLDING_STATUSES] },
        ...NOT_HELD_CHECKOUT,
        appointmentStartAt: { gte: now },
      },
      orderBy: { appointmentStartAt: "asc" },
      select: {
        id: true,
        bookingType: true,
        appointmentStartAt: true,
        sector: true,
        status: true,
        paymentStatus: true,
        customer: { select: { name: true } },
        items: { select: { name: true } },
      },
    }),
    prisma.booking.count({
      where: {
        providerId,
        status: { in: [...CALENDAR_HOLDING_STATUSES] },
        ...NOT_HELD_CHECKOUT,
        appointmentStartAt: { gte: now },
      },
    }),
  ]);

  if (!provider) return null;

  const earnings = (jobs: typeof weeksJobs) =>
    jobs.reduce((total, job) => total + (vendorPaymentState(job) === "OK" ? job.providerEarningsMinor : 0), 0);
  const todaysJobs = weeksJobs.filter(
    (job) => job.appointmentStartAt >= dayStart && job.appointmentStartAt < dayEnd,
  );

  return {
    isAcceptingWork: provider.isAcceptingWork,
    nextJob: nextJob
      ? {
          bookingId: nextJob.id,
          bookingType: nextJob.bookingType,
          startAt: nextJob.appointmentStartAt.toISOString(),
          customerName: nextJob.customer.name,
          sector: nextJob.sector,
          services: nextJob.items.map((item) => item.name),
          paymentProblem: vendorPaymentState(nextJob) === "PROBLEM",
        }
      : null,
    todayEarningsMinor: earnings(todaysJobs),
    todayJobCount: todaysJobs.length,
    weekEarningsMinor: earnings(weeksJobs),
    weekJobCount: weeksJobs.length,
    upcomingJobCount,
  };
}
