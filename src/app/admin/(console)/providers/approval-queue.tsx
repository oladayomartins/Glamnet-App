"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowSquareOut, Star } from "@phosphor-icons/react";
import { Button, EmptyState, Pill } from "@/components/ui";
import { ErrorNote, fieldClass, Panel } from "../_components/bits";
import { useAdminAction } from "../_components/use-admin-action";
import { DocumentReview, type ReviewDocument } from "../_components/document-review";
import { EmailComposer } from "../_components/email-composer";

export interface QueueProvider {
  id: string;
  name: string;
  email: string;
  bio: string;
  avatarUrl: string;
  hub: string;
  status: string;
  note: string;
  serviceCount: number;
  bookingCount: number;
  createdAt: string;
  slug: string;
  submitted: boolean;
  payoutsEnabled: boolean;
  isFeatured: boolean;
  /** Setup percentage; approval is only allowed once everything else is done. */
  setupPercent: number;
  readyForApproval: boolean;
  /** Trust tier 1, automatic. */
  portfolioChecked: boolean;
  missing: string[];
  documents: ReviewDocument[];
}

type Decision = "APPROVED" | "REJECTED" | "SUSPENDED" | "PENDING";

const TONE: Record<string, "positive" | "muted" | "neutral"> = {
  APPROVED: "positive",
  REJECTED: "muted",
  SUSPENDED: "muted",
};

