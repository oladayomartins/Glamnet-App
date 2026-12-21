import { prisma } from "./prisma";
import { setupProgress, type SetupProgress } from "@/lib/domain/vendor-setup";
import { normaliseAmenities } from "@/lib/domain/vendor-tags";
import { BookingError } from "./booking-service";
import { isUnknownAccountError, paymentGateway, PaymentError } from "./payments";
import { forgetForeignAccount, releaseHeldPayouts } from "./held-payouts";
import { syncPortfolioCheck } from "./portfolio-check";
import { isValidSlug } from "@/lib/domain/storefront";
import { formatPostcode } from "@/lib/domain/postcode";
import { hubForPlace, lookupPostcode } from "./geo";
import { isTrustedImageUrl } from "@/lib/imagekit";
import { deleteImageKitFiles } from "./imagekit-admin";
import { hasCurrentDeclaration, VENDOR_DECLARATION_VERSION } from "@/lib/legal";

/**
 * The Vendor Portal (Open Marketplace Directory §C, Flow 3): everything a
 * vendor edits about their own storefront. Every function takes the vendor
 * id from the session — never from a request body — so one vendor can never
 * edit another's page.
 */

export const WORKSPACE_TYPES = ["HOME_SALON", "PRIVATE_ROOM", "CHAIR", "MOBILE"] as const;
export const DOCUMENT_KINDS = ["INSURANCE", "LICENCE", "CERTIFICATE"] as const;
/** Room for the 4 own-work photos Portfolio checked needs, and a couple more. */
export const MAX_LOOKBOOK_IMAGES = 6;

