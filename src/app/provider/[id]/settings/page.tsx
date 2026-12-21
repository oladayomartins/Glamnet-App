import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { requireVendorPage } from "../access";
import { gaMeasurementId } from "@/lib/site";
import { SectionTitle } from "@/components/ui";
import { PushPrompt } from "@/components/push-prompt";
import { MarketingEmails } from "@/components/marketing-emails";
import { CookieSettingsButton } from "@/components/analytics";

export const dynamic = "force-dynamic";

const ROW =
  "flex min-h-16 items-center justify-between gap-3 px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line";

/**
 * The vendor's settings — the Profile tab. Notification and email switches
 * live here rather than on the dashboard, where they took prime space and
 * their small "Turn off" links were easy to hit by mistake.
 */
export default async function VendorSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const viewer = await requireVendorPage(id, `/provider/${id}/settings`);

  const provider = await prisma.provider.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, payoutsEnabled: true },
  });
  if (!provider) notFound();

  const isOwner = viewer.providerId === id;
  const account = isOwner
    ? await prisma.appUser.findUnique({
        where: { id: viewer.appUserId },
        select: { marketingOptOutAt: true },
      })
    : null;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          Profile &amp; settings
        </h1>
        <p className="mt-3 text-[15px] text-ink-muted">{provider.name}</p>
      </div>

      <section>
        <SectionTitle>Your business</SectionTitle>
        <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
          <Link href="/provider/onboarding" className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Storefront</span>
              <span className="block text-sm text-ink-muted">
                Photos, bio, services and prices
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
          <Link href={`/provider/${provider.id}/availability`} className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Working hours</span>
              <span className="block text-sm text-ink-muted">
                When requests can reach you, and time off
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
          <Link href={`/provider/${provider.id}/stats`} className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Storefront stats</span>
              <span className="block text-sm text-ink-muted">
                Views from your link and the directory, and how many booked
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
          <Link href={`/provider/${provider.id}/reviews`} className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Reviews</span>
              <span className="block text-sm text-ink-muted">
                Read what clients said and reply publicly
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
          <Link href={`/provider/${provider.id}/promote`} className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Promote</span>
              <span className="block text-sm text-ink-muted">
                Pay to show up first in search and your city
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
          {provider.slug ? (
            <Link href={`/pro/${provider.slug}`} className={ROW}>
              <span className="font-semibold text-ink">View my storefront</span>
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
            </Link>
          ) : null}
        </div>
      </section>

      <section>
        <SectionTitle>Payouts</SectionTitle>
        <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
          {isOwner ? (
            // A plain link, not <Link>: the route redirects off-site to Stripe.
            <a href="/api/provider/payouts" className={ROW}>
              <span>
                <span className="block font-semibold text-ink">
                  {provider.payoutsEnabled ? "Bank account" : "Link your bank account"}
                </span>
                <span className="block text-sm text-ink-muted">
                  {provider.payoutsEnabled
                    ? "Linked through Stripe. Change your bank or see your payouts."
                    : "Not linked yet. Your earnings are kept safe until you add it."}
                </span>
              </span>
              <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
            </a>
          ) : (
            <div className="px-5 py-4">
              <span className="block font-semibold text-ink">Bank account</span>
              <span className="block text-sm text-ink-muted">
                {provider.payoutsEnabled ? "Linked through Stripe." : "Not linked yet."}
              </span>
            </div>
          )}
          <Link href={`/provider/${provider.id}/earnings`} className={ROW}>
            <span>
              <span className="block font-semibold text-ink">Earnings</span>
              <span className="block text-sm text-ink-muted">
                What you&rsquo;ve been paid, and what&rsquo;s on its way
              </span>
            </span>
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
        </div>
      </section>

      {isOwner ? (
        <section className="space-y-3">
          <SectionTitle>Notifications and emails</SectionTitle>
          <div className="space-y-1 rounded-glam-lg bg-sunken p-5 sm:p-6">
            <PushPrompt audience="PROVIDER" />
            <MarketingEmails initiallySubscribed={!account?.marketingOptOutAt} />
            <p className="text-xs text-ink-muted">
              Booking and account emails always reach you — they&rsquo;re part of the
              service, not marketing.
            </p>
          </div>
        </section>
      ) : null}

      <section>
        <SectionTitle>Help</SectionTitle>
        <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
          <Link href="/support#vendors" className={`${ROW} font-semibold text-ink`}>
            Help centre — going live, verification, payouts
          </Link>
          <Link href="/support/contact" className={`${ROW} font-semibold text-ink`}>
            Contact support
          </Link>
        </div>
      </section>

      <section>
        <SectionTitle>Account</SectionTitle>
        <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
          {gaMeasurementId() !== null ? (
            <CookieSettingsButton className={`${ROW} w-full text-left font-semibold text-ink`} />
          ) : null}
          {isOwner ? (
            <form action="/auth/sign-out" method="post">
              <button type="submit" className={`${ROW} w-full text-left font-semibold text-warning`}>
                Sign out
              </button>
            </form>
          ) : null}
        </div>
      </section>
    </div>
  );
}
