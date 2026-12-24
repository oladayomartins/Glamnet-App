"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { House, Storefront } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import type { ClientStep, Flow } from "@/lib/domain/journey";

/**
 * Where the appointment is right now, at the top of the booking. The bar has
 * one segment per step of this booking's own flow (client visits the vendor,
 * or home service), and the label above it says which flow it is.
 */
export function JourneyCard({
  bookingId,
  flow,
  flowLabel,
  headline,
  detail,
  steps,
  actions,
  opensLabel,
}: {
  bookingId: string;
  flow: Flow;
  flowLabel: string;
  headline: string;
  detail: string;
  steps: Array<{ label: string; state: "DONE" | "CURRENT" | "TODO" }>;
  /** What the client can tell the vendor now. Empty for everyone else. */
  actions: ClientStep[];
  /** When those buttons appear, if it's too early for them. */
  opensLabel: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = flow === "HOME" ? House : Storefront;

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
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Live status" className="rounded-glam-lg bg-sunken p-5 sm:p-6">
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted">
        <Icon size={16} weight="fill" aria-hidden />
        {flowLabel}
      </p>
      <div aria-live="polite">
        <p className="mt-2 font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.035em] text-ink">{headline}</p>
        <p className="mt-1 text-[15px] text-ink-muted">{detail}</p>
      </div>
      <div className="mt-4 flex gap-1.5" aria-hidden>
        {steps.map((step) => (
          <span
            key={step.label}
            className={`h-1.5 flex-1 rounded-full ${
              step.state === "TODO" ? "bg-line" : step.state === "CURRENT" ? "bg-cta motion-safe:animate-pulse" : "bg-cta"
            }`}
          />
        ))}
      </div>
      {actions.length > 0 ? (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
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
      ) : null}
      {opensLabel ? (
        <p className="mt-3 text-[13px] text-ink-muted">You can tap &ldquo;I&rsquo;m on my way&rdquo; from {opensLabel}.</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-warning">
          {error}
        </p>
      ) : null}
    </section>
  );
}
