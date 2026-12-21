import { notFound, permanentRedirect } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { LISTED_VENDOR } from "@/lib/domain/vendor-setup";

/**
 * Old vendor profile address. Every booking is now made with one chosen
 * vendor from their storefront, so the storefront is the vendor's only public
 * page: this forwards to it, and a vendor without one has no public page.
 */
export default async function ProviderProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const provider = await prisma.provider.findFirst({
    // Any vendor whose storefront is public: Verified, Portfolio checked or New.
    where: { id, ...LISTED_VENDOR, slug: { not: null } },
    select: { slug: true },
  });
  if (!provider?.slug) notFound();
  permanentRedirect(`/pro/${provider.slug}`);
}
