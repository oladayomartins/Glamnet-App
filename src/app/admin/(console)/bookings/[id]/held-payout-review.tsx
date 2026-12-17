"use client";

import { useState } from "react";
import { Button, Card, SectionTitle } from "@/components/ui";
import { formatMoney } from "@/lib/domain/pricing";
import { ErrorNote, fieldClass } from "../../_components/bits";
import { useAdminAction } from "../../_components/use-admin-action";

const toPence = (pounds: string) => Math.max(0, Math.round(Number(pounds || "0") * 100) || 0);

/**
 * A held payout paused after the customer was refunded in the Stripe
 * dashboard: the admin says how much of that refund the vendor bears, and
 * the rest of the payout goes out as usual.
 */
export function HeldPayoutReview({
  bookingId,
  reason,
  heldMinor,
  maxClawbackMinor,
}: {
  bookingId: string;
  reason: string;
  heldMinor: number;
  maxClawbackMinor: number;
}) {
  const { run, busy, error, setError } = useAdminAction();
  const [recoverPounds, setRecoverPounds] = useState("0");
  const [note, setNote] = useState("");
  const recoverMinor = toPence(recoverPounds);

  return (
    <Card className="space-y-3 border-l-4 border-warning p-4">
      <SectionTitle hint="refunded in Stripe">Held payout paused</SectionTitle>
      <p className="text-sm text-ink">{reason}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs text-ink-muted">Take off the vendor&rsquo;s payout (£, up to {formatMoney(maxClawbackMinor)})</span>
          <input inputMode="decimal" value={recoverPounds} onChange={(e) => setRecoverPounds(e.target.value)} className={fieldClass} />
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted">Reason (the vendor sees it if anything is taken off)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={fieldClass} />
        </label>
      </div>
      <p data-numeric className="text-xs text-ink-muted">
        Vendor is paid {formatMoney(Math.max(0, heldMinor - recoverMinor))} · GLAMNET covers{" "}
        {formatMoney(Math.max(0, maxClawbackMinor - recoverMinor))} of the refund
      </p>
      <ErrorNote>{error}</ErrorNote>
      <Button
        disabled={busy === "review" || recoverMinor > maxClawbackMinor}
        onClick={async () => {
          if (note.trim().length < 5) {
            setError("Write a short reason first.");
            return;
          }
          await run("review", `/api/admin/bookings/${bookingId}/payout-review`, "POST", {
            clawbackMinor: recoverMinor,
            note: note.trim(),
          });
        }}
      >
        {busy === "review" ? "Saving…" : "Settle and release payout"}
      </Button>
    </Card>
  );
}
