import { notFound } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getPricingContext } from "@/lib/server/emergency-config";
import { requireUser } from "@/lib/auth/session";
import { isImageKitConfigured } from "@/lib/imagekit";
import { BookingFlow } from "./booking-flow";

/**
 * Steps 2–8 of the booking journey (spec §13): service selection, reference
 * upload, add-ons, date & time, notice period, duration, availability, price.
 */
export default async function BookPage({
  params,
  searchParams,
}: {
  params: Promise<{ hubId: string }>;
  searchParams: Promise<{ service?: string }>;
}) {
  const [{ hubId }, { service }] = await Promise.all([params, searchParams]);

  // Booking requires an account: the booking is placed against a real
  // customer record, and payment is authorised against them.
  // Keep the chosen service through sign-in, or the customer comes back to
  // an empty basket.
  const returnTo = service
    ? `/book/${hubId}?service=${encodeURIComponent(service)}`
    : `/book/${hubId}`;
  const viewer = await requireUser(returnTo);

  const [hub, services, { config, thresholdMinutes }] =
    await Promise.all([
      prisma.hub.findUnique({ where: { id: hubId } }),
      prisma.service.findMany({
        // Only services someone can actually take: a service offered solely
        // by a pending, rejected or paused vendor led to a slot grid with
        // every time struck through.
        where: {
          isActive: true,
          providers: { some: { provider: { hubId, approvalStatus: "APPROVED", isAcceptingWork: true } } },
        },
        orderBy: [{ kind: "asc" }, { category: "asc" }, { name: "asc" }],
      }),
      getPricingContext(),
    ]);

  if (!hub) notFound();

  return (
    <BookingFlow
      hub={hub}
      services={services}
      customerId={viewer.customerId}
      customerName={viewer.email}
      imageUploadsEnabled={isImageKitConfigured()}
      thresholdMinutes={thresholdMinutes}
      surchargeType={config?.surchargeType ?? null}
      surchargeValue={config?.surchargeValue ?? null}
      // Search hands over the service that matched, so the builder opens on
      // the thing the customer was looking for rather than an empty basket.
      initialServiceId={service}
      // A vendor or team account has no customer record to book against.
      signedInAs={viewer.customerId ? null : viewer.role}
      returnTo={returnTo}
    />
  );
}
