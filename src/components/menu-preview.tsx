import Link from "next/link";
import { formatDuration, formatMoney } from "@/lib/format";

export interface MenuPreviewItem {
  id: string;
  name: string;
  fromMinor: number;
  durationMinutes: number;
}

/**
 * More of a vendor's menu on their result card, so one card shows the range of
 * what they do rather than a single service. Each opens the vendor's page with
 * that service already in the basket; "+N more" opens the full menu.
 *
 * These are menu prices ("from"): the real total, short-notice rate included,
 * is worked out on the vendor's page once a time is picked.
 */
export function MenuPreview({
  slug,
  services,
  moreCount,
}: {
  /** Null when the vendor has no storefront yet: shown, but not linked. */
  slug: string | null;
  services: MenuPreviewItem[];
  /** Services on the menu beyond the ones shown here. */
  moreCount: number;
}) {
  if (services.length === 0) return null;
  const chip =
    "inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-line bg-canvas/40 px-3 text-xs text-ink transition duration-[180ms] ease-glam";
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Also on their menu</p>
      <ul className="flex flex-wrap gap-1.5">
        {services.map((service) => {
          const body = (
            <>
              <span className="truncate font-medium">{service.name}</span>
              <span className="shrink-0 text-ink-muted" data-numeric>
                {formatDuration(service.durationMinutes)} · from {formatMoney(service.fromMinor)}
              </span>
            </>
          );
          return (
            <li key={service.id} className="max-w-full">
              {slug ? (
                <Link
                  href={`/pro/${slug}?${new URLSearchParams({ via: "directory", book: service.id }).toString()}`}
                  className={`${chip} hover:border-accent-500/60`}
                >
                  {body}
                </Link>
              ) : (
                <span className={chip}>{body}</span>
              )}
            </li>
          );
        })}
        {moreCount > 0 && slug ? (
          <li>
            <Link
              href={`/pro/${slug}?via=directory#services`}
              className={`${chip} font-semibold text-accent-700 hover:border-accent-500/60`}
            >
              +{moreCount} more
            </Link>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
