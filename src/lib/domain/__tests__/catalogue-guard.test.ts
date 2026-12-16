import { describe, expect, it } from "vitest";
import {
  categorySiblings,
  findDuplicateName,
  normaliseServiceName,
  type CatalogueEntry,
} from "../catalogue-guard";

const entry = (over: Partial<CatalogueEntry> & { id: string; name: string }): CatalogueEntry => ({
  category: "Afro & Textured",
  kind: "SERVICE",
  priceMinor: 10_000,
  durationMinutes: 180,
  ...over,
});

const CATALOGUE: CatalogueEntry[] = [
  entry({ id: "a", name: "Boho Knotless Braids", priceMinor: 12_000 }),
  entry({ id: "b", name: "Knotless Braids", priceMinor: 10_000 }),
  entry({ id: "c", name: "Gel Manicure", category: "Manicures & Pedicures", priceMinor: 3_500 }),
  entry({ id: "d", name: "Deep Conditioning Treatment", kind: "ADDON", priceMinor: 1_500 }),
];

describe("normaliseServiceName", () => {
  it("sets aside case, spacing and punctuation", () => {
    // "knotless" loses its trailing s to the plural rule, giving "knotles".
    // The normalised form is not meant to be readable, only consistent: both
    // sides of a comparison are reduced the same way.
    expect(normaliseServiceName("  Boho/ knotless   BRAID  ")).toBe("boho knotles braid");
  });

  it("sets aside a trailing plural, so braid matches braids", () => {
    expect(normaliseServiceName("Boho Knotless Braids")).toBe(normaliseServiceName("Boho knotless braid"));
  });

  it("leaves short words alone, so a name ending in s is not mangled", () => {
    expect(normaliseServiceName("Locs")).toBe("loc");
    expect(normaliseServiceName("SFX")).toBe("sfx");
  });

  it("is empty for a name with nothing in it", () => {
    expect(normaliseServiceName("   //  ")).toBe("");
  });
});

describe("findDuplicateName", () => {
  it("catches the real case: a near-repeat differing in case and plural", () => {
    const match = findDuplicateName("Boho knotless braid", "Afro & Textured", CATALOGUE);
    expect(match?.entry.id).toBe("a");
    expect(match?.sameCategory).toBe(true);
  });

  it("flags a clash in another category, marked as such", () => {
    const match = findDuplicateName("Gel Manicure", "Afro & Textured", CATALOGUE);
    expect(match?.entry.id).toBe("c");
    expect(match?.sameCategory).toBe(false);
  });

  it("prefers the clash inside the category being added to", () => {
    const both = [...CATALOGUE, entry({ id: "e", name: "Gel Manicure" })];
    const match = findDuplicateName("Gel manicure", "Afro & Textured", both);
    expect(match?.entry.id).toBe("e");
    expect(match?.sameCategory).toBe(true);
  });

  it("does not warn that a service renamed in place clashes with itself", () => {
    expect(findDuplicateName("Boho Knotless Braids", "Afro & Textured", CATALOGUE, "a")).toBeNull();
  });

  it("says nothing for a genuinely new name, or an empty one", () => {
    expect(findDuplicateName("Silk Press", "Afro & Textured", CATALOGUE)).toBeNull();
    expect(findDuplicateName("  ", "Afro & Textured", CATALOGUE)).toBeNull();
  });

  it("cannot catch a duplicate that shares no words — Relock beside Interlocking", () => {
    // Documented, not aspirational: this is why the form also lists siblings.
    const catalogue = [entry({ id: "r", name: "Relock", category: "Locs & Loc Care" })];
    expect(findDuplicateName("Interlocking", "Locs & Loc Care", catalogue)).toBeNull();
  });
});

describe("categorySiblings", () => {
  it("lists the category's services cheapest first", () => {
    expect(categorySiblings("Afro & Textured", CATALOGUE).map((s) => s.id)).toEqual(["d", "b", "a"]);
  });

  it("leaves out the row being edited", () => {
    expect(categorySiblings("Afro & Textured", CATALOGUE, "b").map((s) => s.id)).toEqual(["d", "a"]);
  });

  it("is empty for a category with nothing in it yet", () => {
    expect(categorySiblings("Henna & Mehndi", CATALOGUE)).toEqual([]);
  });
});
