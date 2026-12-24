import { FREE_CANCELLATION_HOURS } from "./cancellation";
import { AUTO_RELEASE_HOURS, REQUIRED_COMPLETION_PHOTOS, SERVICE_DISPUTE_HOURS } from "./completion";
import { PAYOUT_WAIT_DAYS } from "./vendor-payouts";

/**
 * The support knowledge base: short answers to the questions people actually
 * ask, written from how the app really works. Policy numbers come from the
 * same constants the code enforces, so an article can't promise a window
 * the app doesn't keep.
 *
 * Plain data, no JSX, so the help centre can search it and the contact form
 * can suggest articles for the topic someone picks.
 */

export type HelpTopic = "booking" | "payments" | "vendors" | "account";

export const HELP_TOPICS: { key: HelpTopic; title: string; blurb: string }[] = [
  { key: "booking", title: "Booking & appointments", blurb: "Finding a vendor, booking, changing and cancelling." },
  { key: "payments", title: "Payments, PINs & refunds", blurb: "Card holds, your checkout PIN, refunds and problems." },
  { key: "vendors", title: "For vendors", blurb: "Going live, getting verified, payouts and your storefront." },
  { key: "account", title: "Account & privacy", blurb: "Signing in, notifications, your details and your data." },
];

export type HelpBlock =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "link"; href: string; label: string };

export interface HelpArticle {
  slug: string;
  topic: HelpTopic;
  title: string;
  /** One line, shown in lists and search results. */
  summary: string;
  body: HelpBlock[];
  /** Extra words people search with that the text may not use. */
  keywords?: string[];
}

const p = (text: string): HelpBlock => ({ kind: "p", text });
const list = (...items: string[]): HelpBlock => ({ kind: "list", items });
const link = (href: string, label: string): HelpBlock => ({ kind: "link", href, label });

