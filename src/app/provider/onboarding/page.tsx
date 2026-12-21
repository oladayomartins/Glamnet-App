import { redirect } from "next/navigation";
import { currentFeeRates } from "@/lib/server/fee-config";
import { cardFeeLabel, percent } from "@/lib/domain/fee-rates";
import { prisma } from "@/lib/server/prisma";
import { requireRole } from "@/lib/auth/session";
import { onboardingGaps, vendorSetup } from "@/lib/server/provider-portal";
import { heldPayoutSummary } from "@/lib/server/held-payouts";
import { paymentGateway } from "@/lib/server/payments";
import { isImageKitConfigured } from "@/lib/imagekit";
import { siteUrl } from "@/lib/site";
import { listCategories } from "@/lib/server/categories";
import { OnboardingWizard } from "./wizard";
import { hasCurrentDeclaration } from "@/lib/legal";

export const dynamic = "force-dynamic";

/**
 * The 2-minute sign-up wizard (Directory §C, Flow 3):
 * profile → storefront link & socials → workspace → menu → lookbook →
 * documents → payouts → go live. Only the bookable basics are needed to go
 * live (listed as "New to GLAMNET"); the rest counts towards the setup
 * percentage, Portfolio checked and the optional Verified badge — see lib/domain/vendor-setup.ts.
 *
 * Also the vendor's place to edit their storefront later, so it opens for
 * approved vendors too, not only applicants.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; payouts?: string }>;
}) {
  const user = await requireRole("PROVIDER", "/provider/onboarding");
  if (!user.providerId) redirect("/forbidden");
  const { step, payouts } = await searchParams;

  const feeRates = await currentFeeRates();
  const [provider, catalogue, gaps, categories, setup, held] = await Promise.all([
    prisma.provider.findUniqueOrThrow({
      where: { id: user.providerId },
      include: {
        services: true,
        availability: true,
        documents: { orderBy: { uploadedAt: "desc" } },
        lookbook: { orderBy: { position: "asc" } },
      },
    }),
    prisma.service.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { kind: "asc" }, { name: "asc" }],
    }),
    onboardingGaps(user.providerId),
    listCategories(),
    vendorSetup(user.providerId),
    heldPayoutSummary(user.providerId),
  ]);

  const hubOrder = categories.map((hub) => hub.name);

  return (
    <OnboardingWizard
      initialStep={step ?? null}
      welcome={!step && !provider.slug && provider.services.length === 0 && provider.onboardedAt === null}
      payoutsNotice={payouts ?? null}
      siteOrigin={siteUrl().replace(/^https?:\/\//, "")}
      commissionPct={percent(feeRates.repeatCommissionBps)}
      cardFeePct={cardFeeLabel(feeRates)}
      testPayments={paymentGateway().mode === "simulated"}
      uploadsEnabled={isImageKitConfigured()}
      approved={user.providerVerified}
      submitted={user.providerLive}
      gaps={gaps}
      declarationAcceptedAt={
        hasCurrentDeclaration(provider) && provider.declarationAcceptedAt ? provider.declarationAcceptedAt.toISOString() : null
      }
      setup={setup}
      heldMinor={held.totalMinor}
      categories={categories.map(({ slug, name, emoji, blurb, imageUrl }) => ({ slug, name, emoji, blurb, imageUrl }))}
      profile={{
        name: provider.name,
        phone: provider.phone,
        bio: provider.bio,
        specialisesIn: provider.specialisesIn,
        whatToExpect: provider.whatToExpect,
        howToFindMe: provider.howToFindMe,
        slug: provider.slug ?? "",
        instagramHandle: provider.instagramHandle,
        tiktokHandle: provider.tiktokHandle,
        workspaceType: provider.workspaceType,
        workspacePostcode: provider.basePostcode || provider.workspaceSector,
        workspaceAddress: provider.workspaceAddress,
        travelsToClients: provider.travelsToClients,
        amenities: provider.amenities,
        payoutsEnabled: provider.payoutsEnabled,
        avatar: provider.avatarUrl
          ? { url: provider.avatarUrl, fileId: provider.avatarFileId }
          : null,
      }}
      catalogue={catalogue
        // A hidden category is closed to new picks.
        .filter((service) => hubOrder.includes(service.category))
        .map((service) => ({
          id: service.id,
          name: service.name,
          category: service.category,
          kind: service.kind,
          priceMinor: service.priceMinor,
          durationMinutes: service.durationMinutes,
          requiresInsurance: service.requiresInsurance,
        }))
        .sort(
          (a, b) =>
            (hubOrder.indexOf(a.category) + 1 || 99) - (hubOrder.indexOf(b.category) + 1 || 99),
        )}
      providerId={provider.id}
      workingHours={provider.availability.map((window) => ({
        dayOfWeek: window.dayOfWeek,
        startMinute: window.startMinute,
        endMinute: window.endMinute,
      }))}
      menu={provider.services.map((link) => ({
        serviceId: link.serviceId,
        priceMinor: link.priceMinor,
        durationMinutes: link.durationMinutes,
        isFeatured: link.isFeatured,
      }))}
      documents={provider.documents.map((document) => ({
        id: document.id,
        kind: document.kind,
        fileName: document.fileName,
        status: document.status,
      }))}
      lookbook={provider.lookbook.map((image) => ({
        url: image.url,
        fileId: image.fileId,
        caption: image.caption,
      }))}
    />
  );
}
