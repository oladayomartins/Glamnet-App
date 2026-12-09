import Link from "next/link";
import type { ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "@/lib/domain/markdown";

/**
 * Renders the blog's Markdown dialect (see lib/domain/markdown.ts) as React
 * elements. No HTML string is ever injected, so the content cannot carry a
 * script. Works in server and client components alike: the admin preview and
 * the public page render through this same component.
 */
export function Markdown({ source, blocks }: { source?: string; blocks?: Block[] }) {
  const parsed = blocks ?? parseMarkdown(source ?? "");
  return <div className="space-y-5 text-[16px] leading-[1.75] text-ink">{parsed.map(renderBlock)}</div>;
}

function renderInline(nodes: Inline[], keyPrefix = "i"): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.kind) {
      case "text":
        return node.text;
      case "strong":
        return (
          <strong key={key} className="font-semibold text-ink">
            {renderInline(node.children, key)}
          </strong>
        );
      case "em":
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case "code":
        return (
          <code key={key} className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[0.88em]">
            {node.text}
          </code>
        );
      case "link": {
        const className = "font-semibold text-accent-700 underline decoration-accent-500/40 underline-offset-2 hover:decoration-accent-500";
        return node.external ? (
          <a key={key} href={node.href} className={className} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children, key)}
          </a>
        ) : (
          <Link key={key} href={node.href} className={className}>
            {renderInline(node.children, key)}
          </Link>
        );
      }
    }
  });
}

function renderBlock(block: Block, index: number): ReactNode {
  const key = `b-${index}`;
  switch (block.kind) {
    case "heading": {
      const className =
        block.level === 2
          ? "scroll-mt-24 pt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink"
          : block.level === 3
            ? "scroll-mt-24 pt-2 font-display text-xl font-semibold text-ink"
            : "scroll-mt-24 font-semibold text-ink";
      const Tag = `h${block.level}` as "h2" | "h3" | "h4";
      return (
        <Tag key={key} id={block.id} className={className}>
          {renderInline(block.children, key)}
        </Tag>
      );
    }
    case "paragraph":
      return <p key={key}>{renderInline(block.children, key)}</p>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          key={key}
          className={`space-y-2 pl-6 marker:text-accent-500 ${block.ordered ? "list-decimal marker:font-semibold" : "list-disc"}`}
        >
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex} className="pl-1">
              {renderInline(item, `${key}-${itemIndex}`)}
            </li>
          ))}
        </Tag>
      );
    }
    case "quote":
      return (
        <blockquote key={key} className="rounded-glam border-l-4 border-accent-500 bg-sunken px-5 py-4 text-ink">
          {renderInline(block.children, key)}
        </blockquote>
      );
    case "table":
      return (
        <div key={key} className="overflow-x-auto rounded-glam border border-line">
          <table className="w-full min-w-[28rem] border-collapse text-left text-[15px]">
            <thead className="bg-sunken">
              <tr>
                {block.header.map((cell, cellIndex) => (
                  <th key={cellIndex} scope="col" className="px-4 py-2.5 font-semibold text-ink">
                    {renderInline(cell, `${key}-h${cellIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-4 py-2.5 align-top text-ink">
                      {renderInline(cell, `${key}-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr key={key} className="border-line" />;
  }
}
