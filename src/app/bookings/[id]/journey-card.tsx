"use client";

import { useRouter } from "next/navigation";
import { House, Storefront } from "@phosphor-icons/react";
import { ClientStepButtons } from "@/components/client-step-buttons";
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
  const Icon = flow === "HOME" ? House : Storefront;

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
        <div className="mt-5">
          <ClientStepButtons bookingId={bookingId} actions={actions} onDone={() => router.refresh()} />
        </div>
      ) : null}
      {opensLabel ? (
        <p className="mt-3 text-[13px] text-ink-muted">You can tap &ldquo;I&rsquo;m on my way&rdquo; from {opensLabel}.</p>
      ) : null}
    </section>
  );
}
