import { prisma } from "@/lib/server/prisma";

/**
 * Where an old /book link goes now.
 *
 * GLAMNET no longer sends a request out to several vendors at once: every
 * booking is made with one vendor the customer chose, from that vendor's
 * storefront. Old /book links (bookmarks, emails, search results) land on
 * search instead, keeping whatever they named: the service becomes the query
 * and the area (its postcode district) becomes the location.
 */
export async function legacyBookTarget(hubId?: string, serviceId?: string): Promise<string> {
  const [hub, service] = await Promise.all([
    hubId ? prisma.hub.findUnique({ where: { id: hubId }, select: { sector: true } }) : null,
    serviceId ? prisma.service.findUnique({ where: { id: serviceId }, select: { name: true } }) : null,
  ]);
  const params = new URLSearchParams();
  if (service?.name) params.set("q", service.name);
  if (hub?.sector) params.set("location", hub.sector);
  const query = params.toString();
  return query ? `/search?${query}` : "/search";
}
