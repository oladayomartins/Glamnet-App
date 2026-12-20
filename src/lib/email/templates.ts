/**
 * Transactional email bodies.
 *
 * Pure functions: no Resend import, no environment access, no I/O. That keeps
 * them unit-testable and keeps the delivery concern (src/lib/server/email.ts)
 * separate from what the message says.
 *
 * Two rules from the brand guide are load-bearing here and cannot be expressed
 * with the app's CSS tokens, because email clients do not support `oklch()`,
 * custom properties, or external stylesheets:
 *
 *  - every colour is an inline sRGB hex, converted from the same `--glam-*`
 *    tokens in globals.css, so an email and the app agree on the brand;
 *  - red (#D0342C, from --glam-emergency) is reserved for the EMERGENCY tag.
 *    It never appears on a normal booking, which is the whole point of the
 *    tag: spec §11 requires the classification to read identically in every
 *    channel, so a customer or vendor can tell the two apart at a glance.
 */

const INK = "#2A2A31";
const INK_MUTED = "#6B6B75";
const CANVAS = "#FAFAF7";
const SURFACE = "#FFFFFF";
const BORDER = "#E3E1DD";
const ROSE = "#A45950"; // --glam-rose-600
const ROSE_DEEP = "#723B31"; // --glam-rose-700
const CHAMPAGNE = "#E3CFA1"; // --glam-champagne-500
const METAL_INK = "#180F0D";
const EMERGENCY = "#D0342C"; // --glam-emergency
const ON_BRAND = "#FDFCF8";

/**
 * The lockup, served trimmed and at 2× from ImageKit. An absolute URL, since a
 * mail client cannot reach the app's /public folder by a relative path; the
 * alt text keeps the brand name legible when images are blocked.
 */
const LOGO_URL = "https://ik.imagekit.io/glamnetapp/Glamnetapp%20logo?tr=t-true,w-360";

export interface EmailBody {
  subject: string;
  html: string;
  text: string;
  /** Extra headers, e.g. List-Unsubscribe on marketing email. */
  headers?: Record<string, string>;
}

/** Minimal HTML escape — every interpolated value below is user-supplied. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The shared shell: obsidian masthead, white card, muted footer.
 *
 * Table-based on purpose. Outlook renders `<div>` layouts unpredictably and
 * these messages carry booking money, so structure beats elegance.
 */
function shell(options: {
  preheader: string;
  tag?: { label: string; color: string };
  heading: string;
  body: string;
  cta?: { label: string; url: string };
  footerNote?: string;
  /** Marketing email only: a visible way to opt out, in every message. */
  unsubscribeUrl?: string;
}): string {
  const { preheader, tag, heading, body, cta, footerNote, unsubscribeUrl } = options;
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${CANVAS};color:${INK};font-family:Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CANVAS};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${SURFACE};border:1px solid ${BORDER};border-radius:18px;overflow:hidden;">
  <tr><td style="background:${METAL_INK};padding:20px 28px;">
    <img src="${LOGO_URL}" width="180" height="32" alt="GLAMNET" style="display:block;border:0;height:32px;width:180px;font-size:17px;font-weight:700;letter-spacing:0.22em;color:${CHAMPAGNE};">
  </td></tr>
  <tr><td style="padding:28px;">
    ${
      tag
        ? `<p style="margin:0 0 14px;"><span style="display:inline-block;padding:5px 13px;border-radius:999px;background:${tag.color};color:${ON_BRAND};font-size:11px;font-weight:700;letter-spacing:0.12em;">${escapeHtml(tag.label)}</span></p>`
        : ""
    }
    <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:${INK};">${escapeHtml(heading)}</h1>
    ${body}
    ${
      cta
        ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 4px;"><tr><td style="border-radius:999px;background:${ROSE};"><a href="${escapeHtml(cta.url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:${ON_BRAND};text-decoration:none;">${escapeHtml(cta.label)}</a></td></tr></table>`
        : ""
    }
  </td></tr>
  <tr><td style="padding:18px 28px;border-top:1px solid ${BORDER};background:${CANVAS};">
    <p style="margin:0;font-size:12px;line-height:1.6;color:${INK_MUTED};">${escapeHtml(footerNote ?? "You are receiving this because of activity on your GLAMNET account.")}${
      unsubscribeUrl
        ? ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${INK_MUTED};text-decoration:underline;">Unsubscribe</a>`
        : ""
    }</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(text)}</p>`;
}

/** A label/value list — the booking facts, in the order they matter. */
function factList(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px solid ${BORDER};border-radius:12px;">${rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 14px;font-size:13px;color:${INK_MUTED};${index ? `border-top:1px solid ${BORDER};` : ""}">${escapeHtml(label)}</td><td align="right" style="padding:10px 14px;font-size:14px;font-weight:600;color:${INK};${index ? `border-top:1px solid ${BORDER};` : ""}">${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>`;
}

