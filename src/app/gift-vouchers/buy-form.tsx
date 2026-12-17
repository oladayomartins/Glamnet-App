"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import {
  VOUCHER_MAX_MINOR,
  VOUCHER_MESSAGE_MAX,
  VOUCHER_MIN_MINOR,
  VOUCHER_PRESETS_MINOR,
  purchaseProblems,
  type PurchaseProblem,
} from "@/lib/domain/gift-voucher";

const field =
  "mt-1 w-full rounded-glam border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-accent-500";

const pounds = (minor: number) => `£${minor / 100}`;

export function BuyVoucherForm() {
  const [amountMinor, setAmountMinor] = useState<number>(5_000);
  const [custom, setCustom] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserEmail, setPurchaserEmail] = useState("");
  const [message, setMessage] = useState("");
  const [problems, setProblems] = useState<PurchaseProblem[]>([]);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  const input = {
    amountMinor,
    recipientName,
    recipientEmail,
    purchaserName,
    purchaserEmail,
    message,
  };
  const problemFor = (fieldName: PurchaseProblem["field"]) =>
    problems.find((problem) => problem.field === fieldName)?.reason;

  async function submit() {
    // The same rules the server applies, run here first so the form can show
    // every problem at once instead of one per round trip.
    const found = purchaseProblems(input);
    setProblems(found);
    setFailure("");
    if (found.length > 0) return;

    setBusy(true);
    try {
      const response = await fetch("/api/gift-vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = await response.json();
      if (!response.ok) {
        setFailure(body?.error?.message ?? "Something went wrong. Please try again.");
        return;
      }
      window.location.href = body.checkoutUrl;
    } catch {
      setFailure("We could not reach the payment page. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <span className="text-xs text-ink-muted">Amount</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {VOUCHER_PRESETS_MINOR.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={amountMinor === preset && custom === ""}
              onClick={() => {
                setAmountMinor(preset);
                setCustom("");
              }}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${
                amountMinor === preset && custom === ""
                  ? "bg-metal text-metal-ink"
                  : "bg-surface text-ink ring-1 ring-line hover:bg-sunken"
              }`}
            >
              {pounds(preset)}
            </button>
          ))}
        </div>
        <label className="mt-3 block">
          <span className="text-xs text-ink-muted">
            Or another amount ({pounds(VOUCHER_MIN_MINOR)}–{pounds(VOUCHER_MAX_MINOR)})
          </span>
          {/* The £ sits outside the input, not in the placeholder: a
              placeholder disappears on the first keystroke, which is exactly
              when you want to know what unit you are typing. */}
          <span className="relative mt-1 block">
            <span
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
            >
              £
            </span>
            <input
              inputMode="numeric"
              value={custom}
              aria-label="Another amount in pounds"
              onChange={(event) => {
                const next = event.target.value.replace(/[^0-9]/g, "");
                setCustom(next);
                if (next) setAmountMinor(Number(next) * 100);
              }}
              className={`${field} mt-0 pl-7`}
            />
          </span>
        </label>
        {problemFor("amountMinor") ? (
          <p className="mt-1 text-xs text-emergency">{problemFor("amountMinor")}</p>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs text-ink-muted">Their name</span>
          <input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} className={field} />
          {problemFor("recipientName") ? (
            <span className="mt-1 block text-xs text-emergency">{problemFor("recipientName")}</span>
          ) : null}
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted">Their email</span>
          <input
            type="email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className={field}
          />
          {problemFor("recipientEmail") ? (
            <span className="mt-1 block text-xs text-emergency">{problemFor("recipientEmail")}</span>
          ) : null}
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted">Your name</span>
          <input value={purchaserName} onChange={(e) => setPurchaserName(e.target.value)} className={field} />
          {problemFor("purchaserName") ? (
            <span className="mt-1 block text-xs text-emergency">{problemFor("purchaserName")}</span>
          ) : null}
        </label>
        <label className="block">
          <span className="text-xs text-ink-muted">Your email</span>
          <input
            type="email"
            value={purchaserEmail}
            onChange={(e) => setPurchaserEmail(e.target.value)}
            className={field}
          />
          {problemFor("purchaserEmail") ? (
            <span className="mt-1 block text-xs text-emergency">{problemFor("purchaserEmail")}</span>
          ) : null}
        </label>
      </div>

      <label className="block">
        <span className="text-xs text-ink-muted">
          Message on the voucher (optional, {VOUCHER_MESSAGE_MAX - message.length} left)
        </span>
        <textarea
          rows={3}
          maxLength={VOUCHER_MESSAGE_MAX}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className={field}
        />
      </label>

      {failure ? <p className="text-sm text-emergency">{failure}</p> : null}

      <Button disabled={busy} onClick={submit}>
        {busy ? "Taking you to payment…" : `Pay ${pounds(amountMinor)}`}
      </Button>
      <p className="text-xs text-ink-muted">
        Paid in full today. We email the voucher to them straight away, and a copy to you.
      </p>
    </Card>
  );
}
