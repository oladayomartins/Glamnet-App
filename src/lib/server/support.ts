import { z } from "zod";
import { prisma } from "./prisma";
import { sendEmail } from "./email";
import { AdminError, audit } from "./admin/core";
import { bookingNoticeEmail, supportReplyEmail } from "@/lib/email/templates";
import { LEGAL } from "@/lib/legal";
import { siteUrl } from "@/lib/site";
import { hitRateLimits } from "./rate-limit";
import { resolveBookingRef } from "./booking-reference";
import { bookingReference } from "@/lib/domain/booking-reference";
import { SUPPORT_LIMITS } from "@/lib/domain/rate-limit";
import {
  ENQUIRER_ROLES,
  categoriesFor,
  categoryByValue,
  enquiryReference,
  type EnquirerRole,
} from "@/lib/domain/support-enquiry";

/** Enquiries one email address may send in an hour, to keep the inbox usable. */
const HOURLY_LIMIT = 5;

export const enquirySchema = z.object({
  role: z.enum(ENQUIRER_ROLES.map((role) => role.value) as [EnquirerRole, ...EnquirerRole[]]),
  category: z.string().min(1).max(40),
  topic: z.string().min(1).max(120),
  bookingRef: z.string().trim().max(60).optional().default(""),
  name: z.string().trim().min(2, "Tell us your name.").max(120),
  email: z.string().trim().email("Enter a valid email address.").max(200),
  message: z.string().trim().min(10, "Tell us a little more (10 characters or more).").max(5_000),
  /** Honeypot: a field people never see. Anything in it is a bot. */
  website: z.string().max(0).optional().default(""),
});

export type EnquiryInput = z.input<typeof enquirySchema>;

export type EnquiryResult =
  | { ok: true; reference: string }
  | { ok: false; status: number; message: string; retryAfterSeconds?: number };

/**
 * Take a support enquiry from the contact form: check it, keep it (so
 * nothing is lost if email fails), email it to the support inbox with the
 * sender as reply-to, and send the sender a copy with their reference.
 */
