/**
 * The four Specialty Hubs of the marketplace directory (Open Marketplace
 * Directory §A).
 *
 * A Specialty Hub is a *category* of work, stored as `Service.category`. It is
 * not the geographic Beauty Hub (the `Hub` model), which is a sector a vendor
 * covers. The name is what is stored in the database; the slug is what
 * appears in a URL.
 */

export interface SpecialtyHub {
  slug: string;
  /** Exactly the value stored in `Service.category`. */
  name: string;
  emoji: string;
  blurb: string;
}

export const SPECIALTY_HUBS: readonly SpecialtyHub[] = [
  {
    slug: "afro-textured",
    name: "Afro & Textured",
    emoji: "🌍",
    blurb: "Knotless braids, cornrows, twists and protective styling",
  },
  {
    slug: "mua-bridal",
    name: "MUA Glam & Asian Bridal",
    emoji: "👑",
    blurb: "Soft and full glam, South Asian bridal, gele tying and SFX",
  },
  {
    slug: "nails",
    name: "Manicures & Pedicures",
    emoji: "💅",
    blurb: "Gel, BIAB, acrylic extensions and dry pedicures",
  },
  {
    slug: "massage-wellness",
    name: "Massage & Wellness",
    emoji: "💆‍♀️",
    blurb: "Deep tissue, sports and aromatherapy massage, Indian head therapy and reiki",
  },
  {
    slug: "events-photography-decor",
    name: "Event Photography & Decor",
    emoji: "🎉",
    blurb: "Half and full-day photography, styling, florals and balloon arches",
  },
  {
    slug: "lashes-brows",
    name: "Lashes & Brows",
    emoji: "👁️",
    blurb: "Lash extensions, lifts, brow lamination, threading and henna brows",
  },
  {
    slug: "locs-loc-care",
    name: "Locs & Loc Care",
    emoji: "🌀",
    blurb: "Starter locs, retwists, interlocking, sisterlocks and loc styling",
  },
  {
    slug: "waxing-threading",
    name: "Waxing & Threading",
    emoji: "🧵",
    blurb: "Leg, underarm and intimate waxing, plus face and brow threading",
  },
  {
    slug: "facials-skincare",
    name: "Facials & Skincare",
    emoji: "🧖",
    blurb: "Deep cleanse and hydrating facials, pigmentation care and dermaplaning",
  },
  {
    slug: "henna-mehndi",
    name: "Henna & Mehndi",
    emoji: "🤲",
    blurb: "Bridal mehndi, party henna and guest designs",
  },
];

export const MUA_BRIDAL_HUB = "MUA Glam & Asian Bridal";
export const NAILS_HUB = "Manicures & Pedicures";

export function hubBySlug(slug: string): SpecialtyHub | null {
  return SPECIALTY_HUBS.find((hub) => hub.slug === slug) ?? null;
}

export function hubByName(name: string): SpecialtyHub | null {
  return SPECIALTY_HUBS.find((hub) => hub.name === name) ?? null;
}

export interface CrossSellCandidate {
  id: string;
  name: string;
  category: string;
  priceMinor: number;
  durationMinutes: number;
}

/** Words that mark a nail service as a quick, dry overlay rather than a soak. */
const DRY_TREATMENT = /\b(dry|overlay|biab|gel)\b/i;
/** A removal or soak is prep work, never the finishing overlay. */
const WET_WORK = /\b(removal|soak)\b/i;

function isDryTreatment(name: string): boolean {
  return DRY_TREATMENT.test(name) && !WET_WORK.test(name);
}

/**
 * The in-basket cross-sell (Directory §A).
 *
 * When the basket holds anything from the MUA Glam & Asian Bridal hub and no
 * nail work yet, recommend the matching dry-treatment nail overlays so a
 * bridal client can finish the look in the same appointment. Anything else
 * returns nothing — the slider only appears when it is relevant.
 *
 * Dry-treatment matches come first, then any other nail service, cheapest
 * first within each group; at most `limit` are returned.
 */
export function crossSellFor(
  basketCategories: readonly string[],
  candidates: readonly CrossSellCandidate[],
  basketIds: readonly string[] = [],
  limit = 4,
): CrossSellCandidate[] {
  const hasBridal = basketCategories.includes(MUA_BRIDAL_HUB);
  const hasNails = basketCategories.includes(NAILS_HUB);
  if (!hasBridal || hasNails) return [];

  return candidates
    .filter(
      (candidate) =>
        candidate.category === NAILS_HUB && !basketIds.includes(candidate.id),
    )
    .sort(
      (a, b) =>
        Number(isDryTreatment(b.name)) - Number(isDryTreatment(a.name)) ||
        a.priceMinor - b.priceMinor,
    )
    .slice(0, limit);
}

/**
 * Short customer-facing groups for a storefront's category buttons: a
 * customer choosing a service thinks "hair" or "makeup", not the hub's name.
 */
const MENU_GROUPS: Record<string, string> = {
  "Afro & Textured": "Hair",
  [MUA_BRIDAL_HUB]: "Makeup",
  [NAILS_HUB]: "Nails",
  "Massage & Wellness": "Massage",
};

/** The storefront group a Service.category belongs to; unknown ones stand alone. */
export function menuGroup(category: string): string {
  return MENU_GROUPS[category] ?? category;
}

/** The groups a menu covers, in menu order, each once. */
export function menuGroups(categories: readonly string[]): string[] {
  return [...new Set(categories.map(menuGroup))];
}
