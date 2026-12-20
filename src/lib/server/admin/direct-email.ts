import { z } from "zod";
import { prisma } from "../prisma";
import { sendEmail } from "../email";
import { AdminError, audit } from "./core";
import { adminMessageEmail } from "@/lib/email/templates";
import { LEGAL } from "@/lib/legal";

export const directEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email("That isn't a valid email address.").max(200),
  subject: z.string().trim().min(2, "Give the email a subject.").max(150),
  message: z.string().trim().min(2, "Write a message.").max(10_000),
});

/**
 * Email one person from the admin console: a brand-new message, not a reply.
 *
 * Only to someone GLAMNET already knows — a vendor, a client or a login — so
 * the console can't be used as an open mailer. Replies go to the support
 * inbox, and every send is in the activity log.
 */
export async function emailPerson(actorEmail: string, raw: unknown): Promise<{ emailed: boolean; reason?: string }> {
  const { email, subject, message } = directEmailSchema.parse(raw);

  const [provider, customer, login] = await Promise.all([
    prisma.provider.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, name: true } }),
    prisma.customer.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true, name: true } }),
    prisma.appUser.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } }),
  ]);
  if (!provider && !customer && !login) {
    throw new AdminError("No vendor, client or account uses that email address.", 404, "NOT_FOUND");
  }
  const fullName = provider?.name || customer?.name || "";
  const name = fullName.split(/\s+/)[0] || "there";

  const sent = await sendEmail({ to: email, replyTo: LEGAL.contactEmail, ...adminMessageEmail({ name, subject, message }) });
  const target = provider
    ? { type: "Provider", id: provider.id }
    : customer
      ? { type: "Customer", id: customer.id }
      : { type: "AppUser", id: login!.id };
  await audit(actorEmail, sent.ok ? "email.sent" : "email.failed", target, subject);
  return sent.ok ? { emailed: true } : { emailed: false, reason: sent.reason };
}