function textBlock(lines: Array<string | null>): string {
  return lines.filter((line) => line !== null).join("\n");
}

export interface BookingEmailFacts {
  isEmergency: boolean;
  serviceNames: string[];
  /** Already formatted for display, e.g. "Fri 12 Sep, 14:00". */
  appointmentLabel: string;
  /** Already formatted for display, e.g. "£125.50". */
  amountLabel: string;
  sector: string;
  url: string;
}

/**
 * Vendor broadcast — the message that wins or loses the job.
 *
 * The EMERGENCY variant leads with the deadline because that is the only
 * decision the vendor is making in the ten-minute acceptance window.
 */
export function providerBroadcastEmail(
  providerName: string,
  facts: BookingEmailFacts,
): EmailBody {
  const subject = facts.isEmergency
    ? `EMERGENCY BOOKING REQUEST — ${facts.appointmentLabel}`
    : `New booking request — ${facts.appointmentLabel}`;

  const html = shell({
    preheader: `${facts.serviceNames.join(", ")} in ${facts.sector}, ${facts.appointmentLabel}.`,
    tag: facts.isEmergency
      ? { label: "EMERGENCY", color: EMERGENCY }
      : { label: "NEW REQUEST", color: ROSE_DEEP },
    heading: facts.isEmergency
      ? `Emergency request, ${facts.appointmentLabel}`
      : `New request, ${facts.appointmentLabel}`,
    body:
      paragraph(`Hi ${providerName},`) +
      paragraph(
        facts.isEmergency
          ? "A customer needs this at short notice. First vendor to accept takes the job."
          : "You are one of the vendors this request went out to. First to accept takes the job.",
      ) +
      factList([
        ["Service", facts.serviceNames.join(", ")],
        ["When", facts.appointmentLabel],
        ["Area", facts.sector],
        ["You earn", facts.amountLabel],
      ]),
    cta: { label: "View the request", url: facts.url },
    footerNote:
      "Requests are offered to several vendors at once and close as soon as one accepts.",
  });

  const text = textBlock([
    facts.isEmergency ? "EMERGENCY BOOKING REQUEST" : "New booking request",
    "",
    `Hi ${providerName},`,
    facts.isEmergency
      ? "A customer needs this at short notice. First vendor to accept takes the job."
      : "You are one of the vendors this request went out to. First to accept takes the job.",
    "",
    `Service: ${facts.serviceNames.join(", ")}`,
    `When: ${facts.appointmentLabel}`,
    `Area: ${facts.sector}`,
    `You earn: ${facts.amountLabel}`,
    "",
    facts.url,
  ]);

  return { subject, html, text };
}

/** Customer confirmation — sent the moment a vendor claims the booking. */
export function customerBookingConfirmedEmail(
  customerName: string,
  providerName: string,
  facts: BookingEmailFacts,
): EmailBody {
  const subject = facts.isEmergency
    ? `EMERGENCY BOOKING confirmed — ${facts.appointmentLabel}`
    : `Your booking is confirmed — ${facts.appointmentLabel}`;

  const html = shell({
    preheader: `${providerName} is confirmed for ${facts.appointmentLabel}.`,
    tag: facts.isEmergency
      ? { label: "EMERGENCY", color: EMERGENCY }
      : { label: "CONFIRMED", color: ROSE_DEEP },
    heading: `${providerName} has accepted your booking`,
    body:
      paragraph(`Hi ${customerName},`) +
      paragraph(
        "Your request has been picked up. You will get the exact arrival details closer to the time.",
      ) +
      factList([
        ["Service", facts.serviceNames.join(", ")],
        ["When", facts.appointmentLabel],
        ["Provider", providerName],
        ["Total", facts.amountLabel],
      ]),
    cta: { label: "View your booking", url: facts.url },
  });

  const text = textBlock([
    facts.isEmergency
      ? "EMERGENCY BOOKING confirmed"
      : "Your booking is confirmed",
    "",
    `Hi ${customerName},`,
    `${providerName} has accepted your booking.`,
    "",
    `Service: ${facts.serviceNames.join(", ")}`,
    `When: ${facts.appointmentLabel}`,
    `Total: ${facts.amountLabel}`,
    "",
    facts.url,
  ]);

  return { subject, html, text };
}