export function ApprovalQueue({ providers, emptyMessage }: { providers: QueueProvider[]; emptyMessage: string }) {
  const { run, busy, error, setError } = useAdminAction();
  const [notes, setNotes] = useState<Record<string, string>>({});

  const decide = async (id: string, decision: Decision) => {
    const note = (notes[id] ?? "").trim();
    const name = providers.find((provider) => provider.id === id)?.name ?? "this vendor";
    // Rejections and suspensions go to the vendor with this note as the
    // reason; an empty one tells them nothing they can fix.
    if ((decision === "REJECTED" || decision === "SUSPENDED") && note.length < 5) {
      setError(`Write a short reason in the note before ${decision === "REJECTED" ? "rejecting" : "suspending"} ${name} — they see it.`);
      return;
    }
    const question =
      decision === "APPROVED"
        ? `Award ${name} the Verified badge? Check their documents first. They get the gold seal.`
        : decision === "REJECTED"
          ? `Reject ${name}'s application? They are emailed your note.`
          : decision === "SUSPENDED"
            ? `Suspend ${name}? Their storefront comes off the marketplace straight away.`
            : null;
    if (question && !window.confirm(question)) return;
    if (await run(`${id}:${decision}`, `/api/admin/providers/${id}/approval`, "POST", { decision, note })) {
      setNotes((current) => ({ ...current, [id]: "" }));
    }
  };
  const feature = (id: string, isFeatured: boolean) =>
    run(`${id}:feature`, `/api/admin/providers/${id}`, "PATCH", { isFeatured });

  if (providers.length === 0) return <EmptyState>{emptyMessage}</EmptyState>;

  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>

      {providers.map((provider) => {
        const working = busy?.startsWith(provider.id) ?? false;
        const noteField = (label: string) => (
          <label className="block">
            <span className="text-xs text-ink-muted">{label}</span>
            <input
              value={notes[provider.id] ?? ""}
              onChange={(event) => setNotes((current) => ({ ...current, [provider.id]: event.target.value }))}
              className={fieldClass}
            />
          </label>
        );

        return (
          <Panel key={provider.id} className="p-4">
            <div className="flex flex-wrap items-start gap-4">
              {provider.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- ImageKit thumbnail
                <img
                  src={`${provider.avatarUrl}?tr=w-96,h-96,fo-auto`}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-line"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sunken [.bg-sunken_&]:bg-surface font-display font-bold text-ink-muted">
                  {provider.name.charAt(0)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    <Link href={`/admin/accounts/${provider.id}`} className="hover:underline underline-offset-4">
                      {provider.name}
                    </Link>
                  </h3>
                  <Pill tone={TONE[provider.status] ?? "neutral"}>{provider.status.toLowerCase()}</Pill>
                  {provider.isFeatured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sunken [.bg-sunken_&]:bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink">
                      <Star size={11} weight="fill" aria-hidden /> Featured
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 font-mono text-xs text-ink-muted">{provider.email}</p>
                <p className="mt-1 text-sm text-ink-muted">{provider.hub}</p>
                {provider.bio ? <p className="mt-1 text-sm text-ink">{provider.bio}</p> : null}
                <p className="mt-1 text-xs text-ink-muted">
                  {provider.serviceCount} services · {provider.bookingCount} bookings ·{" "}
                  {provider.submitted ? "live" : "not live yet"} ·{" "}
                  {provider.payoutsEnabled ? "payouts linked" : "no payout account"}
                </p>
                {provider.slug ? (
                  <Link
                    href={`/pro/${provider.slug}`}
                    target="_blank"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
                  >
                    /pro/{provider.slug} <ArrowSquareOut size={12} aria-hidden />
                  </Link>
                ) : null}

                <p className="mt-2 text-xs">
                  <span data-numeric className={`font-semibold ${provider.readyForApproval ? "text-normal-ink" : "text-ink"}`}>
                    {provider.setupPercent}% set up
                  </span>
                  {provider.portfolioChecked ? <span className="text-normal-ink"> · Portfolio checked</span> : null}
                  {provider.missing.length > 0 ? (
                    <span className="text-ink-muted"> · missing: {provider.missing.join(", ")}</span>
                  ) : provider.status === "PENDING" ? (
                    <span className="text-ink-muted">
                      {provider.readyForApproval ? " · documents on file, ready for the Verified badge" : " · no documents, so no Verified badge to award"}
                    </span>
                  ) : null}
                </p>

                <div className="mt-2">
                  <p className="text-xs font-medium text-ink">Compliance documents</p>
                  {provider.documents.length === 0 ? (
                    <p className="text-xs text-ink-muted">None uploaded yet — needed to verify.</p>
                  ) : (
                    <div className="mt-1">
                      <DocumentReview providerId={provider.id} documents={provider.documents} />
                    </div>
                  )}
                </div>
                {provider.status !== "PENDING" && provider.note ? (
                  <p className="mt-1 text-xs text-ink-muted">Note: {provider.note}</p>
                ) : null}
              </div>
            </div>

            <div className="mt-3 space-y-2 border-t border-line pt-3">
              {provider.status === "PENDING" ? (
                <>
                  {noteField("Note (shown to the applicant if rejected)")}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => decide(provider.id, "APPROVED")}
                      disabled={working || !provider.readyForApproval}
                      title={provider.readyForApproval ? undefined : "Needs every required step and an insurance, licence or certificate on file"}
                    >
                      {busy === `${provider.id}:APPROVED` ? "Awarding…" : "Award Verified badge"}
                    </Button>
                    <Button variant="secondary" onClick={() => decide(provider.id, "REJECTED")} disabled={working}>
                      Reject and take offline
                    </Button>
                  </div>
                </>
              ) : provider.status === "APPROVED" ? (
                <>
                  {noteField("Reason (shown to the vendor if suspended)")}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => feature(provider.id, !provider.isFeatured)} disabled={working}>
                      <Star size={14} weight={provider.isFeatured ? "fill" : "regular"} aria-hidden />
                      {provider.isFeatured ? "Stop featuring" : "Feature"}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (window.confirm(`Suspend ${provider.name}? Their storefront goes offline immediately.`)) {
                          void decide(provider.id, "SUSPENDED");
                        }
                      }}
                      disabled={working}
                      className="text-warning"
                    >
                      Suspend
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => decide(provider.id, "APPROVED")} disabled={working}>
                    {provider.status === "SUSPENDED" ? "Reinstate" : "Verify after all"}
                  </Button>
                  {provider.status === "REJECTED" ? (
                    <Button variant="ghost" onClick={() => decide(provider.id, "PENDING")} disabled={working}>
                      Send back to review
                    </Button>
                  ) : null}
                </div>
              )}
              <EmailComposer email={provider.email} name={provider.name} label="Email vendor" />
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
