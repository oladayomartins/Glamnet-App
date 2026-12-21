import { permanentRedirect } from "next/navigation";
import { legacyBookTarget } from "@/lib/server/legacy-book-redirect";

/**
 * The old start of the request-to-many booking flow. Every booking is now
 * made with one chosen vendor, so this sends people to search to choose one.
 */
export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ service?: string }>;
}) {
  const { service } = await searchParams;
  permanentRedirect(await legacyBookTarget(undefined, service));
}