export async function submitEnquiry(
  raw: unknown,
  appUserId: string | null,
  /** Who sent it, from visitorId(): limits one sender however many addresses they type. */
  visitor: string | null = null,
): Promise<EnquiryResult> {
  const input = enquirySchema.parse(raw);

  const category = categoryByValue(input.category);
  if (!category || !categoriesFor(input.role).includes(category) || !category.topics.includes(input.topic)) {
    return { ok: false, status: 422, message: "Choose what your enquiry is about from the lists." };
  }

  // Each enquiry stores a row and sends up to two emails, one of them to
  // whatever address was typed, so limit the sender and everyone together as
  // well as the address: a script rotating addresses still hits the first, a
  // flood from many IPs the second.
  const limited = await hitRateLimits([
    ...(visitor
      ? [
        { key: `support:ip:${visitor}`, rule: SUPPORT_LIMITS.perVisitorHour },
        { key: `support:ip-day:${visitor}`, rule: SUPPORT_LIMITS.perVisitorDay },
      ]
      : []),
    { key: "support:all", rule: SUPPORT_LIMITS.everyoneHour },
  ]);
  if (!limited.allowed) {
    return {
      ok: false,
      status: 429,
      retryAfterSeconds: limited.retryAfterSeconds,
      message: `We've had a lot of messages from here in a short time, so please try again later. For anything urgent, email ${LEGAL.contactEmail}.`,
    };
  }

  const since = new Date(Date.now() - 60 * 60 * 1_000);
  const recent = await prisma.supportEnquiry.count({
    where: { email: { equals: input.email, mode: "insensitive" }, createdAt: { gte: since } },
  });
  if (recent >= HOURLY_LIMIT) {
    return {
      ok: false,
      status: 429,
      message: `You've sent a few messages already — we'll reply to those. For anything urgent, email ${LEGAL.contactEmail}.`,
    };
  }

  // What the sender typed is free text: match it to a real booking here, so
  // the inbox links only bookings that exist and the team sees which one.
  const bookingRef = category.askBooking ? input.bookingRef : "";
  const bookingId = bookingRef ? await resolveBookingRef(bookingRef, { email: input.email, appUserId }) : null;

  // A reference collision is vanishingly rare; try again rather than fail.
  let enquiry = null;
  for (let attempt = 0; attempt < 3 && !enquiry; attempt += 1) {
    try {
      enquiry = await prisma.supportEnquiry.create({
        data: {
          reference: enquiryReference(),
          role: input.role,
          category: category.value,
          topic: input.topic,
          bookingRef,
          bookingId,
          name: input.name,
          email: input.email,
          message: input.message,
          appUserId,
          urgent: category.urgent === true,
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
  }
  if (!enquiry) return { ok: false, status: 500, message: "We couldn't send that. Please try again." };

  const roleLabel = ENQUIRER_ROLES.find((role) => role.value === input.role)?.label ?? input.role;
  const facts: Array<[string, string]> = [
    ["Reference", enquiry.reference],
    ["From", `${input.name} <${input.email}>`],
    ["Who", roleLabel],
    ["About", `${category.label} — ${input.topic}`],
    ...(enquiry.bookingRef
      ? ([[
        "Booking",
        bookingId
          ? `${bookingReference(bookingId)} — ${siteUrl()}/admin/bookings/${bookingId}`
          : `${enquiry.bookingRef} (no booking matches this)`,
      ]] as Array<[string, string]>)
      : []),
  ];

  // With Web3Forms set up, the browser forwards the enquiry to the support
  // inbox itself (its free plan only takes browser submissions), so the
  // server doesn't email the team as well — one copy, not two.
  const teamEmail = web3FormsAccessKey()
    ? Promise.resolve()
    : sendEmail({
      to: LEGAL.contactEmail,
      replyTo: input.email,
      ...bookingNoticeEmail({
        subject: `${category.urgent ? "[URGENT] " : ""}${enquiry.reference} · ${category.label}: ${input.topic}`,
        heading: `${category.urgent ? "Urgent: " : ""}${category.label}`,
        name: "team",
        lead: input.message,
        facts,
        cta: { label: "Open the support inbox", url: `${siteUrl()}/admin/support` },
      }),
    });

  // Best effort: the enquiry is saved either way, and admins see it in the inbox.
  await Promise.all([
    teamEmail,
    sendEmail({
      to: input.email,
      ...bookingNoticeEmail({
        subject: `We've got your message (${enquiry.reference})`,
        heading: "Thanks — we've got your message",
        name: input.name.split(/\s+/)[0] || input.name,
        lead: `We'll reply to this email address as soon as we can, usually within one working day. Quote ${enquiry.reference} if you get in touch about this again.`,
        facts: [
          ["Reference", enquiry.reference],
          ["About", `${category.label} — ${input.topic}`],
        ],
        cta: { label: "Browse the help centre", url: `${siteUrl()}/support` },
      }),
    }),
  ]).catch((error) => console.error("[support] email failed", error));

  return { ok: true, reference: enquiry.reference };
}

/**
 * The Web3Forms access key, when the contact form forwards to it. Public by
 * design (Web3Forms keys are made for browser code), so it lives in a
 * NEXT_PUBLIC_ variable the form can read.
 */
export function web3FormsAccessKey(): string {
  return process.env.NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY?.trim() ?? "";
}

export const replySchema = z.object({
  message: z.string().trim().min(2, "Write a reply first.").max(10_000),
  /** Mark the enquiry resolved once the reply is sent. */
  resolve: z.boolean().optional().default(false),
});

export type ReplyResult = { emailed: boolean; resolved: boolean };

/**
 * An admin replies to an enquiry: email the sender (replies to that email
 * come back to the support inbox), keep the reply on the enquiry, and
 * optionally mark it resolved.
 *
 * The reply is saved even when the email can't be sent, marked as not
 * emailed, so the inbox shows it went nowhere instead of losing the text —
 * and the enquiry is only resolved if the email actually went.
 */
export async function replyToEnquiry(actorEmail: string, id: string, raw: unknown): Promise<ReplyResult> {
  const { message, resolve } = replySchema.parse(raw);
  const enquiry = await prisma.supportEnquiry.findUnique({ where: { id } });
  if (!enquiry) throw new AdminError("That enquiry no longer exists.", 404, "NOT_FOUND");

  const sent = await sendEmail({
    to: enquiry.email,
    replyTo: LEGAL.contactEmail,
    ...supportReplyEmail({
      name: enquiry.name.split(/\s+/)[0] || enquiry.name,
      reference: enquiry.reference,
      topic: enquiry.topic,
      reply: message,
      original: enquiry.message,
    }),
  });
  const emailed = sent.ok;
  const resolved = emailed && resolve && enquiry.status === "OPEN";

  await prisma.$transaction([
    prisma.supportReply.create({ data: { enquiryId: id, message, sentBy: actorEmail, emailed } }),
    ...(resolved
      ? [prisma.supportEnquiry.update({ where: { id }, data: { status: "RESOLVED", resolvedAt: new Date(), resolvedBy: actorEmail } })]
      : []),
  ]);
  await audit(actorEmail, emailed ? "support.reply" : "support.reply_failed", { type: "SupportEnquiry", id }, enquiry.reference);
  return { emailed, resolved };
}
