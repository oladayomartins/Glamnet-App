"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import type { ClientStep } from "@/lib/domain/journey";

/** "I'm on my way" and "I'm here", for a client visiting their vendor. */
export function ClientStepButtons({
  bookingId,
  actions,
  onDone,
}: {
  bookingId: string;
  /** What the client can tell the vendor now. Renders nothing when empty. */
  actions: ClientStep[];
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (actions.length === 0) return null;

  const tell = async (step: ClientStep) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/bookings/${bookingId}/journey`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error?.message ?? "That did not work.");
      }
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {actions.map((step, index) => (
          <Button
            key={step}
            variant={index === 0 ? "primary" : "secondary"}
            onClick={() => tell(step)}
            disabled={busy}
            className="w-full"
          >
            {step === "CLIENT_EN_ROUTE" ? "I\u2019m on my way" : "I\u2019m here"}
          </Button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-warning">
          {error}
        </p>
      ) : null}
    </div>
  );
}
