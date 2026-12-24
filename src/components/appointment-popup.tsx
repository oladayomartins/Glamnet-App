"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarBlank, CaretUp, ChatCircleDots, LockKey, MapPin, Warning, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import { ClientStepButtons } from "@/components/client-step-buttons";
import { BOOKING_CHANGED } from "@/components/live-booking";
import { Directions } from "@/components/directions";
import { useActionBarShowing } from "@/components/pwa/install-banner";
import type { ActiveAppointment } from "@/lib/server/active-appointments";

const LIVE_MS = 12_000;
const QUIET_MS = 120_000;
const SEEN_KEY = "glamnet:appointment-popup-seen";
/** Paying or signing in: the bar stays, but nothing opens over it by itself. */
const QUIET_PATHS = [/^\/book(\/|$)/, /^\/pro\//, /^\/sign-(in|up)/, /^\/auth/, /^\/gift-vouchers/];

/** The two moments worth opening for unasked: the job is under way, and the PIN is ready. */
function momentOf(appointment: ActiveAppointment): string | null {
  if (appointment.pin) return `${appointment.id}:pin:${appointment.pinIssuedAt}`;
  return appointment.underWay ? `${appointment.id}:under-way` : null;
}

function seenMoments(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

function markSeen(moment: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify([...seenMoments(), moment].slice(-20)));
  } catch {
    // Storage blocked: the ref in the component still stops a repeat on this visit.
  }
}

/** Typing, or already in another popup: not the time to open one. */
function busyElsewhere(): boolean {
  const focused = document.activeElement;
  return (
    document.querySelector("dialog[open]") !== null ||
    (focused instanceof HTMLElement && (focused.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(focused.tagName)))
  );
}

/**
 * The customer's appointment, one tap away on every page while it is on: a
 * bar at the bottom of the screen, opening a sheet with the PIN, the address,
 * the times and a way to reach the vendor.
 *
 * It opens by itself once when the job gets under way and once when the PIN
 * is ready. Then the PIN stays covered until tapped: giving it is final, and
 * the phone may be lying where the vendor can see it.
 */
