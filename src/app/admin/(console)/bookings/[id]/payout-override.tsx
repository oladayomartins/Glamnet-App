"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { ErrorNote, fieldClass } from "../../_components/bits";
import { useAdminAction } from "../../_components/use-admin-action";

/**
 * Pay the vendor's money out to their bank now, without waiting for the
 * pre-payout checks. Only for a reason that is written down: who approved it
 * and why are kept on the payout.
 */
export function PayoutOverride({ bookingId }: { bookingId: string }) {
  const { run, busy, error, setError } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 text-sm font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
      >
        Pay out now without the checks…
      </button>
    );
  }
  return (
    <div className="rise-in mt-3 space-y-2 border-t border-line pt-3">
      <p className="text-xs text-ink-muted">
        Skips the refund window and the balance checks. If a refund or chargeback comes later, the vendor&rsquo;s balance goes
        negative and GLAMNET covers it until Stripe debits their bank.
      </p>
      <label className="block">
        <span className="text-xs text-ink-muted">Why (kept with the payout)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={fieldClass} />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <Button
        disabled={busy === "payout"}
        onClick={async () => {
          if (note.trim().length < 10) {
            setError("Say why this payout can't wait for the usual checks.");
            return;
          }
          if (!window.confirm("Pay the vendor's money out to their bank now? This can't be undone from here.")) return;
          if (await run("payout", `/api/admin/bookings/${bookingId}/payout`, "POST", { note: note.trim() })) setOpen(false);
        }}
      >
        {busy === "payout" ? "Paying out…" : "Pay out now"}
      </Button>
    </div>
  );
}
