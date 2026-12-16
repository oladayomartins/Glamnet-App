import { describe, expect, it } from "vitest";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_TITLE } from "../site";

/**
 * Lengths, because the cost of getting these wrong is invisible: an overlong
 * title or description is not an error, it is just quietly cut in the search
 * result, and the words past the cut are never read by anyone.
 */
describe("search-facing copy", () => {
  it("keeps the title inside Google's cut", () => {
    expect(SITE_TITLE.length).toBeLessThanOrEqual(60);
  });

  it("keeps the meta description inside Google's cut", () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });

  it("leads the title with the brand, so it reads as GLAMNET's", () => {
    expect(SITE_TITLE.startsWith(SITE_NAME)).toBe(true);
  });

  it("says where it operates, since the audience searches locally", () => {
    expect(SITE_TITLE).toContain("UK");
  });

  it("does not end the tagline with a full stop, because it is reused mid-sentence", () => {
    // llms.ts lower-cases it into a sentence and adds its own full stop.
    expect(SITE_TAGLINE.endsWith(".")).toBe(false);
  });
});
