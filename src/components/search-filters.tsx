"use client";

import { useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Crosshair, FunnelSimple, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import { whenOptions } from "@/lib/domain/when-options";
import { VENDOR_AMENITIES } from "@/lib/domain/vendor-tags";
import { RADIUS_OPTIONS, SORT_OPTIONS } from "@/lib/domain/search-sort";

export interface SearchFilterValues {
  q: string;
  location: string;
  /** The `date` parameter: "" for any day, else YYYY-MM-DD. */
  when: string;
  maxPrice: string;
  minRating: string;
  availableToday: boolean;
  /** Amenity tags the vendor must have all of. */
  tags: string[];
  /**
   * The `at` parameter, if the customer arrived with one. Not editable here —
   * it is carried so that changing a filter does not throw away the exact time
   * they picked somewhere else.
   */
  at: string;
  /** The `sort` parameter; "" is the default, best match. */
  sort: string;
  /** The `radius` parameter in miles; "" for any distance. */
  radius: string;
}

const PRICE_OPTIONS = [
  { value: "", label: "Any price" },
  { value: "4000", label: "Up to £40" },
  { value: "8000", label: "Up to £80" },
  { value: "15000", label: "Up to £150" },
];

const RATING_OPTIONS = [
  { value: "", label: "Any rating" },
  { value: "4", label: "4.0+" },
  { value: "4.5", label: "4.5+" },
];

/**
 * The sticky filter bar (§C-02).
 *
 * On a wide screen the controls sit in the bar itself. Below 640px the bar
 * collapses to a single Filters button carrying a count of what is applied,
 * and the controls move into a bottom sheet — a filter row that wraps to four
 * lines on a phone is worse than no filter row at all.
 *
 * Every change is written to the URL, so a filtered result set is a link
 * someone can send, and the server does the filtering.
 */
export function SearchFilters({
  cities,
  initial,
  hasPlace,
}: {
  cities: string[];
  initial: SearchFilterValues;
  /** Whether the search is by postcode, so distance means something. */
  hasPlace: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState("");

  // The URL is the source of truth: a back navigation, or a link carrying
  // different parameters, has to win over whatever is sitting in the inputs.
  // Adjusting during render rather than in an effect means the inputs never
  // paint one frame of stale values first.
  const signature = JSON.stringify(initial);
  const [lastSignature, setLastSignature] = useState(signature);
  if (signature !== lastSignature) {
    setLastSignature(signature);
    setValues(initial);
  }

  const activeCount = [
    initial.location,
    initial.when,
    initial.maxPrice,
    initial.minRating,
    initial.availableToday ? "1" : "",
    initial.radius,
    ...initial.tags,
  ].filter(Boolean).length;

  // Built once per render from the current clock, in UK time — see
  // when-options.ts for why not the browser's.
  const days = whenOptions(new Date());

  const apply = (next: SearchFilterValues) => {
    setValues(next);
    const params = new URLSearchParams();
    if (next.q.trim()) params.set("q", next.q.trim());
    if (next.location) params.set("location", next.location);
    if (next.when) params.set("date", next.when);
    // Carried, not edited. Rebuilding the query from scratch used to drop the
    // customer's chosen time the moment they touched any other filter.
    if (next.at) params.set("at", next.at);
    if (next.maxPrice) params.set("maxPrice", next.maxPrice);
    if (next.minRating) params.set("minRating", next.minRating);
    if (next.availableToday) params.set("availableToday", "1");
    if (next.tags.length > 0) params.set("tags", next.tags.join(","));
    if (next.sort) params.set("sort", next.sort);
    // A radius only means something around a postcode.
    if (next.radius && next.location) params.set("radius", next.radius);
    router.push(`/search?${params.toString()}`);
  };

  // Enter searches, as in any search box. It used to wait for the field to
  // lose focus, so pressing Enter after a new search did nothing.
  const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    apply(values);
    event.currentTarget.blur();
  };

  // The home page searches by postcode area ("S1"), not by city. Without its
  // own option the select fell back to "Anywhere" while the results were in
  // fact filtered to S1 — so the page looked as if the search was ignored.
  const isCity = cities.some((city) => city.toLowerCase() === values.location.toLowerCase());
  const whereOptions = [
    { value: "", label: "Anywhere" },
    ...(values.location && !isCity ? [{ value: values.location, label: `Near ${values.location.toUpperCase()}` }] : []),
    ...cities.map((city) => ({ value: city, label: city })),
  ];

  // "Near me": the browser's location, turned into the nearest postcode by
  // the same lookup the booking form uses. The coordinates are not stored;
  // only the postcode goes into the URL, and results then come nearest first.
  const nearMe = () => {
    setLocateError("");
    if (!navigator.geolocation) {
      setLocateError("This browser can't share your location. Pick an area instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const response = await fetch(`/api/geo/reverse?lat=${coords.latitude}&lng=${coords.longitude}`);
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error?.message);
          const place: { postcode: string | null; outcode: string } = payload.place;
          apply({ ...values, location: place.postcode ?? place.outcode, radius: "", sort: values.sort || "distance" });
        } catch (cause) {
          setLocateError(cause instanceof Error && cause.message ? cause.message : "We couldn't find where you are.");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocateError("Location is switched off. Pick an area instead.");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const sortOptions = SORT_OPTIONS.filter((option) => hasPlace || !option.needsPlace).map((option) => ({
    value: option.value === "relevance" ? "" : option.value,
    label: `Sort: ${option.label}`,
  }));

  const controls = (
    <>
      {/* Wide enough to read the search back: a long service name squeezed
          to two letters looked as if the search had been dropped. */}
      <label className="min-w-[14rem] flex-1 sm:basis-72">
        <span className="sr-only">Service</span>
        <input
          type="search"
          enterKeyHint="search"
          value={values.q}
          onChange={(event) => setValues({ ...values, q: event.target.value })}
          onKeyDown={submitOnEnter}
          onBlur={() => values.q !== initial.q && apply(values)}
          placeholder="Braids, bridal makeup, gele…"
          className="min-h-12 w-full rounded-full border border-transparent bg-sunken px-4 text-[15px] text-ink outline-none transition duration-[180ms] ease-glam hover:border-line focus:border-ink focus:bg-surface"
        />
      </label>

      <Select
        label="When"
        value={values.when}
        onChange={(when) =>
          // Choosing a day supersedes an exact time from a previous search,
          // and "Available today" as well: three ways of saying when, two of
          // them now stale, would filter each other down to nothing.
          apply({ ...values, when, at: "", availableToday: false })
        }
        options={days}
      />

      <Select
        label="Where"
        value={values.location}
        // A new area starts with no radius: "within 1 mile" of somewhere else
        // is a different question.
        onChange={(location) => apply({ ...values, location, radius: "" })}
        options={whereOptions}
      />

      <button
        type="button"
        onClick={nearMe}
        disabled={locating}
        className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full bg-sunken px-4 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98] disabled:opacity-60"
      >
        <Crosshair size={15} weight="light" aria-hidden />
        {locating ? "Finding you…" : "Near me"}
      </button>

      {/* Only offered once there is a postcode to measure from. */}
      {hasPlace ? (
        <Select
          label="Distance"
          value={values.radius}
          onChange={(radius) => apply({ ...values, radius })}
          options={[...RADIUS_OPTIONS]}
        />
      ) : null}

      <Select
        label="Sort by"
        value={values.sort}
        onChange={(sort) => apply({ ...values, sort })}
        options={sortOptions}
      />

      <Select
        label="Price"
        value={values.maxPrice}
        onChange={(maxPrice) => apply({ ...values, maxPrice })}
        options={PRICE_OPTIONS}
      />

      <Select
        label="Rating"
        value={values.minRating}
        onChange={(minRating) => apply({ ...values, minRating })}
        options={RATING_OPTIONS}
      />

      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3 text-sm font-medium text-ink">
        <input
          type="checkbox"
          checked={values.availableToday}
          onChange={(event) =>
            apply({ ...values, availableToday: event.target.checked })
          }
          className="size-4 accent-[var(--glam-ink)]"
        />
        Available today
      </label>

      {/* Amenity tags. Toggles rather than a select: they combine, and a
          customer reads "female-only, parking" faster as two lit chips than
          as a multi-select they have to open. */}
      {VENDOR_AMENITIES.map(({ value, label }) => {
        const on = values.tags.includes(value);
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            onClick={() =>
              apply({
                ...values,
                tags: on
                  ? values.tags.filter((tag) => tag !== value)
                  : [...values.tags, value],
              })
            }
            className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold transition duration-[180ms] ease-glam active:scale-[0.98] ${
              on ? "bg-cta text-on-cta" : "bg-sunken text-ink hover:bg-line"
            }`}
          >
            {label}
          </button>
        );
      })}
    </>
  );

  return (
    <div className="sticky top-[61px] z-10 -mx-4 border-b border-line bg-canvas/92 px-4 py-4 backdrop-blur">
      {/* Wide: the controls are the bar. */}
      <div className="hidden flex-wrap items-center gap-2 sm:flex">{controls}</div>

      {locateError ? (
        <p role="alert" className="mt-2 text-sm text-emergency-ink">
          {locateError}
        </p>
      ) : null}

      {/* Narrow: one button, with what is applied counted on it. */}
      <div className="flex items-center gap-2 sm:hidden">
        <label className="flex-1">
          <span className="sr-only">Service</span>
          <input
            type="search"
            enterKeyHint="search"
            value={values.q}
            onChange={(event) => setValues({ ...values, q: event.target.value })}
            onKeyDown={submitOnEnter}
            onBlur={() => values.q !== initial.q && apply(values)}
            placeholder="Braids, bridal makeup, gele…"
            className="min-h-12 w-full rounded-full border border-transparent bg-sunken px-4 text-[15px] text-ink outline-none transition duration-[180ms] ease-glam focus:border-ink focus:bg-surface"
          />
        </label>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex min-h-12 items-center gap-2 rounded-full bg-cta px-5 text-sm font-semibold text-on-cta active:scale-[0.98]"
        >
          <FunnelSimple size={16} weight="light" aria-hidden />
          Filters
          {activeCount > 0 ? (
            <span
              data-numeric
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-on-cta px-1 text-[11px] font-bold text-cta"
            >
              {activeCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* Portalled to <body>: the bar's backdrop-blur makes it the containing
          block for fixed children, so rendered in place the "full-screen"
          sheet was clipped to the bar and its top controls slid under the
          header. Only ever open after a tap, so document exists. */}
      {sheetOpen ? createPortal(
        <div className="fixed inset-0 z-40 sm:hidden">
          <button
            type="button"
            aria-label="Close filters"
            onClick={() => setSheetOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <div
            role="dialog"
            aria-label="Filters"
            className="safe-bottom absolute inset-x-0 bottom-0 max-h-[85dvh] space-y-3 overflow-y-auto overscroll-contain rounded-t-glam-lg border-t border-line bg-surface p-4 shadow-raised"
          >
            <div className="flex items-center justify-between">
              <p className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
                Filters
              </p>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close filters"
                className="tap-44 text-ink-muted"
              >
                <X size={20} weight="light" />
              </button>
            </div>
            <div className="flex flex-col gap-3">{controls}</div>
            <Button className="w-full" onClick={() => setSheetOpen(false)}>
              Show results
            </Button>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 w-full rounded-full border border-transparent bg-sunken px-4 text-[15px] text-ink outline-none transition duration-[180ms] ease-glam hover:border-line focus:border-ink focus:bg-surface sm:w-auto"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