/**
 * Vendor vetting decision.
 *
 * A rejection is not an error state, so it gets no red: the brand guide keeps
 * red for EMERGENCY, and dressing a rejection in it would both break that rule
 * and read far harsher than intended.
 */
export function providerApprovalEmail(
  providerName: string,
  decision: "APPROVED" | "REJECTED" | "PENDING",
  note: string,
  url: string,
): EmailBody {
  const copy = {
    APPROVED: {
      subject: "You're verified on GLAMNET",
      heading: "You're verified",
      lead: "We've checked your insurance, licence or certificate and you've earned the Verified badge. Clients see it on your storefront, you'll receive urgent requests in your area, and you can offer licensed treatments your insurance covers.",
      tag: "VERIFIED",
      cta: "Open your dashboard",
    },
    REJECTED: {
      subject: "An update on your GLAMNET application",
      heading: "We can't approve your application yet",
      lead: "We've reviewed your storefront and can't approve it at this stage, so it has been taken offline. You are welcome to get in touch if anything has changed.",
      tag: "APPLICATION UPDATE",
      cta: "View your application",
    },
    PENDING: {
      subject: "Your GLAMNET verification is under review",
      heading: "Your verification is back under review",
      lead: "Your Verified badge has been paused while we review your documents again. Your storefront stays live and bookable in the meantime.",
      tag: "UNDER REVIEW",
      cta: "View your application",
    },
  }[decision];

  const html = shell({
    preheader: copy.lead,
    tag: { label: copy.tag, color: ROSE_DEEP },
    heading: copy.heading,
    body:
      paragraph(`Hi ${providerName},`) +
      paragraph(copy.lead) +
      (note ? factList([["Note from the team", note]]) : ""),
    cta: { label: copy.cta, url },
  });

  const text = textBlock([
    copy.heading,
    "",
    `Hi ${providerName},`,
    copy.lead,
    note ? `\nNote from the team: ${note}` : null,
    "",
    url,
  ]);

  return { subject: copy.subject, html, text };
}

