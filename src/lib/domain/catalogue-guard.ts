/**
 * Guard rails for the admin "Add service" form.
 *
 * Every catalogue data fix made on 16 December traced back to this one
 * screen: fourteen base services saved as add-ons, and two pairs of services
 * that were the same appointment entered twice. The form took whatever it was
 * given without ever showing what the catalogue already held.
 *
 * What these guards can and cannot do is worth being exact about. A name
 * check catches a near-repeat — "Boho knotless braid" beside "Boho Knotless
 * Braids". It would NOT have caught "Relock" beside "Interlocking", which
 * share no words at all and were only spotted by reading the two
 * descriptions. That is why `categorySiblings` exists: the surest guard is
 * putting the category's existing services in front of whoever is typing.
 */

export interface CatalogueEntry {
  id: string;
  name: string;
  category: string;
  kind: "SERVICE" | "ADDON";
  priceMinor: number;
  durationMinutes: number;
}

/**
 * A name reduced to what a reader would call "the same name": case, spacing,
 * punctuation and a trailing plural set aside.
 *
 * The plural rule is deliberately crude — a trailing "s" is dropped from words
 * of four letters or more, so braid/braids and loc/locs match. lash/lashes
 * does not. A fuller stemmer would catch more and also start matching names
 * that are genuinely different, which is worse here: a false warning on every
 * other service teaches people to click past it.
 */
export function normaliseServiceName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length >= 4 && word.endsWith("s") ? word.slice(0, -1) : word))
    .join(" ");
}

export interface DuplicateMatch {
  entry: CatalogueEntry;
  /** True when the match sits in the category being added to. */
  sameCategory: boolean;
}

/**
 * The existing service a new name would duplicate, or null.
 *
 * `excludeId` is the row being edited, so renaming a service does not warn
 * that it clashes with itself.
 */
export function findDuplicateName(
  name: string,
  category: string,
  existing: readonly CatalogueEntry[],
  excludeId?: string,
): DuplicateMatch | null {
  const target = normaliseServiceName(name);
  if (!target) return null;

  const matches = existing.filter(
    (entry) => entry.id !== excludeId && normaliseServiceName(entry.name) === target,
  );
  if (matches.length === 0) return null;

  // A clash inside the category is the one that actually confuses a client.
  const inCategory = matches.find((entry) => entry.category === category);
  return inCategory
    ? { entry: inCategory, sameCategory: true }
    : { entry: matches[0], sameCategory: false };
}

/** The services already in a category, cheapest first, excluding the row being edited. */
export function categorySiblings(
  category: string,
  existing: readonly CatalogueEntry[],
  excludeId?: string,
): CatalogueEntry[] {
  return existing
    .filter((entry) => entry.category === category && entry.id !== excludeId)
    .sort((a, b) => a.priceMinor - b.priceMinor);
}