export const HELP_ARTICLES: HelpArticle[] = [
  // --- Booking -------------------------------------------------------------
  {
    slug: "how-booking-works",
    topic: "booking",
    title: "How booking works",
    summary: "Find a vendor, pick a time, and your card is only held until the service is completed.",
    keywords: ["book", "appointment", "how"],
    body: [
      p("Search by service and postcode, or browse vendors near you. Every vendor shows their work, their menu and real prices."),
      list(
        "Pick a service and a time the vendor actually has free.",
        "Confirm the full price — everything is itemised before you book.",
        "Your card is held, not charged.",
        "At the end of the appointment you give your vendor a 4-digit PIN, and only then are they paid.",
      ),
      link("/how-it-works", "See how GLAMNET works"),
    ],
  },
  {
    slug: "verified-vendors",
    topic: "booking",
    title: "What does “Verified” mean?",
    summary: "Portfolio checked means real work and real accounts; Verified means we've seen their documents.",
    keywords: ["not verified", "verified", "portfolio checked", "badge", "checked", "safe", "trust", "new"],
    body: [
      p("Most beauty trades — braiding, wigs, makeup, gele, photography, decor — don't need a certificate in the UK, so we vet vendors by their real work, not paperwork. You'll see one of three labels:"),
      list(
        "Portfolio checked — at least 4 photos of their own work, a linked Instagram or TikTok, and ID and bank checks completed through Stripe.",
        "Verified (gold seal) — an optional extra: we've checked their insurance, licence or certificate.",
        "New to GLAMNET — listed and bookable, still building their profile.",
      ),
      p("For licensed treatments — massage, chemical relaxers and bleaching, lash extensions and cluster lashes, acrylic and BIAB nails — look for the Verified badge if you want a vendor whose insurance we've seen. Every vendor is responsible for their own insurance."),
      p("Whoever you book, your card is only held until the service is completed and you give your vendor your PIN. Every vendor runs their own independent business and is responsible for their own work."),
      p("Search results list Portfolio checked and Verified vendors first; New vendors are shown separately, with their label."),
    ],
  },
  {
    slug: "short-notice-bookings",
    topic: "booking",
    title: "Short-notice bookings",
    summary: "Need someone soon? Book anyway — any short-notice rate is shown before you pay.",
    keywords: ["emergency", "urgent", "today", "tonight", "last minute"],
    body: [
      p("If you book close to the appointment time, the price may include a short-notice rate. It's always shown in the price before you confirm, never added afterwards."),
      p("Search shows each vendor's first free time, so you can pick a vendor free today and book them directly; your payment is held the same way as any other booking."),
    ],
  },
  {
    slug: "cancel-a-booking",
    topic: "booking",
    title: "Cancelling a booking",
    summary: `Free more than ${FREE_CANCELLATION_HOURS} hours before; a fee may apply after that.`,
    keywords: ["cancel", "cancellation", "fee", "change my mind"],
    body: [
      p("Cancel from your booking page at any time. What it costs depends on when:"),
      list(
        `More than ${FREE_CANCELLATION_HOURS} hours before your appointment — free.`,
        `Less than ${FREE_CANCELLATION_HOURS} hours before — a cancellation fee may apply, shown before you confirm.`,
        "Once your vendor is on their way — this counts as a missed appointment.",
      ),
      p("We remind you the day before your free cancellation ends, and your booking page always shows the exact deadline."),
      link("/cancellations", "Read the full cancellation policy"),
    ],
  },
  {
    slug: "vendor-cancelled",
    topic: "booking",
    title: "My vendor cancelled",
    summary: "You pay nothing, and you're free to book someone else straight away.",
    keywords: ["vendor cancelled", "no show", "didn't come", "didn't turn up"],
    body: [
      p("If your vendor cancels, the hold on your card is released in full and you pay nothing. Vendors must give a reason, which you'll see on your booking."),
      p("If your vendor didn't turn up and didn't cancel, contact us from the booking page or the contact form and we'll sort it out."),
      link("/support/contact", "Contact support"),
    ],
  },
  {
    slug: "address-privacy",
    topic: "booking",
    title: "Who sees my address?",
    summary: "Your vendor only sees your full address once they're confirmed.",
    keywords: ["address", "home visit", "privacy", "location"],
    body: [
      p("For home visits, your vendor only sees your full address once your booking is confirmed. Vendors' own workspace addresses are only shown to clients with a paid booking there."),
      p("On maps and listings, vendors are only ever shown at their postcode area, never their exact address."),
    ],
  },

  // --- Payments ------------------------------------------------------------
  {
    slug: "card-holds",
    topic: "payments",
    title: "When do I pay for a GLAMNET booking?",
    summary: "Your card is held before your appointment and released when you share your 4-digit PIN.",
    keywords: ["charge", "charged", "when do i pay", "hold", "pending", "authorisation", "payment"],
    body: [
      p("Your card is held before your appointment and released to your vendor when you share your 4-digit PIN at the end of your session. A hold may show as “pending” with your bank — no money has left your account yet."),
      p("For bookings more than a few days away, we save your card and place the hold closer to the date."),
      p(`To protect our independent vendors, any issue must be raised before you leave the appointment and backed by photo evidence within ${SERVICE_DISPUTE_HOURS} hours. If no report with photos is submitted, the payment is released to the vendor automatically ${AUTO_RELEASE_HOURS} hours after the appointment was due to end.`),
    ],
  },
  {
    slug: "checkout-pin",
    topic: "payments",
    title: "Your checkout PIN",
    summary: "Give your vendor the 4-digit PIN when you're happy — that releases their payment.",
    keywords: ["pin", "code", "4 digit", "release payment"],
    body: [
      p(`When your appointment is finished, your vendor uploads ${REQUIRED_COMPLETION_PHOTOS} photos of the work and a 4-digit PIN appears on your booking page. It is also one tap away in the bar at the bottom of every page while your appointment is on.`),
      p("Check the result in the mirror before you leave, and tell your vendor there and then if anything isn't right so they can fix it."),
      p("Only give the PIN when you're happy. Giving it confirms the work was done and releases the payment — it's final, and the service can't be disputed afterwards."),
      p(`Still not happy? Keep the PIN and use Report an issue on your booking page within ${SERVICE_DISPUTE_HOURS} hours, with photos. Keeping the PIN on its own doesn't get you a refund: without a report, the payment is released to your vendor automatically ${AUTO_RELEASE_HOURS} hours after the appointment was due to end.`),
    ],
  },
  {
    slug: "raise-a-problem",
    topic: "payments",
    title: "Raising a problem with a service",
    summary: `Raise it before you leave, then report it with photos within ${SERVICE_DISPUTE_HOURS} hours.`,
    keywords: ["dispute", "complaint", "refund", "unhappy", "bad", "quality", "report an issue", "photos"],
    body: [
      p("First, tell your vendor before you leave the chair, studio or venue, so they have a fair chance to fix it on the spot."),
      p(`If it can't be fixed, don't give your PIN. Use Report an issue on your booking page within ${SERVICE_DISPUTE_HOURS} hours of the appointment's end, and attach at least one clear, unedited photo showing what was left undone or done wrong. The payment stays on hold while we look into it.`),
      p("Once you've given your PIN, the service can no longer be disputed, so report any problem before you give it."),
      p("We compare your photos with the ones your vendor took of the finished work, read the messages on the booking, and then pay the vendor, refund part, or refund in full."),
      link("/support/contact", "Contact support about a booking"),
    ],
  },
  {
    slug: "refunds",
    topic: "payments",
    title: "How long do refunds take?",
    summary: "Released holds disappear in a few days; refunds take 5–10 working days.",
    keywords: ["refund", "money back", "when"],
    body: [
      p("A released card hold usually disappears from your statement within a few days, depending on your bank."),
      p("A refund on a payment that was already taken normally reaches your account in 5–10 working days."),
    ],
  },

  // --- Vendors -------------------------------------------------------------
  {
    slug: "going-live",
    topic: "vendors",
    title: "Going live on GLAMNET",
    summary: "You're listed as soon as your menu, link, area and hours are in.",
    keywords: ["listed", "list my business", "storefront", "sign up", "join"],
    body: [
      p("You go live automatically — no button to press — as soon as these are done:"),
      list("Your name or business name", "At least one service on your menu", "Your storefront link", "Where you work", "Your working hours"),
      p("No certificates or diplomas needed. Clients can book you straight away, and you're shown as “New to GLAMNET” until you're Portfolio checked."),
      link("/provider/onboarding", "Set up your storefront"),
    ],
  },
  {
    slug: "getting-verified",
    topic: "vendors",
    title: "Portfolio checked and the Verified badge",
    summary: "Show 4 photos of your work, link your socials and bank — no certificates needed.",
    keywords: ["verify", "verification", "badge", "documents", "kyc", "approve", "portfolio", "insurance", "certificate"],
    body: [
      p("Your setup percentage shows how far you are. At 100% you're Portfolio checked — this happens automatically once you have, as well as the basics:"),
      list("A profile photo", "A short bio", "At least 4 photos of your own work", "Your Instagram or TikTok linked", "Your bank linked through Stripe, which checks your ID"),
      p("The Verified badge is optional. If you have insurance, a licence or a certificate, upload it and our team will check it. Verified vendors get the gold seal. Portfolio checked and Verified vendors both appear in the main search results."),
      p("Offering massage, chemical relaxers or bleaching, lash extensions or cluster lashes, or acrylic or BIAB nails? You can add them to your menu straight away. We strongly recommend UK public liability and treatment insurance — upload it and you'll earn the Verified badge."),
      link("/provider/onboarding?step=review", "See your checklist"),
    ],
  },
  {
    slug: "held-earnings",
    topic: "vendors",
    title: "Why are my earnings held?",
    summary: "Until your bank is linked, we keep your earnings safe and pay them as soon as it is.",
    keywords: ["held", "payout", "not paid", "where is my money", "earnings"],
    body: [
      p("Until your bank is linked through Stripe, your clients are charged as normal when they give you their PIN, but your share is kept safe by GLAMNET. You don't need the Verified badge to be paid."),
      p(`The moment Stripe has checked your ID and bank, everything held is released to you, and paid to your bank once each booking's ${PAYOUT_WAIT_DAYS}-day refund window has passed. Your dashboard shows how much is waiting for you.`),
    ],
  },
  {
    slug: "client-withholds-pin",
    topic: "vendors",
    title: "What if a client won't give me their PIN?",
    summary: `Without a report backed by photos, the payment releases to you automatically after ${AUTO_RELEASE_HOURS} hours.`,
    keywords: ["pin", "won't give pin", "refused pin", "forgot pin", "client left", "not paid", "withhold"],
    body: [
      p(`Even if a client forgets or refuses to read out their PIN, they can't get their money back without reporting a problem, with photo proof of an incomplete job, within ${SERVICE_DISPUTE_HOURS} hours of the appointment's end. Otherwise the money is released to you automatically ${AUTO_RELEASE_HOURS} hours after the appointment was due to end, and paid to your bank ${PAYOUT_WAIT_DAYS} days after that.`),
      p(`Your ${REQUIRED_COMPLETION_PHOTOS} finished-work photos are your proof that the client turned up and got the full service. Take them clearly, in good light, before you ask for the PIN.`),
      p("If a client does report a problem, our team compares their photos with yours before deciding anything."),
    ],
  },
  {
    slug: "link-your-bank",
    topic: "vendors",
    title: "Linking your bank",
    summary: "Payouts go through Stripe — GLAMNET never sees your bank details.",
    keywords: ["bank", "stripe", "payout", "account details"],
    body: [
      p("Link your bank from the Payouts step of your storefront setup. Stripe asks for a few details to confirm who you are. Use a bank account rather than a debit card: payouts can't be made to a card."),
      p(`Each booking's money is paid to your bank ${PAYOUT_WAIT_DAYS} days after the appointment is complete, once the window for refunds has closed. If a client is refunded or their bank reverses the payment after that, your share is taken from your next earnings or, if there are none, from your bank account.`),
      p("If Stripe asks for more information later, your dashboard will tell you."),
      link("/provider/onboarding?step=payouts", "Link your bank"),
    ],
  },
  {
    slug: "storefront-link",
    topic: "vendors",
    title: "Your storefront link and fees",
    summary: "Share your link anywhere — clients from it cost you less.",
    keywords: ["link", "commission", "fees", "bio", "instagram"],
    body: [
      p("Your storefront is your own page at glamnetapp.com/pro/your-name, with your lookbook, menu, calendar and reviews. Share it in your Instagram or TikTok bio."),
      p("During GLAMNET's introductory launch there is 0% commission on every booking — through your own link or from the marketplace. Only the payment processing allocation is taken from your payout. The exact rates in force are shown in your storefront setup and on every booking."),
    ],
  },
  {
    slug: "hours-and-calendar",
    topic: "vendors",
    title: "Working hours and time off",
    summary: "Clients can only book inside your hours. Block time off from your calendar.",
    keywords: ["hours", "calendar", "availability", "holiday", "time off", "pause"],
    body: [
      p("Set your working week in your storefront setup or your dashboard. Clients only see times inside those hours that aren't already booked."),
      p("Block days or hours off from your calendar, or pause new bookings entirely from your dashboard while you're away."),
    ],
  },

  // --- Account -------------------------------------------------------------
  {
    slug: "cant-sign-in",
    topic: "account",
    title: "I can't sign in",
    summary: "Check you're using the right email, or reset your password.",
    keywords: ["login", "password", "sign in", "locked out", "forgot"],
    body: [
      p("Make sure you're signing in with the email you signed up with. Customers and vendors sign in from different pages."),
      p("If you've forgotten your password, use “Forgot password” on the sign-in page. If your account has been suspended, you'll see a message saying so — contact us if you think it's a mistake."),
      link("/sign-in", "Go to sign in"),
    ],
  },
  {
    slug: "notifications",
    topic: "account",
    title: "Notifications",
    summary: "Turn on notifications to hear about bookings even with GLAMNET closed.",
    keywords: ["notifications", "push", "alerts", "emails", "app"],
    body: [
      p("Install GLAMNET on your phone and turn on notifications to hear when your booking is confirmed, when your PIN is ready, or, as a vendor, when a new booking comes in."),
      p("Emails about your bookings, such as confirmations, receipts and payment updates, can't be turned off. Marketing emails can be turned off at any time from the link in the email."),
      link("/install", "Get the app"),
    ],
  },
  {
    slug: "delete-account",
    topic: "account",
    title: "Changing details or deleting my account",
    summary: "Update your details from your account; contact us to delete it.",
    keywords: ["delete", "close account", "data", "gdpr", "privacy", "change email"],
    body: [
      p("You can update your name, phone and photo from your account page."),
      p("To delete your account or ask for a copy of your data, contact us using the form below and choose “Account & sign-in”."),
      link("/privacy", "Read our privacy policy"),
    ],
  },
];

