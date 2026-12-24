"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Star } from "@phosphor-icons/react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { Button, SectionTitle } from "@/components/ui";
import { loadStripeClient } from "@/components/stripe-loader";
import { track } from "@/lib/analytics";
import { formatMoney } from "@/lib/format";

const STARS = [1, 2, 3, 4, 5];
const TIP_PRESETS = [500, 1000, 2000];

/** A tip payment opened on the server, for the card form in the page. */
interface OpenTip {
  /** Null when payments are simulated: it is already paid. */
  clientSecret: string | null;
  amountMinor: number;
}

/** Open a tip payment. Throws with the server's message when it can't. */
async function startTip(bookingId: string, amountMinor: number): Promise<OpenTip> {
  const response = await fetch(`/api/bookings/${bookingId}/tip`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountMinor }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message ?? "Could not start the tip payment.");
  }
  track("tip_started", { amount_minor: amountMinor });
  return { clientSecret: payload.clientSecret ?? null, amountMinor: payload.amountMinor ?? amountMinor };
}

/** Where the page confirms a tip with Stripe and records it. */
const paidUrl = (bookingId: string) => `/bookings/${bookingId}?tip=paid`;

/**
 * The card form for a tip, in the page. Card details go to Stripe's own
 * fields; the tip is recorded server-side once Stripe says it's paid.
 */
function TipPayment({
  bookingId,
  tip,
  firstName,
  onPaid,
  onSkip,
  skipLabel,
}: {
  bookingId: string;
  tip: OpenTip & { clientSecret: string };
  firstName: string;
  onPaid: () => void;
  onSkip: () => void;
  skipLabel: string;
}) {
  const promise = useMemo(() => loadStripeClient(), []);
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">
        <span className="font-semibold">Tip {formatMoney(tip.amountMinor)}</span>
        <span className="block text-xs text-ink-muted">100% goes to {firstName}.</span>
      </p>
      {promise ? (
        <Elements stripe={promise} options={{ clientSecret: tip.clientSecret, appearance: { theme: "night" } }}>
          <TipCardForm bookingId={bookingId} amountMinor={tip.amountMinor} onPaid={onPaid} />
        </Elements>
      ) : (
        <p role="alert" className="rounded-glam border-l-4 border-warning bg-surface p-3 text-sm text-ink">
          Card payments are not configured on this deployment (NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing).
        </p>
      )}
      <button
        type="button"
        onClick={onSkip}
        className="tap-44 w-full text-center text-xs text-ink-muted hover:text-ink"
      >
        {skipLabel}
      </button>
    </div>
  );
}

