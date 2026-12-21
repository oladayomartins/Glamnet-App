"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { formatMoney } from "@/lib/domain/pricing";

/** What the payment step looks like after a voucher changed the amount. */
export interface RepricedPayment {
  kind: "card" | "secured";
  clientSecret?: string;
  mode?: "payment" | "setup";
  klarnaAvailable?: boolean;
}

/**
 * Put a gift voucher towards a booking, at the checkout.
 *
 * The voucher is claimed on the server the moment it is entered, and the card
 * step is then started again from the reduced amount. It has to work that way
 * round: a payment intent is made for a fixed sum, so applying a voucher to an
 * intent that already exists would hold the card for the old amount.
 *
 * `onReprice` hands the parent whatever the payment step became — a fresh
 * client secret for a smaller hold, or nothing left to pay at all.
 */
export function VoucherField({
  bookingId,
  onReprice,
}: {
  bookingId: string;
  onReprice: (payment: RepricedPayment, applied: { appliedMinor: number; fullyCovered: boolean }) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [applied, setApplied] = useState<{ code: string; appliedMinor: number } | null>(null);

  async function apply() {
    const entered = code.trim();
    if (!entered) return;
    setBusy(true);
    setProblem("");
    try {
      const claim = await fetch(`/api/bookings/${bookingId}/voucher`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: entered }),
      });
      const claimed = await claim.json();
      if (!claim.ok) {
        setProblem(claimed?.error?.message ?? "That voucher could not be used.");
        return;
      }

      // Start the card step again, so the hold matches what is left to pay.
      // Passing the method makes the server release the hold it had already
      // taken, rather than leaving it open for the old amount.
      const repriced = await fetch(`/api/bookings/${bookingId}/payment`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method: "card" }),
      });
      const payment = await repriced.json();
      if (!repriced.ok) {
        setProblem(payment?.error?.message ?? "The voucher was applied, but the card step failed. Please refresh.");
        return;
      }

      setApplied({ code: claimed.code, appliedMinor: claimed.appliedMinor });
      onReprice(payment.payment as RepricedPayment, {
        appliedMinor: claimed.appliedMinor,
        fullyCovered: Boolean(claimed.fullyCovered),
      });
    } catch {
      setProblem("We could not reach GLAMNET. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (applied) {
    return (
      <p className="text-sm text-ink">
        <strong>{formatMoney(applied.appliedMinor)}</strong> paid by gift voucher {applied.code}.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="text-xs text-ink-muted">Gift voucher code (optional)</span>
        <div className="mt-1 flex gap-2">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="GLAM-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-glam border border-line bg-surface px-3 py-2.5 font-mono text-sm uppercase text-ink outline-none focus:border-accent-500"
          />
          {/* "Apply voucher", not "Apply": the storefront shows the promo
              code box at the same time, and two buttons both called Apply are
              indistinguishable to a screen reader and easy to mix up. */}
          <Button variant="secondary" disabled={busy || !code.trim()} onClick={apply}>
            {busy ? "Checking…" : "Apply voucher"}
          </Button>
        </div>
      </label>
      {problem ? <p className="text-xs text-emergency">{problem}</p> : null}
    </div>
  );
}