/** Handles are stored bare, without the @ or a pasted profile URL. */
export function cleanHandle(input: string): string {
  return input
    .trim()
    .replace(/^https?:\/\/(www\.)?(instagram\.com|tiktok\.com)\/@?/i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .slice(0, 40);
}

export async function isSlugAvailable(slug: string, providerId: string): Promise<boolean> {
  if (!isValidSlug(slug)) return false;
  const holder = await prisma.provider.findUnique({ where: { slug }, select: { id: true } });
  return !holder || holder.id === providerId;
}

export async function updateStorefrontProfile(
  providerId: string,
  input: {
    name?: string;
    phone?: string;
    bio?: string;
    specialisesIn?: string;
    whatToExpect?: string;
    howToFindMe?: string;
    slug?: string;
    instagramHandle?: string;
    tiktokHandle?: string;
    workspaceType?: (typeof WORKSPACE_TYPES)[number];
    workspacePostcode?: string;
    workspaceAddress?: string;
    travelsToClients?: boolean;
    amenities?: string[];
    avatar?: { url: string; fileId: string } | null;
  },
) {
  if (input.avatar && !isTrustedImageUrl(input.avatar.url)) {
    throw new BookingError("Upload the photo through the app.", "INVALID_TRANSITION", 422);
  }
  if (input.slug !== undefined && !(await isSlugAvailable(input.slug, providerId))) {
    throw new BookingError("That link is taken or not allowed. Try another.", "INVALID_TRANSITION", 409);
  }

  // The base postcode: where the vendor works from, or travels from if mobile.
  // Any UK postcode. The full postcode stays private; the outward code is
  // what the public sees, and it also picks the vendor's Beauty Hub.
  let location:
    | { basePostcode: string; workspaceSector: string; latitude: number | null; longitude: number | null; hubId?: string }
    | undefined;
  if (input.workspacePostcode !== undefined) {
    if (input.workspacePostcode.trim() === "") {
      location = { basePostcode: "", workspaceSector: "", latitude: null, longitude: null };
    } else {
      const postcode = formatPostcode(input.workspacePostcode);
      if (!postcode) {
        throw new BookingError("Enter your full postcode, like S10 2HN or SW1A 1AA.", "INVALID_TRANSITION", 422);
      }
      const place = await lookupPostcode(postcode);
      if (place) {
        const hub = await hubForPlace(place);
        location = {
          basePostcode: place.postcode ?? postcode,
          workspaceSector: place.outcode,
          latitude: place.lat,
          longitude: place.lng,
          hubId: hub.id,
        };
      } else {
        // Unknown postcode, or the lookup service is down. A well-formed
        // postcode is still saved so the vendor is not stuck; its area and
        // distance fill in the next time it is saved.
        location = {
          basePostcode: postcode,
          workspaceSector: postcode.split(" ")[0],
          latitude: null,
          longitude: null,
        };
      }
    }
  }

  if (input.workspaceType === "MOBILE" && input.travelsToClients === false) {
    throw new BookingError(
      "A mobile vendor has to travel to clients, or clients have nowhere to go.",
      "INVALID_TRANSITION",
      422,
    );
  }

  const before =
    input.avatar !== undefined
      ? await prisma.provider.findUnique({ where: { id: providerId }, select: { avatarFileId: true } })
      : null;

  const updated = await prisma.provider.update({
    where: { id: providerId },
    data: {
      ...(input.avatar !== undefined
        ? { avatarUrl: input.avatar?.url ?? "", avatarFileId: input.avatar?.fileId ?? "" }
        : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
      ...(input.bio !== undefined ? { bio: input.bio.trim() } : {}),
      ...(input.specialisesIn !== undefined ? { specialisesIn: input.specialisesIn.trim() } : {}),
      ...(input.whatToExpect !== undefined ? { whatToExpect: input.whatToExpect.trim() } : {}),
      ...(input.howToFindMe !== undefined ? { howToFindMe: input.howToFindMe.trim() } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.instagramHandle !== undefined ? { instagramHandle: cleanHandle(input.instagramHandle) } : {}),
      ...(input.tiktokHandle !== undefined ? { tiktokHandle: cleanHandle(input.tiktokHandle) } : {}),
      ...(input.workspaceType !== undefined ? { workspaceType: input.workspaceType } : {}),
      ...(location ?? {}),
      ...(input.workspaceAddress !== undefined ? { workspaceAddress: input.workspaceAddress.trim() } : {}),
      ...(input.travelsToClients !== undefined ? { travelsToClients: input.travelsToClients } : {}),
      // Normalised on the way in as well as on the way out: the column should
      // not accumulate values nothing can render.
      ...(input.amenities !== undefined
        ? { amenities: normaliseAmenities(input.amenities) }
        : {}),
    },
  });

  // The replaced photo leaves the library once the new one is saved.
  if (before?.avatarFileId && before.avatarFileId !== (input.avatar?.fileId ?? "")) {
    await deleteImageKitFiles([before.avatarFileId]);
  }
  await syncPortfolioCheck(providerId);
  await autoListIfReady(providerId);
  return updated;
}

/**
 * Whether GLAMNET has approved insurance for this vendor that is still in
 * date — what licensed treatments need before they can go on a menu.
 */
export async function hasApprovedInsurance(providerId: string, now = new Date()): Promise<boolean> {
  const count = await prisma.providerDocument.count({
    where: {
      providerId,
      kind: "INSURANCE",
      status: "APPROVED",
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
  });
  return count > 0;
}

/** Replace the vendor's menu: which services, at what price and duration. */
export async function replaceMenu(
  providerId: string,
  items: {
    serviceId: string;
    priceMinor?: number | null;
    durationMinutes?: number | null;
    isFeatured?: boolean;
  }[],
) {
  const ids = [...new Set(items.map((item) => item.serviceId))];
  const known = await prisma.service.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true, name: true, requiresInsurance: true },
  });
  if (known.length !== ids.length) {
    throw new BookingError("One or more services are not in the catalogue.", "UNKNOWN_SERVICE");
  }
  // Licensed treatments (massage, chemical relaxers and bleaching, lash
  // extensions, acrylic and BIAB nails) need approved insurance before they
  // can be offered. One already on the menu stays, so a save that only
  // changes a price never takes it away.
  const licensed = known.filter((service) => service.requiresInsurance);
  if (licensed.length > 0) {
    const current = await prisma.providerService.findMany({
      where: { providerId, serviceId: { in: licensed.map((service) => service.id) } },
      select: { serviceId: true },
    });
    const kept = new Set(current.map((row) => row.serviceId));
    const added = licensed.filter((service) => !kept.has(service.id));
    if (added.length > 0 && !(await hasApprovedInsurance(providerId))) {
      throw new BookingError(
        `${added.map((service) => service.name).join(", ")} ${added.length === 1 ? "is a licensed treatment" : "are licensed treatments"}. Upload your UK public liability and treatment insurance in the Compliance step — once we've approved it, you can add ${added.length === 1 ? "it" : "them"} to your menu.`,
        "INSURANCE_REQUIRED",
        422,
      );
    }
  }
  await prisma.$transaction([
    prisma.providerService.deleteMany({ where: { providerId } }),
    prisma.providerService.createMany({
      data: items.map((item) => ({
        providerId,
        serviceId: item.serviceId,
        priceMinor: item.priceMinor ?? null,
        durationMinutes: item.durationMinutes ?? null,
        // Only a bookable service can lead the menu: a pinned add-on would
        // take a featured slot nobody can book on its own.
        isFeatured: item.isFeatured === true,
      })),
    }),
  ]);
  await autoListIfReady(providerId);
}

