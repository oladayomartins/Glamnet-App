/**
 * How far a vendor is through setting up, as a checklist and a percentage,
 * and which trust tier that earns them.
 *
 * GLAMNET vets by real work, not paperwork. Braiding, wig styling, makeup,
 * photography and decor are unregulated trades in the UK, so nobody is asked
 * for a certificate to join:
 *
 *   - Listed: the bookable basics are done (`LISTING_ITEMS`). The vendor is in
 *     the directory and takes bookings straight away, shown as "New".
 *   - Portfolio checked (tier 1, automatic): 4+ photos of their own work, a
 *     linked Instagram or TikTok, and a bank verified by Stripe Connect.
 *     100% set up means this tier and a complete profile.
 *   - Verified (tier 2, optional): an admin has checked the vendor's
 *     insurance, licence or certificate. A reward for those who have them,
 *     never a condition of joining or of offering any service — licensed
 *     treatments (Service.requiresInsurance) only prompt for insurance.
 *
 * Every required item carries an equal share of the percentage; the two
 * Verified items are extras and don't count towards it.
 */

export type SetupItemKey =
  | "photo"
  | "name"
  | "menu"
  | "link"
  | "bio"
  | "workspace"
  | "hours"
  | "lookbook"
  | "social"
  | "document"
  | "bank"
  | "declaration"
  | "approval";

/** Own-work photos needed for the Portfolio checked tier. */
export const PORTFOLIO_MIN_PHOTOS = 4;

/** The wizard step that finishes each item, for "Finish" shortcuts. */
export const SETUP_STEP: Record<SetupItemKey, string> = {
  photo: "profile",
  name: "profile",
  menu: "menu",
  link: "storefront",
  bio: "storefront",
  workspace: "workspace",
  hours: "hours",
  lookbook: "lookbook",
  social: "storefront",
  document: "compliance",
  bank: "payouts",
  declaration: "review",
  approval: "review",
};

export const SETUP_LABEL: Record<SetupItemKey, string> = {
  photo: "Profile photo",
  name: "Your name or business name",
  menu: "At least one service on your menu",
  link: "Storefront link",
  bio: "A short bio (20 characters or more)",
  workspace: "Where you work",
  hours: "Working hours",
  lookbook: `At least ${PORTFOLIO_MIN_PHOTOS} photos of your own work`,
  social: "Instagram or TikTok linked",
  document: "Insurance, licence or certificate (optional, for the Verified badge)",
  bank: "Bank linked and ID checked by Stripe",
  declaration: "Vendor declaration accepted (right to work, insurance, own work)",
  approval: "Verified badge awarded by GLAMNET (optional)",
};

/** What a vendor needs before they are listed and bookable. */
export const LISTING_ITEMS: readonly SetupItemKey[] = ["name", "menu", "link", "workspace", "hours", "declaration"];

/** What earns the automatic Portfolio checked tier. */
export const PORTFOLIO_ITEMS: readonly SetupItemKey[] = ["lookbook", "social", "bank"];

/** Extras for the optional Verified badge: not counted in the percentage. */
export const VERIFIED_ITEMS: readonly SetupItemKey[] = ["document", "approval"];

const ORDER: readonly SetupItemKey[] = [
  "name",
  "menu",
  "link",
  "workspace",
  "hours",
  "photo",
  "bio",
  "lookbook",
  "social",
  "bank",
  "declaration",
  "document",
  "approval",
];

export type TrustTier = "VERIFIED" | "PORTFOLIO_CHECKED" | "NEW";

export interface PortfolioFacts {
  lookbookCount: number;
  instagramHandle: string;
  tiktokHandle: string;
  payoutsEnabled: boolean;
}

/** Tier 1: real work, a real social presence, and a Stripe-checked bank. */
export function meetsPortfolioCheck(facts: PortfolioFacts): boolean {
  return (
    facts.lookbookCount >= PORTFOLIO_MIN_PHOTOS &&
    (facts.instagramHandle.trim() !== "" || facts.tiktokHandle.trim() !== "") &&
    facts.payoutsEnabled
  );
}

/** The badge a vendor shows clients. */
export function trustTier(vendor: { isVerified: boolean; portfolioChecked: boolean }): TrustTier {
  if (vendor.isVerified) return "VERIFIED";
  return vendor.portfolioChecked ? "PORTFOLIO_CHECKED" : "NEW";
}

export interface SetupFacts extends PortfolioFacts {
  name: string;
  avatarUrl: string;
  slug: string | null;
  bio: string;
  workspaceType: string;
  workspaceSector: string;
  workspaceAddress: string;
  serviceCount: number;
  availabilityCount: number;
  /** Documents on file that haven't been rejected. */
  documentCount: number;
  /** The current vendor declaration has been accepted (policy §2). */
  declarationAccepted: boolean;
  approvalStatus: string;
}

