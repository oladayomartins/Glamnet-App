"use client";

import { useState } from "react";
import { EnvelopeSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui";

/**
 * Write a brand-new email to a vendor or client from the console. Sent from
 * the GLAMNET address with the support inbox as reply-to, so their answer
 * lands where the team already reads mail.
 */
export function EmailComposer({ email, name, label = "Email" }: { email: string; name: string; label?: string }) {
  const [writing, setWriting] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (!email) return null;

  if (!writing) {
    return (
      <span className="inline-flex items-center gap-2">
        <Button variant="secondary" onClick={() => { setWriting(true); setSent(false); }}>
          <EnvelopeSimple size={15} weight="bold" aria-hidden /> {label}
        </Button>
        {sent ? <span className="text-xs text-normal-ink">Sent to {email}</span> : null}
      </span>
    );
  }

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, subject, message }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error?.issues?.[0]?.message ?? payload.error?.message ?? "Couldn't send that. Please try again.");
      }
      if (!payload.emailed) {
        throw new Error(
          payload.reason === "NOT_CONFIGURED"
            ? "Email isn't set up on this server (RESEND_API_KEY), so nothing was sent."
            : "The email couldn't be sent. Please try again in a moment.",
        );
      }
      setSubject("");
      setMessage("");
      setWriting(false);
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't send that. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const field =
    "mt-1.5 w-full rounded-glam-input border border-line bg-surface p-3 text-[15px] text-ink outline-none focus:border-accent-500 focus:ring-4 focus:ring-accent-500/15";

  return (
    <div className="mt-3 w-full space-y-2 rounded-glam border border-accent-500/50 p-3">
      <p className="text-xs text-ink-muted">
        New email to {name || email} &lt;{email}&gt;. Replies come back to the GLAMNET support inbox.
      </p>
      <label className="block">
        <span className="text-xs text-ink-muted">Subject</span>
        <input autoFocus value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} className={field} />
      </label>
      <label className="block">
        <span className="text-xs text-ink-muted">Message</span>
        <textarea
          rows={7}
          value={message}
          maxLength={10_000}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="We say “Hi [first name],” and sign off from the GLAMNET team for you."
          className={field}
        />
      </label>
      {error ? <p className="text-xs text-warning">{error}</p> : null}
      <div className="flex gap-2">
        <Button disabled={busy || subject.trim().length < 2 || message.trim().length < 2} onClick={() => void send()}>
          {busy ? "Sending…" : "Send email"}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => setWriting(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