export async function replaceLookbook(
  providerId: string,
  images: { url: string; fileId: string; caption: string }[],
) {
  if (images.length > MAX_LOOKBOOK_IMAGES) {
    throw new BookingError(`Up to ${MAX_LOOKBOOK_IMAGES} looks.`, "INVALID_TRANSITION", 422);
  }
  const previous = await prisma.providerLookbookImage.findMany({
    where: { providerId },
    select: { fileId: true },
  });
  await prisma.$transaction([
    prisma.providerLookbookImage.deleteMany({ where: { providerId } }),
    prisma.providerLookbookImage.createMany({
      data: images.map((image, position) => ({ providerId, ...image, position })),
    }),
  ]);
  // Looks that were swapped out or removed leave the media library too.
  const kept = new Set(images.map((image) => image.fileId));
  await deleteImageKitFiles(previous.map((image) => image.fileId).filter((id) => !kept.has(id)));
  await syncPortfolioCheck(providerId);
}

export async function addDocument(
  providerId: string,
  input: {
    kind: (typeof DOCUMENT_KINDS)[number];
    url: string;
    fileId: string;
    fileName: string;
    mimeType: string;
  },
) {
  return prisma.providerDocument.create({ data: { providerId, ...input } });
}

export async function removeDocument(providerId: string, documentId: string) {
  // Approved documents are the record the vendor was verified against.
  const result = await prisma.providerDocument.deleteMany({
    where: { id: documentId, providerId, status: { not: "APPROVED" } },
  });
  if (result.count === 0) {
    throw new BookingError("That document cannot be removed.", "NOT_FOUND", 404);
  }
}

/**
 * Where to send a vendor to link or change their bank: Stripe Connect Express
 * onboarding (started or resumed) until payouts work, then their Express
 * dashboard. On the simulated gateway both return straight to the portal.
 *
 * A stored account Stripe doesn't recognise (made with test keys, by the
 * simulated gateway, or since deleted) is forgotten and a fresh one made:
 * otherwise the vendor could never link a bank, every attempt refused.
 */
