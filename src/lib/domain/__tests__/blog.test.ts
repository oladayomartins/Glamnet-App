import { describe, expect, it } from "vitest";
import { isBundledCover, isPublished, mentionsKeyword, readFaqs, seoChecks, seoScore, takeawayLines, type SeoInput } from "../blog";

describe("isPublished", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("needs PUBLISHED and a date that has passed", () => {
    expect(isPublished({ status: "PUBLISHED", publishedAt: new Date("2026-12-01") }, now)).toBe(true);
    expect(isPublished({ status: "PUBLISHED", publishedAt: new Date("2026-12-09") }, now)).toBe(false);
    expect(isPublished({ status: "PUBLISHED", publishedAt: null }, now)).toBe(false);
    expect(isPublished({ status: "DRAFT", publishedAt: new Date("2026-12-01") }, now)).toBe(false);
  });
});

describe("readFaqs", () => {
  it("drops anything malformed", () => {
    expect(readFaqs(null)).toEqual([]);
    expect(readFaqs([{ question: " Q? ", answer: " A. " }, { question: "", answer: "x" }, "nope", { question: 1 }])).toEqual([
      { question: "Q?", answer: "A." },
    ]);
  });
});

describe("takeawayLines", () => {
  it("splits lines and strips bullets", () => {
    expect(takeawayLines("- one\n• two\n\n three ")).toEqual(["one", "two", "three"]);
  });
});

describe("mentionsKeyword", () => {
  it("accepts natural variations but not missing words", () => {
    expect(mentionsKeyword("What is the typical knotless braids price in the UK?", "knotless braids price uk")).toBe(true);
    expect(mentionsKeyword("Gele tying: what to expect", "gele tying near me")).toBe(true);
    expect(mentionsKeyword("Knotless braids prices", "knotless braids price uk")).toBe(false);
    expect(mentionsKeyword("anything", "")).toBe(false);
  });
});

describe("seoChecks", () => {
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
  const strong: SeoInput = {
    title: "Knotless braids price UK: what you'll really pay in 2026",
    metaTitle: "Knotless Braids Price UK (2026): What You'll Really Pay",
    metaDescription:
      "Knotless braids price UK guide: typical costs by length and size, how long they take, and how to book a verified braider near you without surprises.",
    slug: "knotless-braids-price-uk",
    focusKeyword: "knotless braids price uk",
    excerpt: "",
    summary: "One\nTwo\nThree",
    body: `The knotless braids price UK customers pay depends on length and size. ${words(820)}

## What affects the knotless braids price UK?
See [search](/search?q=knotless+braids).

## How long do knotless braids last?
Text.

## How do I book?
Use [the directory](/salons).`,
    coverImageUrl: "https://ik.imagekit.io/x/cover.jpg",
    coverImageAlt: "Knotless braids, mid-back length",
    faqs: [
      { question: "a", answer: "b" },
      { question: "c", answer: "d" },
      { question: "e", answer: "f" },
    ],
  };

  it("passes a fully optimised post", () => {
    const checks = seoChecks(strong);
    expect(checks.filter((check) => !check.ok).map((check) => check.key)).toEqual([]);
    expect(seoScore(checks)).toBe(100);
  });

  it("flags the gaps on a thin draft", () => {
    const checks = seoChecks({ ...strong, body: "Short.", faqs: [], summary: "", metaDescription: "Too short.", coverImageUrl: "" });
    const failed = checks.filter((check) => !check.ok).map((check) => check.key);
    expect(failed).toEqual(
      expect.arrayContaining(["length", "headings", "internal-links", "faqs", "summary", "description-length", "image", "intro-keyword"]),
    );
    expect(seoScore(checks)).toBeLessThan(50);
  });
});

describe("isBundledCover", () => {
  it("accepts covers shipped under /images/blog", () => {
    expect(isBundledCover("/images/blog/knotless-braids-price-uk.jpg")).toBe(true);
  });

  it("refuses anything else", () => {
    for (const url of [
      "https://evil.example/images/blog/x.jpg",
      "//evil.example/images/blog/x.jpg",
      "/images/blog/../../secret.jpg",
      "/images/blog/x.svg",
      "/images/other/x.jpg",
      "",
    ]) {
      expect(isBundledCover(url)).toBe(false);
    }
  });
});