/** A marketing campaign email, written by an admin in the console. */
export function campaignEmail(input: {
  title: string;
  message: string;
  cta?: { label: string; url: string };
  /** The recipient's own opt-out link (visible). */
  unsubscribeUrl: string;
  /** Where mail apps' one-click unsubscribe posts (RFC 8058). */
  oneClickUrl: string;
}): EmailBody {
  const paragraphs = input.message.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  const html = shell({
    preheader: paragraphs[0] ?? input.title,
    heading: input.title,
    body: paragraphs.map(paragraph).join(""),
    cta: input.cta,
    footerNote: "You are receiving this because you have a GLAMNET account. Don't want news and offers?",
    unsubscribeUrl: input.unsubscribeUrl,
  });
  const text = textBlock([
    input.title,
    "",
    ...paragraphs.flatMap((block) => [block, ""]),
    input.cta ? `${input.cta.label}: ${input.cta.url}` : null,
    "",
    `Unsubscribe from GLAMNET news and offers: ${input.unsubscribeUrl}`,
  ]);
  return {
    subject: input.title,
    html,
    text,
    // Lets Gmail, Yahoo and Apple Mail show their own "Unsubscribe" button,
    // which Gmail and Yahoo require of bulk senders.
    headers: {
      "List-Unsubscribe": `<${input.oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/**
 * A plain booking notice — a card that needs attention, a dispute ruling, a
 * booking that couldn't go ahead. One template so every payment message reads
 * the same way.
 */
export function bookingNoticeEmail(input: {
  subject: string;
  heading: string;
  name: string;
  lead: string;
  facts?: Array<[string, string]>;
  cta: { label: string; url: string };
}): EmailBody {
  const html = shell({
    preheader: input.lead,
    heading: input.heading,
    body:
      paragraph(`Hi ${input.name},`) +
      paragraph(input.lead) +
      (input.facts && input.facts.length > 0 ? factList(input.facts) : ""),
    cta: input.cta,
  });
  const text = textBlock([
    input.heading,
    "",
    `Hi ${input.name},`,
    input.lead,
    ...(input.facts ?? []).map(([label, value]) => `${label}: ${value}`),
    "",
    `${input.cta.label}: ${input.cta.url}`,
  ]);
  return { subject: input.subject, html, text };
}

/**
 * An admin's reply to a support enquiry. Written by a person, so it keeps
 * their paragraphs and line breaks, and quotes what the sender asked so the
 * thread makes sense on its own. Replying to it reaches the support inbox.
 */
export function supportReplyEmail(input: {
  name: string;
  reference: string;
  topic: string;
  reply: string;
  original: string;
}): EmailBody {
  const paragraphs = input.reply
    .trim()
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const html = shell({
    preheader: input.reply.trim().slice(0, 140),
    heading: `About your message (${input.reference})`,
    body:
      paragraph(`Hi ${input.name},`) +
      paragraphs
        .map(
          (block) =>
            `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`,
        )
        .join("") +
      `<div style="margin:22px 0 4px;padding:12px 14px;border-left:3px solid ${BORDER};font-size:13px;line-height:1.6;color:${INK_MUTED};"><strong>You wrote</strong> · ${escapeHtml(input.topic)}<br>${escapeHtml(input.original.trim()).replace(/\n/g, "<br>")}</div>`,
    footerNote: `Reply to this email to carry on the conversation. Your reference is ${input.reference}.`,
  });
  const text = textBlock([
    `Hi ${input.name},`,
    "",
    input.reply.trim(),
    "",
    `— You wrote (${input.topic}):`,
    ...input.original.trim().split("\n").map((line) => `> ${line}`),
    "",
    `Reply to this email to carry on the conversation. Your reference is ${input.reference}.`,
  ]);
  return { subject: `Re: ${input.reference} · ${input.topic}`, html, text };
}

/**
 * A new message from the GLAMNET team to one person — a vendor or a client —
 * written in the admin console rather than as a reply to something they
 * sent. Keeps the admin's paragraphs; replying reaches the support inbox.
 */
export function adminMessageEmail(input: { name: string; subject: string; message: string }): EmailBody {
  const paragraphs = input.message
    .trim()
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const html = shell({
    preheader: input.message.trim().slice(0, 140),
    heading: input.subject.trim(),
    body:
      paragraph(`Hi ${input.name},`) +
      paragraphs
        .map(
          (block) =>
            `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`,
        )
        .join("") +
      paragraph("— The GLAMNET team"),
    footerNote: "Reply to this email and it reaches the GLAMNET team.",
  });
  const text = textBlock([
    `Hi ${input.name},`,
    "",
    input.message.trim(),
    "",
    "— The GLAMNET team",
    "",
    "Reply to this email and it reaches the GLAMNET team.",
  ]);
  return { subject: input.subject.trim(), html, text };
}

/**
 * Nudge to a vendor who hasn't finished setting up: their percentage, what's
 * left, and — the strongest reason to finish — any earnings held for them.
 */
export function vendorSetupReminderEmail(input: {
  name: string;
  percent: number;
  live: boolean;
  /** Labels of the unfinished steps, basics first. */
  missing: string[];
  /** Already formatted, e.g. "£84.00"; null when nothing is held. */
  heldLabel: string | null;
  url: string;
}): EmailBody {
  const left = input.missing.length;
  const subject = input.heldLabel
    ? `${input.heldLabel} is waiting for you — finish setting up GLAMNET`
    : input.live
      ? `Your GLAMNET storefront is ${input.percent}% set up`
      : `You're ${input.percent}% of the way to going live on GLAMNET`;
  const lead = input.live
    ? `Your storefront is live and ${input.percent}% set up. Finish the ${left === 1 ? "last step" : `last ${left} steps`} to earn your Portfolio checked badge — 4 photos of your own work, your Instagram or TikTok, and your bank linked. Clients book with more confidence when they can see your work.`
    : `Your storefront is ${input.percent}% set up but not live yet. Finish the steps below and you're listed straight away, so clients can find and book you.`;
  const held = input.heldLabel
    ? `You've already earned ${input.heldLabel}. We're keeping it safe and pay it to your bank as soon as you link it.`
    : null;

  const steps = `<ul style="margin:6px 0 4px;padding-left:20px;font-size:15px;line-height:1.7;color:${INK};">${input.missing
    .map((label) => `<li>${escapeHtml(label)}</li>`)
    .join("")}</ul>`;
  const meter = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px;"><tr><td style="background:${BORDER};border-radius:999px;height:8px;line-height:8px;font-size:0;"><table role="presentation" width="${Math.max(4, Math.min(100, input.percent))}%" cellpadding="0" cellspacing="0"><tr><td style="background:${ROSE};border-radius:999px;height:8px;line-height:8px;font-size:0;">&nbsp;</td></tr></table></td></tr></table>`;

  const html = shell({
    preheader: held ?? lead,
    tag: { label: `${input.percent}% SET UP`, color: ROSE_DEEP },
    heading: input.live ? "A few steps from Portfolio checked" : "A few steps from going live",
    body:
      paragraph(`Hi ${input.name},`) +
      meter +
      paragraph(lead) +
      (held ? paragraph(held) : "") +
      paragraph("What's left:") +
      steps,
    cta: { label: "Finish setting up", url: input.url },
    footerNote: "You're receiving this because your GLAMNET storefront isn't finished. These reminders stop once it is.",
  });
  const text = textBlock([
    input.live ? "A few steps from Portfolio checked" : "A few steps from going live",
    "",
    `Hi ${input.name},`,
    `${input.percent}% set up.`,
    lead,
    held,
    "",
    "What's left:",
    ...input.missing.map((label) => `- ${label}`),
    "",
    `Finish setting up: ${input.url}`,
  ]);
  return { subject, html, text };
}


/**
 * The gift itself, to whoever it is for.
 *
 * The code is the point of the email, so it leads — big, selectable, and in
 * the text part too, because a recipient reading on a watch or in a plain-text
 * client still has to be able to copy it.
 */
export function giftVoucherEmail(input: {
  recipientName: string;
  purchaserName: string;
  code: string;
  amount: string;
  expires: string;
  message: string;
  browseUrl: string;
}): EmailBody {
  const html = shell({
    preheader: `${input.purchaserName} has sent you ${input.amount} to spend on GLAMNET.`,
    tag: { label: "GIFT VOUCHER", color: ROSE },
    heading: `${input.purchaserName} sent you ${input.amount}`,
    body:
      paragraph(`Hi ${input.recipientName},`) +
      (input.message.trim()
        ? `<div style="margin:0 0 18px;padding:14px 16px;border-left:3px solid ${BORDER};font-size:15px;line-height:1.6;color:${INK};font-style:italic;">${escapeHtml(input.message.trim()).replace(/\n/g, "<br>")}</div>`
        : "") +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px dashed ${BORDER};border-radius:14px;"><tr><td align="center" style="padding:20px 14px;">
        <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.12em;color:${INK_MUTED};">YOUR CODE</p>
        <p style="margin:0;font-family:'Courier New',monospace;font-size:26px;font-weight:700;letter-spacing:0.08em;color:${INK};">${escapeHtml(input.code)}</p>
      </td></tr></table>` +
      factList([
        ["Value", input.amount],
        ["Use it before", input.expires],
      ]) +
      paragraph(
        "Spend it on braids, locs, barbering, bridal makeup, nails, lashes, waxing, facials, massage, mehndi or event photography — with any vendor on GLAMNET.",
      ),
    cta: { label: "Find a vendor", url: input.browseUrl },
    footerNote: `Keep this email: the code is the voucher. It can be spent in parts, and anything left stays on it until ${input.expires}.`,
  });
  const text = textBlock([
    `Hi ${input.recipientName},`,
    "",
    `${input.purchaserName} has sent you a GLAMNET gift voucher for ${input.amount}.`,
    input.message.trim() ? "" : null,
    input.message.trim() ? `"${input.message.trim()}"` : null,
    "",
    `Your code: ${input.code}`,
    `Use it before: ${input.expires}`,
    "",
    `Find a vendor: ${input.browseUrl}`,
    "",
    `Keep this email — the code is the voucher. It can be spent in parts, and anything left stays on it until ${input.expires}.`,
  ]);
  return { subject: `${input.purchaserName} sent you ${input.amount} for GLAMNET`, html, text };
}

/** The buyer's receipt, with the code so they can hand it over themselves. */
export function giftVoucherReceiptEmail(input: {
  purchaserName: string;
  recipientName: string;
  recipientEmail: string;
  code: string;
  amount: string;
  expires: string;
}): EmailBody {
  const html = shell({
    preheader: `Your ${input.amount} gift voucher for ${input.recipientName} is on its way.`,
    heading: "Your gift voucher is sent",
    body:
      paragraph(`Hi ${input.purchaserName},`) +
      paragraph(
        `We have emailed ${input.recipientName} at ${input.recipientEmail} with the voucher. The code is below as well, in case you would rather give it to them yourself.`,
      ) +
      factList([
        ["Value", input.amount],
        ["Code", input.code],
        ["For", `${input.recipientName} (${input.recipientEmail})`],
        ["Valid until", input.expires],
      ]),
    footerNote:
      "Paid in full today. If the email does not reach them, forward this one — the code is all they need.",
  });
  const text = textBlock([
    `Hi ${input.purchaserName},`,
    "",
    `Your ${input.amount} GLAMNET gift voucher for ${input.recipientName} has been emailed to ${input.recipientEmail}.`,
    "",
    `Code: ${input.code}`,
    `Valid until: ${input.expires}`,
    "",
    "If the email does not reach them, forward this one — the code is all they need.",
  ]);
  return { subject: `Your GLAMNET gift voucher for ${input.recipientName}`, html, text };
}