export interface SetupItem {
  key: SetupItemKey;
  label: string;
  done: boolean;
  /** Needed to be listed, not only to be verified. */
  requiredToList: boolean;
  /** For the optional Verified badge only; not counted in the percentage. */
  optional: boolean;
  step: string;
}

export interface SetupProgress {
  items: SetupItem[];
  /** 0–100, whole numbers, over the required items only. */
  percent: number;
  /** The bookable basics are done. */
  listable: boolean;
  /** Tier 1 is met. */
  portfolioChecked: boolean;
  /** Every required item is done (100%). */
  complete: boolean;
  /**
   * Everything but the admin's approval is done, a document included: ready
   * to be considered for the optional Verified badge.
   */
  readyForApproval: boolean;
  verified: boolean;
  tier: TrustTier;
}

export function setupProgress(facts: SetupFacts): SetupProgress {
  const done: Record<SetupItemKey, boolean> = {
    name: facts.name.trim().length >= 2,
    menu: facts.serviceCount > 0,
    link: Boolean(facts.slug),
    workspace:
      facts.workspaceSector.trim() !== "" &&
      (facts.workspaceType === "MOBILE" || facts.workspaceAddress.trim() !== ""),
    hours: facts.availabilityCount > 0,
    photo: facts.avatarUrl.trim() !== "",
    bio: facts.bio.trim().length >= 20,
    lookbook: facts.lookbookCount >= PORTFOLIO_MIN_PHOTOS,
    social: facts.instagramHandle.trim() !== "" || facts.tiktokHandle.trim() !== "",
    document: facts.documentCount > 0,
    bank: facts.payoutsEnabled,
    declaration: facts.declarationAccepted,
    approval: facts.approvalStatus === "APPROVED",
  };
  const items = ORDER.map((key) => ({
    key,
    label: SETUP_LABEL[key],
    done: done[key],
    requiredToList: LISTING_ITEMS.includes(key),
    optional: VERIFIED_ITEMS.includes(key),
    step: SETUP_STEP[key],
  }));
  const required = items.filter((item) => !item.optional);
  const finished = required.filter((item) => item.done).length;
  const complete = finished === required.length;
  const portfolioChecked = meetsPortfolioCheck(facts);
  const verified = done.approval;
  return {
    items,
    // Floor, so 10 of 11 reads 90%, never a rounded-up 100%.
    percent: Math.floor((finished / required.length) * 100),
    listable: LISTING_ITEMS.every((key) => done[key]),
    portfolioChecked,
    complete,
    readyForApproval: complete && done.document,
    verified,
    tier: trustTier({ isVerified: verified, portfolioChecked }),
  };
}

/**
 * The Prisma filter for vendors who are listed: they have gone live with the
 * basics and haven't been rejected or suspended. Verified or not — the badge
 * tells clients which.
 */
export const LISTED_VENDOR: { approvalStatus: { in: string[] }; onboardedAt: { not: null } } = {
  approvalStatus: { in: ["PENDING", "APPROVED"] },
  onboardedAt: { not: null },
};

/**
 * The Prisma filter for vendors the matching engine may offer: the main
 * search results, short-notice broadcasts and hub bookings. Verified vendors,
 * and listed vendors who are Portfolio checked. "New" vendors are still
 * listed and bookable on their own storefront, but aren't broadcast jobs.
 *
 * It holds an OR, so use it inside AND (`AND: [MATCHABLE_VENDOR]`) wherever
 * the query has, or may gain, an OR of its own — spreading it would let one
 * silently replace the other.
 */
export const MATCHABLE_VENDOR = {
  OR: [
    { approvalStatus: "APPROVED" },
    { approvalStatus: "PENDING", onboardedAt: { not: null }, portfolioCheckedAt: { not: null } },
  ],
} satisfies { OR: object[] };

/**
 * Whether a vendor can buy a featured placement: the same vendors the
 * matching engine offers (Verified, or listed and Portfolio checked), with a
 * storefront link for the placement to point at.
 */
export function canPromote(vendor: {
  approvalStatus: string;
  onboardedAt: Date | null;
  portfolioCheckedAt: Date | null;
  slug: string | null;
}): boolean {
  if (!vendor.slug) return false;
  if (vendor.approvalStatus === "APPROVED") return true;
  return vendor.approvalStatus === "PENDING" && vendor.onboardedAt !== null && vendor.portfolioCheckedAt !== null;
}

/**
 * Cookie holding the percentage a vendor collapsed their dashboard setup
 * banner at. Read by the layout on the server, written by the banner.
 */
export function setupBannerCookie(providerId: string): string {
  return `glamnet_setup_banner_${providerId}`;
}
