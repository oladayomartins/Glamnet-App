/**
 * A service as one vendor sells it: their own price and duration where they
 * set one on the provider–service link, else the catalogue's.
 *
 * Search, the storefront and checkout for a chosen vendor all read a vendor's
 * menu through this, so the price on a search card is the price charged.
 */
export function onVendorMenu<T extends { priceMinor: number; durationMinutes: number }>(
  service: T,
  link: { priceMinor: number | null; durationMinutes: number | null } | null | undefined,
): T {
  return {
    ...service,
    priceMinor: link?.priceMinor ?? service.priceMinor,
    durationMinutes: link?.durationMinutes ?? service.durationMinutes,
  };
}
