"use client";

import { useEffect, useEffectEvent } from "react";
import { useRouter } from "next/navigation";

const LIVE_MS = 8_000;
const QUIET_MS = 60_000;
/** Said on the window when the booking on screen has moved on (the appointment popup listens). */
export const BOOKING_CHANGED = "glamnet:booking-changed";

/**
 * Keeps an open screen in step with a booking: when the other side moves it
 * on, the page reloads its data by itself. Quiet while the tab is hidden, and
 * checks at once on coming back to it.
 */
export function LiveBooking({
  bookingId,
  version,
  live,
  onChange,
}: {
  bookingId: string;
  /** What the page was drawn from (liveVersion). */
  version: string;
  /** The appointment is happening: check every few seconds. */
  live: boolean;
  /** Also run when something changed. */
  onChange?: () => void;
}) {
  const router = useRouter();

  const check = useEffectEvent(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const response = await fetch(`/api/bookings/${bookingId}/live`, { cache: "no-store" });
      if (!response.ok) return;
      const latest = (await response.json()) as { version: string };
      if (latest.version === version) return;
      router.refresh();
      onChange?.();
    } catch {
      // Offline for a moment: the next check tries again.
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => void check(), live ? LIVE_MS : QUIET_MS);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [live]);

  // The page was redrawn from something newer, however that came about.
  useEffect(() => {
    window.dispatchEvent(new Event(BOOKING_CHANGED));
  }, [version]);

  return null;
}