export async function startPayoutOnboarding(providerId: string, origin: string, retried = false): Promise<string> {
  const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
  const gateway = paymentGateway();

  // A simulated account id can never be a real Stripe account.
  if (gateway.mode === "stripe" && provider.stripeAccountId.startsWith("sim_") && !retried) {
    await forgetForeignAccount(providerId, provider.stripeAccountId);
    return startPayoutOnboarding(providerId, origin, true);
  }

  let accountId = provider.stripeAccountId;
  if (!accountId) {
    const created = await gateway.createConnectedAccount({ email: provider.email, providerId });
    // Claim only if still unset: a double-click can race two creations, and
    // the vendor must end up with one account that every later link reuses.
    const claimed = await prisma.provider.updateMany({
      where: { id: providerId, stripeAccountId: "" },
      data: { stripeAccountId: created },
    });
    accountId = claimed.count === 1
      ? created
      : (await prisma.provider.findUniqueOrThrow({ where: { id: providerId } })).stripeAccountId;
  }

  // A vendor whose bank is already linked goes to their Stripe Express
  // dashboard: the onboarding form can't change a linked bank on an Express
  // account. If Stripe refuses the sign-in link (onboarding not actually
  // finished on its side), the onboarding form is the right place anyway.
  if (provider.payoutsEnabled && provider.stripeAccountId) {
    try {
      return await gateway.createDashboardLink({
        accountId,
        returnUrl: `${origin}/api/provider/payouts/return`,
      });
    } catch (error) {
      if (!(error instanceof PaymentError)) throw error;
      console.warn(`Express dashboard link refused for vendor ${providerId}: ${error.message}`);
    }
  }

  try {
    return await gateway.createOnboardingLink({
      accountId,
      refreshUrl: `${origin}/api/provider/payouts`,
      returnUrl: `${origin}/api/provider/payouts/return`,
    });
  } catch (error) {
    if (retried || !isUnknownAccountError(error)) throw error;
    await forgetForeignAccount(providerId, accountId);
    return startPayoutOnboarding(providerId, origin, true);
  }
}

/** Re-read payout readiness from the gateway after onboarding returns. */
export async function refreshPayoutStatus(providerId: string) {
  const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
  if (!provider.stripeAccountId) return false;
  let enabled: boolean;
  try {
    enabled = await paymentGateway().payoutsEnabled(provider.stripeAccountId);
  } catch (error) {
    // Not a Stripe account of ours: not linked, and the next "Link my bank"
    // starts afresh.
    if (!isUnknownAccountError(error)) throw error;
    await forgetForeignAccount(providerId, provider.stripeAccountId);
    return false;
  }
  await prisma.provider.update({ where: { id: providerId }, data: { payoutsEnabled: enabled } });
  await syncPortfolioCheck(providerId);
  if (enabled) await releaseHeldPayouts(providerId).catch((error) => console.error("releaseHeldPayouts", error));
  return enabled;
}

/** What the wizard still needs before the application can be submitted. */
/** The vendor's setup checklist and percentage — see lib/domain/vendor-setup.ts. */
export async function vendorSetup(providerId: string): Promise<SetupProgress> {
  const provider = await prisma.provider.findUniqueOrThrow({
    where: { id: providerId },
    include: {
      _count: {
        select: {
          services: true,
          availability: true,
          lookbook: true,
          documents: { where: { status: { not: "REJECTED" } } },
        },
      },
    },
  });
  return setupProgress({
    name: provider.name,
    avatarUrl: provider.avatarUrl,
    slug: provider.slug,
    bio: provider.bio,
    workspaceType: provider.workspaceType,
    workspaceSector: provider.workspaceSector,
    workspaceAddress: provider.workspaceAddress,
    serviceCount: provider._count.services,
    availabilityCount: provider._count.availability,
    lookbookCount: provider._count.lookbook,
    documentCount: provider._count.documents,
    payoutsEnabled: provider.payoutsEnabled,
    instagramHandle: provider.instagramHandle,
    tiktokHandle: provider.tiktokHandle,
    declarationAccepted: hasCurrentDeclaration(provider),
    approvalStatus: provider.approvalStatus,
  });
}

