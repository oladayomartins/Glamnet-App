import { describe, expect, it } from "vitest";
import { specialismsLine } from "../specialisms";

describe("specialismsLine", () => {
  it("names each category with its blurb as a clause", () => {
    expect(
      specialismsLine([
        { name: "Afro & Textured", blurb: "Braids, twists and protective styling" },
        { name: "Locs & Loc Care", blurb: "Starter locs, retwists, interlocking and loc styling" },
      ]),
    ).toBe(
      "Specialisms: Afro & Textured (braids, twists and protective styling); " +
        "Locs & Loc Care (starter locs, retwists, interlocking and loc styling).",
    );
  });

  it("keeps an acronym at the start of a blurb intact", () => {
    expect(specialismsLine([{ name: "Nails", blurb: "BIAB, gel and nail overlays" }])).toBe(
      "Specialisms: Nails (BIAB, gel and nail overlays).",
    );
  });

  it("falls back to the bare name when a category has no blurb", () => {
    expect(specialismsLine([{ name: "Nails", blurb: "   " }])).toBe("Specialisms: Nails.");
  });

  it("drops a trailing full stop from a blurb rather than doubling it", () => {
    expect(specialismsLine([{ name: "Nails", blurb: "Gel and BIAB." }])).toBe(
      "Specialisms: Nails (gel and BIAB).",
    );
  });

  it("ignores a category with no name", () => {
    expect(specialismsLine([{ name: "  ", blurb: "nothing" }, { name: "Nails", blurb: "" }])).toBe(
      "Specialisms: Nails.",
    );
  });

  it("returns null when there are no categories, so the line is left out entirely", () => {
    expect(specialismsLine([])).toBeNull();
  });
});
