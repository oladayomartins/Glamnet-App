import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { prisma } from "@/lib/server/prisma";
import { citySlug } from "@/lib/domain/postcode";
import { listCities } from "@/lib/server/cities";
import { DirectoryView, type DirectoryQuery } from "../../salons/directory-view";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";

export const dynamic = "force-dynamic";

type Params = Promise<{ city: string }>;

/**
 * The city as it is stored on the Hub, or a city admins have listed on the
 * home page (which may have nobody yet), or null for anywhere else.
 * Request-cached: the page and its metadata both ask.
 */
const resolveCity = cache(async (slug: string): Promise<string | null> => {
  const wanted = slug.toLowerCase();
  const launch = (await listCities()).find((city) => citySlug(city.name) === wanted);
  if (launch) return launch.name;
  const cities = await prisma.hub.findMany({ distinct: ["city"], select: { city: true } });
  return cities.find((hub) => citySlug(hub.city) === wanted)?.city ?? null;
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city: slug } = await params;
  const city = await resolveCity(slug);
  return city
    ? {
        title: `Black & Asian hair and beauty salons in ${city}`,
        description: `Find and book verified Black and Asian beauty vendors in ${city} — braids, silk press, wig installs, Asian bridal makeup, gele, nails and massage. Home salons, private rooms, chairs and mobile, sorted by postcode.`,
        alternates: { canonical: `/${slug.toLowerCase()}/salons` },
        openGraph: { title: `Beauty salons in ${city} · GLAMNET`, url: `/${slug.toLowerCase()}/salons` },
      }
    : { title: "Not found", robots: { index: false } };
}

/** One city's directory: the UK-wide view, narrowed to /sheffield, /london… */
export default async function DirectoryPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<DirectoryQuery>;
}) {
  const [{ city: citySlug }, query] = await Promise.all([params, searchParams]);
  const city = await resolveCity(citySlug);
  if (!city) notFound();
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Salons", path: "/salons" },
          { name: city, path: `/${citySlug.toLowerCase()}/salons` },
        ])}
      />
      <DirectoryView city={city} basePath={`/${citySlug}/salons`} query={query} />
    </>
  );
}
