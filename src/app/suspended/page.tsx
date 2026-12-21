import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Prohibit } from "@phosphor-icons/react/dist/ssr";
import { isSessionSuspended } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Account suspended", robots: { index: false } };

/** Where a suspended account lands instead of any signed-in page. */
export default async function SuspendedPage() {
  if (!(await isSessionSuspended())) redirect("/");

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="rounded-glam-lg border-l-4 border-warning bg-sunken p-6 sm:p-8">
        <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-surface text-warning">
          <Prohibit size={28} />
        </span>
        <h1 className="mt-6 font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[2.75rem]">Your account is suspended</h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          An administrator has paused this account, so bookings and your dashboard are unavailable
          for now. If you think this is a mistake, reply to any GLAMNET email and we&rsquo;ll look
          into it.
        </p>
        <form action="/auth/sign-out" method="post" className="mt-6">
          <button
            type="submit"
            className="inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-sm font-bold text-on-cta transition duration-[180ms] ease-glam hover:opacity-90 active:scale-[0.98]"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
