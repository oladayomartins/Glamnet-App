import Link from "next/link";
import { LockSimple } from "@phosphor-icons/react/dist/ssr";

export default function ForbiddenPage() {
  return (
    <div className="mx-auto max-w-lg py-12">
      <div className="rounded-glam-lg bg-sunken p-6 sm:p-8">
        <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-surface text-ink">
          <LockSimple size={26} />
        </span>
        <h1 className="mt-6 font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[2.75rem]">
          Not available on this account
        </h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          You are signed in, but this area belongs to a different kind of
          account.
        </p>
        <Link
          href="/account"
          className="mt-6 inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-sm font-bold text-on-cta transition duration-[180ms] ease-glam hover:opacity-90 active:scale-[0.98]"
        >
          Go to your account
        </Link>
      </div>
    </div>
  );
}