/**
 * What still stops a vendor going live: the bookable basics only. Photo,
 * bio, lookbook, documents and bank can all be skipped — the vendor is listed
 * as "New to GLAMNET", and their earnings are held only until their bank is
 * linked. No certificate is ever needed to go live.
 */
export async function onboardingGaps(providerId: string): Promise<string[]> {
  const provider = await prisma.provider.findUniqueOrThrow({
    where: { id: providerId },
    include: { _count: { select: { services: true, availability: true } } },
  });
  const gaps: string[] = [];
  if (provider.name.trim().length < 2) gaps.push("Add your name or business name.");
  if (!provider.slug) gaps.push("Choose your storefront link.");
  if (!provider.workspaceSector) {
    gaps.push(provider.workspaceType === "MOBILE" ? "Add the postcode you travel from." : "Add your workspace postcode.");
  }
  if (provider.workspaceType !== "MOBILE" && provider.workspaceAddress.trim() === "") {
    gaps.push("Add your workspace's street address.");
  }
  if (provider._count.services === 0) gaps.push("Add at least one service to your menu.");
  // Without hours a vendor goes live unbookable: their storefront reads
  // "Closed" every day and the availability engine offers nobody a slot.
  if (provider._count.availability === 0) gaps.push("Set the days and hours you work.");
  // The policy puts right to work, tax, insurance and licensing on the
  // vendor (§2); nobody is listed without saying they meet it.
  if (!hasCurrentDeclaration(provider)) gaps.push("Accept the vendor declaration.");
  return gaps;
}

/**
 * List a vendor the moment their bookable basics are done — no button to
 * press. Called after every save that can complete them (profile, menu,
 * working hours). They go live as "New to GLAMNET"; a vendor already live, or
 * rejected or suspended, is left alone. Returns whether they were listed now.
 */
export async function autoListIfReady(providerId: string): Promise<boolean> {
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: { onboardedAt: true, approvalStatus: true },
  });
  if (!provider || provider.onboardedAt || provider.approvalStatus !== "PENDING") return false;
  if ((await onboardingGaps(providerId)).length > 0) return false;
  // Conditional, so two saves finishing together list the vendor once.
  const listed = await prisma.provider.updateMany({
    where: { id: providerId, onboardedAt: null, approvalStatus: "PENDING" },
    data: { onboardedAt: new Date(), isAcceptingWork: true },
  });
  return listed.count > 0;
}

/**
 * Record the vendor's declaration (policy §2), with the version accepted, and
 * list them if that was the last thing missing.
 */
export async function acceptDeclaration(providerId: string, now = new Date()) {
  await prisma.provider.update({
    where: { id: providerId },
    data: { declarationAcceptedAt: now, declarationVersion: VENDOR_DECLARATION_VERSION },
  });
  await autoListIfReady(providerId);
}

/** Go live: the vendor is listed straight away, unverified until approved. */
export async function completeOnboarding(providerId: string) {
  const gaps = await onboardingGaps(providerId);
  if (gaps.length > 0) {
    throw new BookingError(gaps.join(" "), "INVALID_TRANSITION", 422);
  }
  const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
  return prisma.provider.update({
    where: { id: providerId },
    data: {
      onboardedAt: provider.onboardedAt ?? new Date(),
      ...(provider.onboardedAt ? {} : { isAcceptingWork: true }),
    },
  });
}

/** Pause or resume new bookings — the vacation toggle. */
export async function setAcceptingWork(providerId: string, accepting: boolean) {
  const provider = await prisma.provider.findUniqueOrThrow({ where: { id: providerId } });
  const live = provider.onboardedAt !== null && (provider.approvalStatus === "APPROVED" || provider.approvalStatus === "PENDING");
  if (accepting && !live) {
    throw new BookingError("Your storefront isn't live.", "INVALID_TRANSITION", 409);
  }
  return prisma.provider.update({ where: { id: providerId }, data: { isAcceptingWork: accepting } });
}
