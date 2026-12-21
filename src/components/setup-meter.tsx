import { Images, LockKey, SealCheck } from "@phosphor-icons/react/dist/ssr";
import type { SetupProgress } from "@/lib/domain/vendor-setup";
import { formatMoney } from "@/lib/format";

/**
 * A vendor's setup percentage, with what it unlocks: going live with the
 * basics, then Portfolio checked at 100%. The Verified badge is optional.
 */
export function SetupMeter({
  setup,
  heldMinor,
  live,
}: {
  setup: SetupProgress;
  /** Earnings kept back until the vendor's bank is linked. */
  heldMinor: number;
  live: boolean;
}) {
  const left = setup.items.filter((item) => !item.done && !item.optional).length;
  return (
    <div className="on-dark rounded-glam-lg bg-black p-5 ring-1 ring-line sm:p-6">
      <div className="flex items-end justify-between gap-4">
        <p className="flex items-center gap-1.5 pb-1.5 text-[15px] font-semibold text-ink">
          {setup.verified ? <SealCheck size={18} weight="fill" className="text-accent-500" aria-hidden /> : null}
          {setup.portfolioChecked && !setup.verified ? <Images size={18} weight="fill" className="text-normal" aria-hidden /> : null}
          {setup.verified ? "Verified" : setup.portfolioChecked ? "Live · Portfolio checked" : live ? "Live · New to GLAMNET" : "Not live yet"}
        </p>
        <p data-numeric className="font-display text-6xl font-extrabold leading-none tracking-[-0.045em] text-ink sm:text-7xl">
          {setup.percent}%
        </p>
      </div>
      <div
        className="mt-5 h-1.5 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-valuenow={setup.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Setup complete"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-[480ms] ease-glam ${setup.complete ? "bg-normal" : "bg-ink"}`}
          style={{ width: `${setup.percent}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-ink-muted sm:text-sm">
        {setup.verified
          ? "Verified: your insurance, licence or certificate is checked by GLAMNET. Clients see your Verified badge."
          : setup.complete
            ? setup.readyForApproval
              ? "You're Portfolio checked. We're reviewing your documents for the optional Verified badge."
              : "You're Portfolio checked. Have insurance or a certificate? Upload it for the optional Verified badge."
            : `${left} ${left === 1 ? "item" : "items"} to go. At 100% you're Portfolio checked — no certificates needed.`}
      </p>
      {heldMinor > 0 ? (
        <p className="mt-4 flex items-start gap-2 rounded-glam bg-sunken p-4 text-sm text-ink">
          <LockKey size={16} weight="fill" className="mt-0.5 shrink-0 text-ink" aria-hidden />
          <span>
            <strong data-numeric>{formatMoney(heldMinor)}</strong> earned and kept safe for you. It&rsquo;s paid to your bank
            automatically as soon as your bank is linked.
          </span>
        </p>
      ) : null}
    </div>
  );
}
