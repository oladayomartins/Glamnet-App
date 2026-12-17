import { cookies } from "next/headers";
import {
  DIRECTORY_ATTRIBUTION_COOKIE,
  resolveStorefrontSource,
  type StorefrontSource,
} from "@/lib/domain/attribution";

/**
 * The source a storefront booking on `slug` is charged as, for the current
 * request: the server's record of directory visits decides, and the client's
 * claim can only raise it to MARKETPLACE. See lib/domain/attribution.ts.
 */
export async function storefrontSourceFor(
  slug: string,
  options: { claimed?: StorefrontSource; viaDirectory?: boolean } = {},
): Promise<StorefrontSource> {
  const jar = await cookies();
  return resolveStorefrontSource({
    slug,
    cookie: jar.get(DIRECTORY_ATTRIBUTION_COOKIE)?.value,
    now: new Date(),
    ...options,
  });
}