function TipCardForm({ bookingId, amountMinor, onPaid }: { bookingId: string; amountMinor: number; onPaid: () => void }) {
  const stripeClient = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stripeClient || !elements) return;
    setBusy(true);
    setError(null);
    try {
      // Cards pay in place; only a bank that needs its own approval page
      // leaves, and it sends the customer back to the same confirmation.
      const { error: confirmError } = await stripeClient.confirmPayment({
        elements,
        confirmParams: { return_url: `${window.location.origin}${paidUrl(bookingId)}` },
        redirect: "if_required",
      });
      if (confirmError) throw new Error(confirmError.message ?? "Your tip didn't go through.");
      onPaid();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your tip didn't go through.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <PaymentElement />
      <Button type="submit" disabled={busy || !stripeClient} className="w-full">
        {busy ? "Paying…" : `Pay ${formatMoney(amountMinor)} tip`}
      </Button>
      {error ? (
        <p role="alert" className="rounded-glam border-l-4 border-warning bg-surface p-3 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** The tip buttons, shared by the review and the stand-alone tip card. */
function TipPicker({
  firstName,
  value,
  onChange,
  allowNone = false,
}: {
  firstName: string;
  value: number;
  onChange: (amount: number) => void;
  /** Offer "No tip" too, where the tip is one choice among others. */
  allowNone?: boolean;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">
        Add a tip <span className="text-ink-muted">— 100% goes to {firstName}</span>
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {(allowNone ? [0, ...TIP_PRESETS] : TIP_PRESETS).map((amount) => (
          <button
            key={amount}
            type="button"
            aria-pressed={value === amount}
            onClick={() => onChange(amount)}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              value === amount ? "border-ink bg-cta font-semibold text-on-cta" : "border-line text-ink-muted"
            }`}
          >
            {amount === 0 ? "No tip" : formatMoney(amount)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const SKIPPED_PREFIX = "glamnet:review-skipped:";
const SKIPPED_EVENT = "glamnet:review-skipped";

function readSkipped(bookingId: string): boolean {
  try {
    return window.localStorage.getItem(SKIPPED_PREFIX + bookingId) === "1";
  } catch {
    return false;
  }
}

function subscribeSkipped(onChange: () => void) {
  window.addEventListener(SKIPPED_EVENT, onChange);
  return () => window.removeEventListener(SKIPPED_EVENT, onChange);
}

const QUIET_BUTTON = "tap-44 text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink";

/**
 * Once the job is paid for: a review and a tip, both optional (§C-10).
 *
 * Each star is its own 44px target — a five-star strip squeezed into one row
 * of 20px glyphs is the classic way to receive a three when someone meant a
 * four. The payment was released by the PIN, so nothing here holds it up, and
 * "Skip" puts the card away for good.
 *
 * The tip is its own payment: choosing one opens a card form in the card's
 * place once any rating is saved. Someone who chose no tip isn't asked for an
 * amount again; a small link is there if they change their mind.
 *
 * The page shows this same component before and after the review is saved, so
 * the page refreshing itself keeps an open tip form on screen.
 */
export function AfterJob({
  bookingId,
  providerName,
  reviewed,
  tipped,
}: {
  bookingId: string;
  providerName: string;
  /** The review is in. */
  reviewed: boolean;
  tipped: boolean;
}) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [note, setNote] = useState("");
  const [tipMinor, setTipMinor] = useState(0);
  const [saved, setSaved] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tip, setTip] = useState<(OpenTip & { clientSecret: string }) | null>(null);
  const skipped = useSyncExternalStore(subscribeSkipped, () => readSkipped(bookingId), () => false);

  const firstName = providerName.split(/\s+/)[0] || providerName;
  const isReviewed = reviewed || saved;

  const payTip = async () => {
    const opened = await startTip(bookingId, tipMinor);
    if (opened.clientSecret) setTip({ ...opened, clientSecret: opened.clientSecret });
    else router.push(paidUrl(bookingId));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    let justSaved = false;
    try {
      if (!isReviewed && rating > 0) {
        const response = await fetch(`/api/bookings/${bookingId}/review`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rating, note }),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error?.message ?? "Could not save your rating.");
        }
        track("review_submitted", { rating, has_note: note.trim().length > 0 });
        justSaved = true;
        setSaved(true);
      }
      if (tipMinor > 0) await payTip();
      else router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "That did not work. Please try again.";
      // The rating stands: keep the tip open to try again on its own.
      if (justSaved) setTipOpen(true);
      setError(justSaved ? `Your rating is saved, but the tip didn't go through. ${message}` : message);
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    try {
      window.localStorage.setItem(SKIPPED_PREFIX + bookingId, "1");
    } catch {
      // Storage blocked: the card is simply offered again next time.
    }
    setReopened(false);
    window.dispatchEvent(new Event(SKIPPED_EVENT));
  };

  const problem = error ? (
    <p role="alert" className="mt-3 text-sm text-warning">
      {error}
    </p>
  ) : null;

  if (tip && !tipped) {
    return (
      <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
        <SectionTitle>{isReviewed ? "Thanks for your review" : `Say thanks to ${firstName}`}</SectionTitle>
        <TipPayment
          bookingId={bookingId}
          tip={tip}
          firstName={firstName}
          onPaid={() => router.push(paidUrl(bookingId))}
          onSkip={() => {
            setTip(null);
            setTipMinor(0);
            setTipOpen(false);
            router.refresh();
          }}
          skipLabel="Skip the tip"
        />
      </div>
    );
  }

  if (isReviewed) {
    if (tipped) return null;
    if (!tipOpen) {
      return (
        <p className="text-center">
          <button
            type="button"
            className={QUIET_BUTTON}
            onClick={() => {
              setTipMinor(0);
              setTipOpen(true);
            }}
          >
            Add a tip for {firstName}
          </button>
        </p>
      );
    }
    return (
      <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
        <SectionTitle>Say thanks to {firstName}</SectionTitle>
        <TipPicker firstName={firstName} value={tipMinor} onChange={setTipMinor} />
        {tipMinor > 0 ? (
          <Button onClick={submit} disabled={busy} className="mt-4 w-full">
            {busy ? "Opening…" : `Tip ${formatMoney(tipMinor)}`}
          </Button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            setTipOpen(false);
            setError(null);
          }}
          className="tap-44 mt-4 w-full text-center text-sm text-ink-muted hover:text-ink"
        >
          No thanks
        </button>
        {problem}
      </div>
    );
  }

  if (skipped && !reopened) {
    return (
      <p className="text-center">
        <button type="button" className={QUIET_BUTTON} onClick={() => setReopened(true)}>
          Leave a review{tipped ? "" : " or tip"}
        </button>
      </p>
    );
  }

  const shown = hovered || rating;
  const needsStars = rating === 0 && note.trim().length > 0;
  return (
    <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
      <SectionTitle hint="Optional">How did it go?</SectionTitle>

      <div
        className="flex gap-1"
        role="radiogroup"
        aria-label={`Rate ${providerName} out of five`}
        onMouseLeave={() => setHovered(0)}
      >
        {STARS.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
            onClick={() => setRating(value)}
            onMouseEnter={() => setHovered(value)}
            className="flex h-11 w-11 items-center justify-center rounded-full transition duration-[180ms] ease-glam active:scale-[0.98] hover:bg-line"
          >
            <Star
              size={26}
              weight={value <= shown ? "fill" : "light"}
              className={value <= shown ? "text-accent-500" : "text-ink-muted"}
              aria-hidden
            />
          </button>
        ))}
      </div>

      <label className="mt-4 block">
        <span className="text-sm font-medium text-ink">Anything to add?</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          maxLength={2_000}
          placeholder={`How was your appointment with ${providerName}?`}
          className="mt-1 w-full rounded-glam-input border border-line bg-surface px-3 py-2 text-[15px] outline-none transition duration-[180ms] focus:border-ink"
        />
      </label>

      {tipped ? null : (
        <div className="mt-4">
          <TipPicker firstName={firstName} value={tipMinor} onChange={setTipMinor} allowNone />
        </div>
      )}

      <Button onClick={submit} disabled={busy || needsStars || (rating === 0 && tipMinor === 0)} className="mt-4 w-full">
        {busy
          ? "Saving…"
          : tipMinor > 0
            ? `${rating > 0 ? "Submit and tip" : "Tip"} ${formatMoney(tipMinor)}`
            : "Submit review"}
      </Button>
      {needsStars || tipMinor > 0 || rating === 0 ? (
        <p className="mt-2 text-center text-xs text-ink-muted">
          {needsStars
            ? "Tap a star above to send your review."
            : tipMinor > 0
              ? "You'll add your card for the tip next."
              : "Tap a star to leave a review, or skip."}
        </p>
      ) : null}
      <button
        type="button"
        onClick={skip}
        disabled={busy}
        className="tap-44 mt-3 w-full text-center text-sm font-semibold text-ink-muted hover:text-ink"
      >
        Skip
      </button>
      {problem}
    </div>
  );
}
