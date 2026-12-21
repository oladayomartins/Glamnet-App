import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { prisma } from "@/lib/server/prisma";
import { Storefront } from "@phosphor-icons/react/dist/ssr";

export const dynamic = "force-dynamic";

/** Shown to a vendor whose storefront was rejected or suspended. Everyone else is sent on. */
export default async function ProviderPendingPage() {
  const user = await requireRole("PROVIDER", "/provider/pending");

  // Live (verified or not): the dashboard is theirs, no waiting screen.
  if (user.providerLive) redirect(`/provider/${user.providerId}`);

  const provider = user.providerId
    ? await prisma.provider.findUnique({
        where: { id: user.providerId },
        include: { hub: { select: { name: true, sector: true } } },
      })
    : null;

  const suspended = provider?.approvalStatus === "SUSPENDED";
  const rejected = provider?.approvalStatus === "REJECTED" || suspended;

  // Not live yet: there's no queue to wait in — vendors go live themselves
  // once the basics are done, so send them to finish.
  if (!rejected && provider) redirect("/provider/onboarding?step=review");

  return (
    <div className="mx-auto max-w-lg py-8">
      <div className={`rounded-glam-lg bg-sunken p-6 sm:p-8 ${rejected ? "border-l-4 border-warning" : ""}`}>
        <span aria-hidden className={`flex size-14 items-center justify-center rounded-full bg-surface ${rejected ? "text-warning" : "text-ink"}`}>
          <Storefront size={26} />
        </span>
        <h1 className="mt-6 font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[2.75rem]">
          {suspended
            ? "Your storefront is paused"
            : rejected
              ? "Application not approved"
              : "No storefront found"}
        </h1>

        {rejected ? (
          <p className="mt-3 text-[15px] text-ink">
            {provider?.approvalNote ||
              (suspended
                ? "An administrator has taken your storefront offline. Contact support to have it reinstated."
                : "Your application was not approved. Contact support if you think this is a mistake.")}
          </p>
        ) : (
          <p className="mt-3 text-[15px] text-ink-muted">
            This account has no vendor storefront. Contact support if you think this is a mistake.
          </p>
        )}

        {provider ? (
          <dl className="mt-6 space-y-2 rounded-glam-lg bg-surface p-4 text-sm sm:p-5">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Name</dt>
              <dd className="text-ink">{provider.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Beauty Hub</dt>
              <dd className="text-ink">
                {provider.hub.name} ({provider.hub.sector})
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Status</dt>
              <dd className="text-ink">{provider.approvalStatus}</dd>
            </div>
          </dl>
        ) : null}

        <Link
          href="/account"
          className="mt-6 inline-flex min-h-11 items-center rounded-full bg-surface px-5 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
        >
          ← Back to your account
        </Link>
      </div>
    </div>
  );
}
