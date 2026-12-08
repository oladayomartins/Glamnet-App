import { describe, expect, it } from "vitest";
import { collectLinks, inlineText, parseInline, parseMarkdown, readingMinutes, safeHref, slugify, wordCount } from "../markdown";

describe("slugify", () => {
  it("makes short, lowercase, hyphenated slugs", () => {
    expect(slugify("How Much Do Knotless Braids Cost in the UK?")).toBe("how-much-do-knotless-braids-cost-in-the-uk");
    expect(slugify("Silk press & blow-dry: what’s best")).toBe("silk-press-and-blow-dry-whats-best");
    expect(slugify("  Crème brûlée  ")).toBe("creme-brulee");
  });
});

describe("safeHref", () => {
  it("keeps site paths, anchors, http(s) and mailto", () => {
    expect(safeHref("/search?q=braids")).toEqual({ href: "/search?q=braids", external: false });
    expect(safeHref("#faqs")).toEqual({ href: "#faqs", external: false });
    expect(safeHref("https://example.com/x")?.external).toBe(true);
    expect(safeHref("mailto:hello@example.com")?.external).toBe(true);
  });

  it("refuses script and protocol-relative links", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("JaVaScRiPt:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,<script>")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("/\\evil.example")).toBeNull();
  });
});

describe("parseInline", () => {
  it("parses bold, italic, code and links", () => {
    const nodes = parseInline("Book **knotless braids** in *Leeds* via [search](/search?q=braids) or `code`.");
    expect(nodes.map((node) => node.kind)).toEqual(["text", "strong", "text", "em", "text", "link", "text", "code", "text"]);
    expect(inlineText(nodes)).toBe("Book knotless braids in Leeds via search or code.");
  });

  it("drops an unsafe link but keeps its text", () => {
    const nodes = parseInline("[click me](javascript:alert(1))");
    expect(nodes.some((node) => node.kind === "link")).toBe(false);
    expect(inlineText(nodes)).toContain("click me");
  });

  it("leaves snake_case and lone asterisks alone", () => {
    expect(inlineText(parseInline("a snake_case_name and 5 * 3"))).toBe("a snake_case_name and 5 * 3");
  });
});

describe("parseMarkdown", () => {
  const source = `Intro paragraph that
wraps two lines.

## What does it cost?

- First
- Second with [a link](/salons)

1. One
2. Two

> A tip.

| Style | Price |
| --- | --- |
| Knotless | £150 |

---

### Detail
# Promoted heading
## What does it cost?`;

  const blocks = parseMarkdown(source);

  it("reads every block type", () => {
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph",
      "heading",
      "list",
      "list",
      "quote",
      "table",
      "rule",
      "heading",
      "heading",
      "heading",
    ]);
  });

  it("joins wrapped paragraph lines", () => {
    expect(blocks[0]).toMatchObject({ kind: "paragraph" });
    if (blocks[0].kind === "paragraph") expect(inlineText(blocks[0].children)).toBe("Intro paragraph that wraps two lines.");
  });

  it("never emits an h1 and keeps heading ids unique", () => {
    const headings = blocks.filter((block) => block.kind === "heading");
    expect(headings.every((heading) => heading.kind === "heading" && heading.level >= 2)).toBe(true);
    const ids = headings.map((heading) => (heading.kind === "heading" ? heading.id : ""));
    expect(ids).toEqual(["what-does-it-cost", "detail", "promoted-heading", "what-does-it-cost-2"]);
  });

  it("parses tables and ordered lists", () => {
    const table = blocks.find((block) => block.kind === "table");
    expect(table?.kind === "table" && table.rows.length).toBe(1);
    const ordered = blocks.find((block) => block.kind === "list" && block.ordered);
    expect(ordered?.kind === "list" && ordered.items.length).toBe(2);
  });

  it("collects links for the internal-link check", () => {
    expect(collectLinks(blocks)).toEqual([{ href: "/salons", external: false }]);
  });

  it("does not let raw HTML through as anything but text", () => {
    const [block] = parseMarkdown("<script>alert(1)</script>");
    expect(block.kind).toBe("paragraph");
    if (block.kind === "paragraph") expect(block.children).toEqual([{ kind: "text", text: "<script>alert(1)</script>" }]);
  });
});

describe("word counts", () => {
  it("counts words and estimates reading time", () => {
    expect(wordCount("Knotless braids — £150, 6 hours.")).toBe(5);
    expect(readingMinutes(0)).toBe(1);
    expect(readingMinutes(1100)).toBe(5);
  });
});