export function AppointmentPopup() {
  const router = useRouter();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const opened = useRef(new Set<string>());
  const [appointments, setAppointments] = useState<ActiveAppointment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showPin, setShowPin] = useState(false);
  const [told, setTold] = useState(0);

  const current = appointments.find((entry) => entry.id === selectedId) ?? appointments[0] ?? null;
  const active = current !== null;
  // Search and storefronts have their own bar in the same place.
  const covered = useActionBarShowing(active, "[data-action-bar]");

  const openForNews = (next: ActiveAppointment[]) => {
    if (QUIET_PATHS.some((pattern) => pattern.test(pathname)) || busyElsewhere()) return;
    const seen = seenMoments();
    for (const appointment of next) {
      const moment = momentOf(appointment);
      if (!moment || seen.includes(moment) || opened.current.has(moment)) continue;
      opened.current.add(moment);
      markSeen(moment);
      setSelectedId(appointment.id);
      setShowPin(false);
      dialog.current?.showModal();
      return;
    }
  };

  const load = useEffectEvent(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/bookings/active", { cache: "no-store" });
      if (!response.ok) {
        // Signed out, here or in another tab: nothing of theirs stays up.
        if (response.status === 401 || response.status === 403) setAppointments([]);
        return;
      }
      const next = ((await response.json()) as { appointments: ActiveAppointment[] }).appointments;
      setAppointments(next);
      openForNews(next);
    } catch {
      // Offline for a moment: keep what we have, so the PIN and address stay readable.
    }
  });

  // On every page, and again after telling the vendor something.
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [pathname, told]);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), active ? LIVE_MS : QUIET_MS);
    const onVisible = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(BOOKING_CHANGED, onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(BOOKING_CHANGED, onVisible);
    };
  }, [active]);

  // PIN given or appointment over: the sheet has nothing left to show.
  useEffect(() => {
    if (!active) dialog.current?.close();
  }, [active]);

  const close = useCallback(() => dialog.current?.close(), []);
  const open = () => {
    if (!current) return;
    const moment = momentOf(current);
    if (moment) markSeen(moment);
    setSelectedId(current.id);
    // Tapping "Show PIN" is asking to see it.
    setShowPin(true);
    dialog.current?.showModal();
  };

  return (
    <>
      {current && !covered ? (
        <div
          data-appointment-bar
          className="on-dark pointer-events-none fixed inset-x-0 bottom-[var(--glam-consent-h,0px)] z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[bottom] duration-[180ms]"
        >
          <button
            type="button"
            onClick={open}
            aria-haspopup="dialog"
            className="pointer-events-auto mx-auto flex min-h-16 w-full max-w-lg items-center gap-3 rounded-glam-lg border border-line bg-black py-2 pl-4 pr-2 text-left text-ink shadow-raised"
          >
            <span aria-hidden className="breathe h-2.5 w-2.5 shrink-0 rounded-full bg-normal" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold">{current.pin ? "Your PIN is ready" : current.headline}</span>
              <span className="block truncate text-[13px] text-ink-muted">
                {current.vendorName} · {current.dayLabel}, {current.timeLabel}
              </span>
            </span>
            <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-cta px-4 text-sm font-bold text-on-cta">
              {current.pin ? "Show PIN" : "Details"}
              <CaretUp size={14} weight="bold" aria-hidden />
            </span>
          </button>
        </div>
      ) : null}

      <dialog
        ref={dialog}
        aria-label="Your appointment"
        onClick={(event) => {
          if (event.target === dialog.current) close();
        }}
        className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-[22px] bg-canvas p-0 text-ink backdrop:bg-obsidian/60 sm:m-auto sm:max-h-[88dvh] sm:max-w-lg sm:rounded-glam"
      >
        {current ? (
          <div className="flex max-h-[92dvh] flex-col sm:max-h-[88dvh]">
            <header className="flex items-start justify-between gap-2 px-5 pt-4">
              <div className="min-w-0" aria-live="polite">
                <p className="text-[13px] font-semibold text-ink-muted">{current.flowLabel}</p>
                <h2 className="mt-1 font-display text-[1.6rem] font-extrabold leading-tight tracking-[-0.03em]">{current.headline}</h2>
                <p className="mt-1 text-[15px] text-ink-muted">{current.detail}</p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-sunken"
              >
                <X size={20} aria-hidden />
              </button>
            </header>

            <div className="space-y-3 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
              {appointments.length > 1 ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Your appointments">
                  {appointments.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      aria-pressed={entry.id === current.id}
                      onClick={() => {
                        setSelectedId(entry.id);
                        setShowPin(false);
                      }}
                      className={`min-h-11 rounded-full border px-4 text-sm ${
                        entry.id === current.id ? "border-ink bg-cta font-semibold text-on-cta" : "border-line text-ink"
                      }`}
                    >
                      {entry.vendorName}
                    </button>
                  ))}
                </div>
              ) : null}

              <PinCard appointment={current} shown={showPin} onShow={() => setShowPin(true)} />

              {current.paymentProblem ? (
                <Link
                  href={`/bookings/${current.id}`}
                  onClick={close}
                  className="flex items-center gap-2 rounded-glam-lg bg-sunken p-4 text-sm font-semibold text-warning"
                >
                  <Warning size={20} weight="fill" aria-hidden />
                  Your payment needs attention. Sort it out →
                </Link>
              ) : null}

              <ClientStepButtons
                bookingId={current.id}
                actions={current.actions}
                onDone={() => {
                  setTold((count) => count + 1);
                  router.refresh();
                }}
              />

              {current.place ? (
                <section className="rounded-glam-lg bg-sunken p-4">
                  <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted">
                    <MapPin size={16} weight="fill" aria-hidden />
                    {current.place.label}
                  </h3>
                  <p className="mt-1 text-[15px] font-semibold">{current.place.line}</p>
                  {current.place.directions ? (
                    <p className="mt-1 whitespace-pre-line text-sm text-ink-muted">{current.place.directions}</p>
                  ) : null}
                  {current.place.map ? <Directions address={current.place.line} /> : null}
                </section>
              ) : null}

              <section className="rounded-glam-lg bg-sunken p-4">
                <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted">
                  <CalendarBlank size={16} weight="fill" aria-hidden />
                  Your appointment
                </h3>
                <dl className="mt-2 space-y-1.5 text-[15px]">
                  <Detail label="Vendor">
                    {current.vendorSlug ? (
                      <Link href={`/pro/${current.vendorSlug}`} onClick={close} className="underline underline-offset-4">
                        {current.vendorName}
                      </Link>
                    ) : (
                      current.vendorName
                    )}
                  </Detail>
                  <Detail label={current.dayLabel}>
                    {current.timeLabel} ({current.durationLabel})
                  </Detail>
                  <Detail label={current.services.length === 1 ? "Service" : "Services"}>{current.services.join(", ")}</Detail>
                  <Detail label="Total">{current.totalLabel}</Detail>
                  {current.notes ? <Detail label="Your notes">{current.notes}</Detail> : null}
                </dl>
              </section>

              <div className="grid gap-2 sm:grid-cols-2">
                {current.canMessage ? (
                  <Link href={`/bookings/${current.id}#messages`} onClick={close} className={LINK_BUTTON}>
                    <ChatCircleDots size={18} aria-hidden />
                    Message vendor
                  </Link>
                ) : null}
                <Link href={`/bookings/${current.id}`} onClick={close} className={LINK_BUTTON}>
                  Full booking
                </Link>
              </div>
              <p className="text-center text-[13px] text-ink-muted">
                {current.reportByLabel ? (
                  <>
                    Something not right?{" "}
                    <Link href={`/bookings/${current.id}#report`} onClick={close} className="font-semibold text-ink underline underline-offset-4">
                      Report an issue
                    </Link>{" "}
                    by {current.reportByLabel}.
                  </>
                ) : (
                  <>
                    Need help?{" "}
                    <Link href="/support/contact" onClick={close} className="font-semibold text-ink underline underline-offset-4">
                      Contact support
                    </Link>
                  </>
                )}
              </p>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}

