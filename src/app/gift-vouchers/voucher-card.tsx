import { GlamNetLogo } from "@/components/brand";

/**
 * The voucher as an object: a black card with the lockup, the amount and who
 * it is for. The buy form shows it live as the amount and name change; the
 * confirmation page shows it again with the code. Only words the buyer typed
 * appear on it, so it never says anything the page does not.
 */
export function VoucherCard({
  amount,
  name,
  message,
  code,
}: {
  amount: string;
  name?: string;
  message?: string;
  code?: string;
}) {
  return (
    <div className="on-dark relative overflow-hidden rounded-glam-lg bg-black p-5 text-ink ring-1 ring-line sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <GlamNetLogo height={20} />
        <p data-numeric className="font-display text-[2.5rem] font-extrabold leading-none tracking-[-0.04em] sm:text-[3rem]">
          {amount}
        </p>
      </div>
      <div className="mt-8 min-h-12 sm:mt-10">
        {name ? <p className="font-display text-xl font-bold tracking-[-0.02em]">{name}</p> : null}
        {message ? <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{message}</p> : null}
      </div>
      {code ? (
        <div className="mt-4 border-t border-line pt-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">Code</p>
          <p className="mt-1 select-all font-mono text-2xl font-bold tracking-[0.08em]">{code}</p>
        </div>
      ) : null}
    </div>
  );
}
