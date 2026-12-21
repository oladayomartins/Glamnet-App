import { prisma } from "./prisma";
import { sendEmail, sendEmails } from "./email";
import {
  bookingNoticeEmail,
  customerBookingConfirmedEmail,
  providerApprovalEmail,
  type BookingEmailFacts,
} from "@/lib/email/templates";
import { formatMoney } from "@/lib/domain/pricing";
import { siteUrl } from "@/lib/site";

/**
 * Delivery of the notifications the booking flow records.
 *
 * The `Notification` rows written inside each booking transaction are the
 * durable record — they survive, are shown in-app, and are what an audit reads.
 * This module is the *delivery* half: it turns those moments into email.
 *
 * Two rules, both deliberate:
 *
 *  - **Called after the transaction commits, never inside it.** An email send
 *    inside `prisma.$transaction` would hold a database connection open for the
 *    duration of an HTTP call to a third party, and a Resend timeout would then
 *    roll back a booking that was otherwise perfectly valid. The mail is a
 *    consequence of the commit, so it happens after it.
 *  - **Failure is swallowed here, not propagated.** Everything below resolves;
 *    `sendEmails` already degrades rather than throwing, and the queries are
 *    wrapped so a lookup failure cannot turn a successful booking into a 500.
 */

/** "Today, 18:00" / "Fri 12 Sep, 18:00", fixed to UK time. */
function formatAppointment(value: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(value);
}

function bookingUrl(path: string): string {
  return `${siteUrl()}${path}`;
}

/** Email the customer that a vendor has claimed their booking. */
export async function deliverBookingConfirmedEmail(input: {
  bookingId: string;
  customerName: string;
  customerEmail: string;
  providerName: string;
  isEmergency: boolean;
  serviceNames: string[];
  appointmentStartAt: Date;
  sector: string;
  totalInvoicePriceMinor: number;
  /** How the payment is held, if not a plain card hold. */
  paymentNote?: string;
}): Promise<void> {
  try {
    await sendEmail({
      to: input.customerEmail,
      ...customerBookingConfirmedEmail(
        input.customerName,
        input.providerName,
        {
          isEmergency: input.isEmergency,
          serviceNames: input.serviceNames,
          appointmentLabel: formatAppointment(input.appointmentStartAt),
          amountLabel: formatMoney(input.totalInvoicePriceMinor),
          sector: input.sector,
          url: bookingUrl(`/bookings/${input.bookingId}`),
        },
        input.paymentNote,
      ),
    });
  } catch (cause) {
    console.error("[notifications] confirmation email failed:", cause);
  }
}

/** Email a vendor the outcome of their application. */
export async function deliverApprovalEmail(input: {
  name: string;
  email: string;
  decision: "APPROVED" | "REJECTED" | "PENDING";
  note: string;
}): Promise<void> {
  try {
    await sendEmail({
      to: input.email,
      ...providerApprovalEmail(
        input.name,
        input.decision,
        input.note,
        bookingUrl(input.decision === "REJECTED" ? "/provider/pending" : "/provider"),
      ),
    });
  } catch (cause) {
    console.error("[notifications] approval email failed:", cause);
  }
}

/** Email one person a booking notice (card problems, dispute outcomes). */
export async function deliverBookingNotice(input: {
  to: string;
  name: string;
  bookingId: string;
  /** Where the button goes; defaults to the customer's booking page. */
  path?: string;
  subject: string;
  heading: string;
  lead: string;
  facts?: Array<[string, string]>;
  cta: string;
}): Promise<void> {
  if (!input.to) return;
  try {
    await sendEmail({
      to: input.to,
      ...bookingNoticeEmail({
        subject: input.subject,
        heading: input.heading,
        name: input.name,
        lead: input.lead,
        facts: input.facts,
        cta: { label: input.cta, url: bookingUrl(input.path ?? `/bookings/${input.bookingId}`) },
      }),
    });
  } catch (cause) {
    console.error("[notifications] booking notice failed:", cause);
  }
}

export { formatAppointment };