const LINK_BUTTON =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-sunken px-5 text-[15px] font-semibold text-ink transition duration-[180ms] hover:bg-line active:scale-[0.98]";

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </div>
  );
}

function PinCard({ appointment, shown, onShow }: { appointment: ActiveAppointment; shown: boolean; onShow: () => void }) {
  const { pin, vendorName, autoReleaseLabel } = appointment;
  return (
    <section className="on-dark rounded-glam-lg bg-black p-5 text-center text-ink ring-1 ring-line">
      <h3 className="flex items-center justify-center gap-2 text-[13px] font-semibold text-ink-muted">
        <LockKey size={16} weight="fill" aria-hidden />
        Your checkout PIN
      </h3>
      {pin && shown ? (
        <p
          data-numeric
          aria-label={`PIN ${pin.split("").join(" ")}`}
          className="mt-2 pl-[0.3em] font-mono text-6xl font-bold tracking-[0.3em]"
        >
          {pin}
        </p>
      ) : pin ? (
        <Button onClick={onShow} className="mt-3 w-full">
          Show my PIN
        </Button>
      ) : null}
      <p className="mx-auto mt-2 max-w-sm text-sm text-ink-muted">
        {pin
          ? `Only read it to ${vendorName} once you're happy. It releases your payment and is final.`
          : `Your 4-digit PIN appears here when ${vendorName} finishes. You give it to them once you're happy, to release your payment.`}
        {pin && autoReleaseLabel ? ` Without a report, payment is released automatically on ${autoReleaseLabel}.` : ""}
      </p>
    </section>
  );
}
