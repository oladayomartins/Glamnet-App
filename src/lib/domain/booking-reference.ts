/**
 * The booking reference people quote to support, e.g. "BK-7K3Q9P2M".
 *
 * It is the end of the booking's id, so it needs no column of its own and
 * any booking already has one. Eight characters of a cuid's random tail make
 * a clash between two bookings vanishingly rare, and when one does happen the
 * sender's own bookings break the tie (resolveBookingRef).
 */
export const BOOKING_REFERENCE_LENGTH = 8;

export function bookingReference(bookingId: string): string {
  return `BK-${bookingId.slice(-BOOKING_REFERENCE_LENGTH).toUpperCase()}`;
}

/**
 * Read what someone typed in the "booking reference" box: the reference
 * ("BK-7K3Q9P2M", with or without the prefix, any case, hyphens or a "#"),
 * a whole booking id, or a pasted booking link. Null when it can't be
 * any of those, rather than a guess.
 */
export function parseBookingRef(raw: string): { id: string } | { suffix: string } | null {
  const text = raw.trim();
  if (!text) return null;

  const linked = /\/bookings\/([a-z0-9]{20,40})(?:[/?#]|$)/i.exec(text);
  if (linked) return { id: linked[1].toLowerCase() };

  // Words ("my booking on Friday") stay out: only hyphens are dropped inside.
  const bare = text.replace(/^#/, "").replace(/^bk[\s-]*/i, "").replace(/-/g, "").toLowerCase();
  if (!/^[a-z0-9]+$/.test(bare)) return null;
  if (bare.length >= 20 && bare.length <= 40) return { id: bare };
  // Shorter: the reference, or the end of an id someone copied part of.
  if (bare.length >= 6) return { suffix: bare };
  return null;
}
