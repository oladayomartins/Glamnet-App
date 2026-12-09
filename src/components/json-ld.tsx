import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";

/**
 * Structured data (schema.org JSON-LD) for search engines and AI assistants.
 *
 * A plain <script>, as the Next.js guide recommends: it is data, not code.
 * `<` is escaped so a value containing "</script>" — a vendor's bio, a post
 * title — cannot close the tag early and inject markup.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

/** Absolute URL for a site path. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export function organizationId(): string {
  return `${siteUrl()}/#organization`;
}

/** The publisher every other node points back to. */
export function organizationLd(): Record<string, unknown> {
  return {
    "@type": "Organization",
    "@id": organizationId(),
    name: SITE_NAME,
    url: siteUrl(),
    logo: {
      "@type": "ImageObject",
      url: absoluteUrl("/icon-512.png"),
      width: 512,
      height: 512,
    },
    description: SITE_DESCRIPTION,
    areaServed: { "@type": "Country", name: "United Kingdom" },
    knowsAbout: [
      "Afro and textured hair",
      "Knotless braids",
      "Silk press",
      "Wig installs",
      "Asian bridal makeup",
      "Gele tying",
      "Manicures and pedicures",
      "Massage and wellness",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      url: absoluteUrl("/support/contact"),
      areaServed: "GB",
      availableLanguage: "English",
    },
  };
}

/** Site-wide: who publishes the site, and how to search it. */
export function siteLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationLd(),
      {
        "@type": "WebSite",
        "@id": `${siteUrl()}/#website`,
        url: siteUrl(),
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "en-GB",
        publisher: { "@id": organizationId() },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${siteUrl()}/search?q={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export function breadcrumbLd(trail: { name: string; path: string }[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

export function faqLd(faqs: { question: string; answer: string }[]): Record<string, unknown> | null {
  if (faqs.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })),
  };
}
