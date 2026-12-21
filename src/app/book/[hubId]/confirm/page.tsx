import { permanentRedirect } from "next/navigation";
import { legacyBookTarget } from "@/lib/server/legacy-book-redirect";

/** Old one-step confirm for the request-to-many flow: see src/app/book/page.tsx. */
export default async function BookConfirmPage({
  params,
  searchParams,
}: {
  params: Promise<{ hubId: string }>;
  searchParams: Promise<{ service?: string }>;
}) {
  const [{ hubId }, { service }] = await Promise.all([params, searchParams]);
  permanentRedirect(await legacyBookTarget(hubId, service));
}