export function articleBySlug(slug: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((article) => article.slug === slug);
}

/** Every word of the query must appear somewhere in the article. */
export function searchArticles(query: string): HelpArticle[] {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1);
  if (words.length === 0) return [];
  return HELP_ARTICLES.map((article) => {
    const title = article.title.toLowerCase();
    const haystack = [
      article.title,
      article.summary,
      ...(article.keywords ?? []),
      ...article.body.flatMap((block) => (block.kind === "list" ? block.items : block.kind === "p" ? [block.text] : [])),
    ]
      .join(" ")
      .toLowerCase();
    // Loose plurals: "refunds" finds "refund".
    const hit = (word: string) => haystack.includes(word) || (word.endsWith("s") && haystack.includes(word.slice(0, -1)));
    if (!words.every(hit)) return null;
    return { article, score: words.filter((word) => title.includes(word)).length };
  })
    .filter((entry): entry is { article: HelpArticle; score: number } => entry !== null)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.article);
}

/** An article as plain text: its summary then every block, for structured data and llms.txt. */
export function helpArticleText(article: HelpArticle): string {
  return [
    article.summary,
    ...article.body.flatMap((block) =>
      block.kind === "p" ? [block.text] : block.kind === "list" ? block.items.map((item) => `• ${item}`) : [],
    ),
  ].join("\n");
}
