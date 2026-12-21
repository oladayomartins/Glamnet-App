"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LockKey } from "@phosphor-icons/react";
import { Button, SectionTitle } from "@/components/ui";
import { ImageUpload, type UploadedImage } from "@/components/image-upload";
import { MAX_DISPUTE_PHOTOS, MIN_DISPUTE_PHOTOS, SERVICE_DISPUTE_HOURS } from "@/lib/domain/completion";

/**
 * The customer's checkout PIN (Directory Flow 2).
 *
 * Shown only on the customer's own booking page. The page refreshes itself
 * while the PIN is live, so the moment the vendor enters it the screen moves
 * on to "payment released" without the customer touching anything.
 */
export function CheckoutPin({
  pin,
  providerName,
  autoReleaseLabel,
  disputeClosesLabel,
}: {
  pin: string;
  providerName: string;
  /** When payment releases itself if the PIN is never given, e.g. "Sat 30 Nov, 3:00pm". */
  autoReleaseLabel?: string;
  /** When the customer can no longer report a problem, e.g. "Sat 30 Nov, 1:00pm". */
  disputeClosesLabel?: string;
}) {
  const router = useRouter();

  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 8_000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <div className="on-dark rounded-glam-lg bg-black p-6 text-center ring-1 ring-line sm:p-8">
      <p className="flex items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">
        <LockKey size={14} weight="fill" aria-hidden />
        Your checkout PIN
      </p>
      <p
        data-numeric
        aria-label={`PIN ${pin.split("").join(" ")}`}
        className="mt-4 font-mono text-6xl font-bold tracking-[0.4em] text-ink sm:text-7xl"
      >
        {pin}
      </p>
      <p className="mx-auto mt-3 max-w-sm text-sm text-ink-muted">
        Happy with the result? Read this code to {providerName}. It confirms the service was done and releases
        the payment held on your card. This is final.
      </p>
      <p className="mx-auto mt-2 max-w-sm text-sm text-ink">
        <strong>Check it in the mirror before you leave.</strong> If something isn&rsquo;t right, tell{" "}
        {providerName} now so they can fix it on the spot.
      </p>
      <p className="mx-auto mt-2 max-w-sm text-xs text-ink-muted">
        Still not right? Keep the PIN to yourself and report it below with photos
        {disputeClosesLabel ? <> by {disputeClosesLabel}</> : <> within {SERVICE_DISPUTE_HOURS} hours of the appointment&rsquo;s end</>}.
        Keeping the PIN alone doesn&rsquo;t get you a refund.
        {autoReleaseLabel ? (
          <>
            {" "}
            Without a report, payment is released to {providerName} automatically on {autoReleaseLabel}.
          </>
        ) : null}
      </p>
    </div>
  );
}

/**
 * [ Report an Issue ]. The server decides whether this renders at all: once
 * the PIN is given or the window has shut the component is not sent to the
 * page, and the API refuses the request regardless.
 *
 * A dispute about the service needs at least one photo of what went wrong;
 * a fee dispute may add photos but doesn't have to.
 */
export function DisputeForm({
  bookingId,
  closesAt,
  feeOnly = false,
  imageUploadsEnabled = true,
}: {
  bookingId: string;
  /** ISO time the window shuts. */
  closesAt: string | null;
  /** Disputing a late-cancellation or missed-appointment fee. */
  feeOnly?: boolean;
  imageUploadsEnabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [photos, setPhotos] = useState<(UploadedImage | null)[]>([null]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attached = photos.filter((photo): photo is UploadedImage => photo !== null);
  const photosNeeded = feeOnly ? 0 : MIN_DISPUTE_PHOTOS;
  const ready = reason.trim().length >= 10 && attached.length >= photosNeeded;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/bookings/${bookingId}/dispute`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason, photos: attached }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not file the dispute.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not file the dispute.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
      <SectionTitle
        hint={
          closesAt
            ? `Open until ${new Date(closesAt).toLocaleString("en-GB", {
                weekday: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}`
            : undefined
        }
      >
        {feeOnly ? "Think this fee is wrong?" : "Report an issue"}
      </SectionTitle>
      {open ? (
        <form onSubmit={submit} className="space-y-3">
          <textarea
            required
            minLength={10}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={
              feeOnly
                ? "Tell us what happened — for example, if you were there and the vendor wasn't"
                : "Tell us what went wrong and what you raised with your vendor before leaving"
            }
            className="w-full rounded-glam-input border border-line bg-surface px-3 py-2 text-[15px] text-ink outline-none focus:border-ink"
          />
          {imageUploadsEnabled ? (
            <div className="space-y-2">
              <p className="text-sm text-ink">
                {feeOnly
                  ? "Photos (optional) — anything that shows you were there."
                  : "Photos — clear and unedited, showing what was left undone or done wrong. At least one is needed."}
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.map((photo, index) => (
                  <ImageUpload
                    key={index}
                    folder="dispute"
                    label={`Photo ${index + 1}`}
                    value={photo}
                    disabled={busy}
                    onChange={(image) =>
                      setPhotos((current) => current.map((entry, at) => (at === index ? image : entry)))
                    }
                  />
                ))}
              </div>
              {photos.length < MAX_DISPUTE_PHOTOS && photos.every(Boolean) ? (
                <Button type="button" variant="ghost" onClick={() => setPhotos((current) => [...current, null])}>
                  Add another photo
                </Button>
              ) : null}
            </div>
          ) : feeOnly ? null : (
            <p role="alert" className="text-sm text-warning">
              Photo uploads aren&rsquo;t available right now. Contact GLAMNET support before the deadline above and
              we&rsquo;ll pause the payment.
            </p>
          )}
          <Button type="submit" variant="secondary" disabled={busy || !ready}>
            {busy ? "Sending…" : feeOnly ? "Dispute this fee" : "Send report"}
          </Button>
          {error ? (
            <p role="alert" className="text-sm text-warning">
              {error}
            </p>
          ) : null}
        </form>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {feeOnly ? "Dispute this fee" : "Report an issue"}
        </Button>
      )}
      <p className="mt-2 text-xs text-ink-muted">
        {feeOnly
          ? "A fee can be disputed for 24 hours after it was charged. The team reviews it and refunds it if it wasn't fair."
          : `Report within ${SERVICE_DISPUTE_HOURS} hours of the appointment's end, with photos. The payment stays on hold while our team compares your photos with the vendor's and decides: pay the vendor, refund part, or refund in full. Keeping your PIN without a report doesn't get you a refund.`}
      </p>
    </div>
  );
}
