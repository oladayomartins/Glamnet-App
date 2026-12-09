"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "@phosphor-icons/react";
import { Button, Card, SectionTitle } from "@/components/ui";
import { track } from "@/lib/analytics";
import { formatMoney } from "@/lib/format";

const STARS = [1, 2, 3, 4, 5];
const TIP_PRESETS = [0, 500, 1000, 2000];

/**
 * Send the customer to Stripe's page to pay a tip. Resolves only on failure:
 * on success the browser is already leaving.
 */
async function payTip(bookingId: string, amountMinor: number) {
  const response = await fetch(`/api/bookings/${bookingId}/tip`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountMinor }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.url) {
    throw new Error(payload.error?.message ?? "Could not start the tip payment.");
  }
  track("tip_started", { amount_minor: amountMinor });
  window.location.assign(payload.url);
}

/** The tip buttons, shared by the review and the stand-alone tip card. */
function TipPicker({
  firstName,
  value,
  onChange,
}: {
  firstName: string;
  value: number;
  onChange: (amount: number) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">
        Add a tip <span className="text-ink-muted">— 100% goes to {firstName}</span>
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {TIP_PRESETS.map((amount) => (
          <button
            key={amount}
            type="button"
            aria-pressed={value === amount}
            onClick={() => onChange(amount)}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              value === amount ? "border-accent-500 bg-sunken font-semibold text-ink" : "border-line text-ink-muted"
            }`}
          >
            {amount === 0 ? "No tip" : formatMoney(amount)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Rating and review (§C-10).
 *
 * Each star is its own 44px target — a five-star strip squeezed into one row
 * of 20px glyphs is the classic way to receive a three when someone meant a
 * four. The copy states plainly that rating releases the payment, because a
 * customer who does not know that has no reason to come back and do it.
 *
 * The tip is offered here, once the work is done, rather than at checkout.
 * It is its own payment: choosing one takes the customer to Stripe's page
 * after the rating is saved.
 */
export function ReviewForm({
  bookingId,
  providerName,
}: {
  bookingId: string;
  providerName: string;
}) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [note, setNote] = useState("");
  const [tipMinor, setTipMinor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = hovered || rating;
  const firstName = providerName.split(/\s+/)[0] || providerName;

  const submit = async () => {
    if (rating === 0) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/bookings/${bookingId}/review`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, note }),
      });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error?.message ?? "Could not save your rating.");
      }
      track("review_submitted", { rating, has_note: note.trim().length > 0 });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save your rating.",
      );
      setBusy(false);
      return;
    }
    if (tipMinor > 0) {
      try {
        await payTip(bookingId, tipMinor);
        return;
      } catch (cause) {
        // The rating stands; the page offers the tip again on its own.
        setError(
          cause instanceof Error
            ? `Your rating is saved, but ${cause.message.charAt(0).toLowerCase()}${cause.message.slice(1)}`
            : "Your rating is saved, but the tip didn't go through.",
        );
      }
    }
    setBusy(false);
    router.refresh();
  };

  return (
    <Card className="p-4">
      <SectionTitle>How did it go?</SectionTitle>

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
            className="flex h-11 w-11 items-center justify-center rounded-full transition duration-[180ms] ease-glam active:scale-[0.98] hover:bg-sunken"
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
        <span className="text-sm font-medium text-ink">
          Anything to add <span className="text-ink-muted">(optional)</span>
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          placeholder={`What was ${providerName} like to have in your home?`}
          className="mt-1 w-full rounded-glam-input border border-line bg-surface px-3 py-2 text-[15px] outline-none transition duration-[180ms] focus:border-brand-400"
        />
      </label>

      <div className="mt-4">
        <TipPicker firstName={firstName} value={tipMinor} onChange={setTipMinor} />
      </div>

      <Button
        onClick={submit}
        disabled={busy || rating === 0}
        className="mt-4 w-full"
      >
        {busy ? "Saving…" : tipMinor > 0 ? `Submit and tip ${formatMoney(tipMinor)}` : "Submit rating"}
      </Button>

      <p className="mt-2 text-center text-xs text-ink-muted">
        {tipMinor > 0
          ? "You'll pay the tip on a secure card page next."
          : `Your payment is released to ${providerName} once you have rated the work.`}
      </p>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-warning">
          {error}
        </p>
      ) : null}
    </Card>
  );
}

/**
 * A tip on its own, for a customer who rated the work without one, or who
 * backed out of the tip payment.
 */
export function TipForm({
  bookingId,
  providerName,
}: {
  bookingId: string;
  providerName: string;
}) {
  const [tipMinor, setTipMinor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstName = providerName.split(/\s+/)[0] || providerName;

  const submit = async () => {
    if (tipMinor === 0) return;
    setBusy(true);
    setError(null);
    try {
      await payTip(bookingId, tipMinor);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the tip payment.");
      setBusy(false);
    }
  };

  return (
    <Card className="p-4">
      <SectionTitle>Say thanks to {firstName}</SectionTitle>
      <TipPicker firstName={firstName} value={tipMinor} onChange={setTipMinor} />
      <Button onClick={submit} disabled={busy || tipMinor === 0} className="mt-4 w-full">
        {busy ? "Opening…" : tipMinor > 0 ? `Tip ${formatMoney(tipMinor)}` : "Choose an amount"}
      </Button>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-warning">
          {error}
        </p>
      ) : null}
    </Card>
  );
}
