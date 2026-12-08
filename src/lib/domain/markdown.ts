/**
 * A small, safe Markdown dialect for blog posts.
 *
 * Posts are written in the admin console, so the markup only has to cover
 * what an article needs: headings, paragraphs, lists, quotes, tables, rules,
 * and bold / italic / code / links inline. It parses to plain data that the
 * <Markdown> component turns into React elements. There is deliberately no
 * raw-HTML pass-through: nothing an editor types can become a script tag,
 * and a link is only ever a same-site path, http(s) or mailto.
 *
 * Pure and dependency-free so the editor can preview in the browser with the
 * exact parser the public page renders with.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "em"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; external: boolean; children: Inline[] };

export type Block =
  | { kind: "heading"; level: 2 | 3 | 4; id: string; text: string; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "quote"; children: Inline[] }
  | { kind: "table"; header: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };

/** "Knotless braids: the cost?" → "knotless-braids-the-cost". */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/**
 * The href a link may have, or null. Same-site paths, anchors, http(s) and
 * mailto only: `javascript:` and friends are dropped and the text kept.
 */
export function safeHref(raw: string): { href: string; external: boolean } | null {
  const href = raw.trim();
  if (!href) return null;
  if (href.startsWith("#")) return { href, external: false };
  if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) {
    return { href, external: false };
  }
  if (/^mailto:[^\s]+$/i.test(href)) return { href, external: true };
  try {
    const url = new URL(href);
    if (url.protocol === "https:" || url.protocol === "http:") return { href: url.toString(), external: true };
  } catch {
    // fall through
  }
  return null;
}

// --- Inline --------------------------------------------------------------------

/**
 * Inline markup, left to right. Each construct needs its closing marker on
 * the same block; an unmatched `*` or `[` is just text.
 */
export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ kind: "text", text });
    text = "";
  };

  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);

    // Backslash escape: \* \_ \[ \` \\
    if (rest[0] === "\\" && rest.length > 1 && "*_[]()`\\#|>-".includes(rest[1])) {
      text += rest[1];
      i += 2;
      continue;
    }

    if (rest[0] === "`") {
      const end = rest.indexOf("`", 1);
      if (end > 1) {
        flush();
        out.push({ kind: "code", text: rest.slice(1, end) });
        i += end + 1;
        continue;
      }
    }

    if (rest.startsWith("**") || rest.startsWith("__")) {
      const marker = rest.slice(0, 2);
      const end = rest.indexOf(marker, 2);
      if (end > 2) {
        flush();
        out.push({ kind: "strong", children: parseInline(rest.slice(2, end)) });
        i += end + 2;
        continue;
      }
    }

    if ((rest[0] === "*" || rest[0] === "_") && rest[1] !== " " && rest[1] !== rest[0]) {
      const marker = rest[0];
      // `_` only opens at a word boundary, so snake_case stays as typed.
      const opensHere = marker === "*" || i === 0 || /[\s(]/.test(source[i - 1]);
      const end = rest.indexOf(marker, 1);
      if (opensHere && end > 1 && rest[end - 1] !== " ") {
        flush();
        out.push({ kind: "em", children: parseInline(rest.slice(1, end)) });
        i += end + 1;
        continue;
      }
    }

    if (rest[0] === "[") {
      const match = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
      if (match) {
        flush();
        const target = safeHref(match[2]);
        const children = parseInline(match[1]);
        if (target) out.push({ kind: "link", href: target.href, external: target.external, children });
        else out.push(...children);
        i += match[0].length;
        continue;
      }
    }

    text += rest[0];
    i += 1;
  }
  flush();
  return out;
}

/** The visible text of inline content, markup removed. */
export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((node) =>
      node.kind === "text" || node.kind === "code" ? node.text : inlineText(node.children),
    )
    .join("");
}

// --- Blocks --------------------------------------------------------------------

const HEADING = /^(#{2,4})\s+(.+?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function tableCells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < row.length; i += 1) {
    if (row[i] === "\\" && row[i + 1] === "|") {
      cell += "|";
      i += 1;
    } else if (row[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += row[i];
    }
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * Markdown → blocks. A level-one `#` heading is read as a level two: the page
 * title is the only h1 an article should have.
 */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", children: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };

  const uniqueId = (text: string) => {
    const base = slugify(text) || "section";
    const seen = usedIds.get(base) ?? 0;
    usedIds.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      flushParagraph();
      i += 1;
      continue;
    }

    const heading = HEADING.exec(line) ?? /^(#)\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      const level = Math.max(2, Math.min(4, heading[1].length)) as 2 | 3 | 4;
      const children = parseInline(heading[2]);
      const text = inlineText(children);
      blocks.push({ kind: "heading", level, id: uniqueId(text), text, children });
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      flushParagraph();
      blocks.push({ kind: "rule" });
      i += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      flushParagraph();
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoted.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "quote", children: parseInline(quoted.join(" ").trim()) });
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1])) {
      flushParagraph();
      const header = tableCells(line);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = tableCells(lines[i]);
        rows.push(header.map((_, index) => parseInline(cells[index] ?? "")));
        i += 1;
      }
      blocks.push({ kind: "table", header: header.map((cell) => parseInline(cell)), rows });
      continue;
    }

    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = !bullet;
      const pattern = ordered ? NUMBERED : BULLET;
      const items: string[] = [];
      while (i < lines.length) {
        const item = pattern.exec(lines[i]);
        if (item) {
          items.push(item[1]);
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length > 0) {
          // An indented continuation line belongs to the item above.
          items[items.length - 1] += ` ${lines[i].trim()}`;
        } else {
          break;
        }
        i += 1;
      }
      blocks.push({ kind: "list", ordered, items: items.map((item) => parseInline(item)) });
      continue;
    }

    paragraph.push(line.trim());
    i += 1;
  }
  flushParagraph();
  return blocks;
}

/** Every word a reader sees, for counts and plain-text excerpts. */
export function blocksText(blocks: Block[]): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case "heading":
          return block.text;
        case "paragraph":
        case "quote":
          return inlineText(block.children);
        case "list":
          return block.items.map(inlineText).join("\n");
        case "table":
          return [block.header, ...block.rows].map((row) => row.map(inlineText).join(" ")).join("\n");
        case "rule":
          return "";
      }
    })
    .filter(Boolean)
    .join("\n\n");
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Minutes to read at an unhurried 220 words a minute, never under one. */
export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 220));
}

/** Links in the content, for the editor's internal-linking check. */
export function collectLinks(blocks: Block[]): { href: string; external: boolean }[] {
  const links: { href: string; external: boolean }[] = [];
  const walk = (nodes: Inline[]) => {
    for (const node of nodes) {
      if (node.kind === "link") links.push({ href: node.href, external: node.external });
      if (node.kind === "strong" || node.kind === "em" || node.kind === "link") walk(node.children);
    }
  };
  for (const block of blocks) {
    if (block.kind === "heading" || block.kind === "paragraph" || block.kind === "quote") walk(block.children);
    if (block.kind === "list") block.items.forEach(walk);
    if (block.kind === "table") [block.header, ...block.rows].forEach((row) => row.forEach(walk));
  }
  return links;
}
