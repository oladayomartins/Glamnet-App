"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";

/** Whether every word typed appears somewhere in the given fields. */
export function matches(query: string, ...fields: Array<string | null | undefined>): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/**
 * A filter box for a list that is already on the page: narrows as you type,
 * with no round trip.
 */
export function ListFilter({
  value,
  onChange,
  placeholder,
  count,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** How many rows match, shown while filtering. */
  count?: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="relative block w-full sm:w-72">
        <span className="sr-only">{placeholder}</span>
        <MagnifyingGlass size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
        <input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="min-h-11 w-full rounded-full border border-transparent bg-sunken py-2 pl-10 pr-4 text-sm text-ink outline-none transition ease-glam hover:border-line focus:border-ink focus:bg-surface [.bg-sunken_&]:bg-surface"
        />
      </label>
      {value.trim() && count !== undefined ? (
        <span className="text-xs text-ink-muted" role="status">
          {count} match{count === 1 ? "" : "es"}
        </span>
      ) : null}
    </div>
  );
}
