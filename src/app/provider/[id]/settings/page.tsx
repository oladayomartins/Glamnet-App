import Link from "next/link";
import type { ReactNode } from "react";
import {
  Bank,
  ChartBar,
  ChatCircle,
  Clock,
  Eye,
  Lifebuoy,
  Megaphone,
  SignOut,
  Star,
  Storefront,
  Wallet,
} from "@phosphor-icons/react/dist/ssr";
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
  "flex min-h-16 items-center gap-4 px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line";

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
      <div className="flex items-center gap-4 sm:gap-5">
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-cta font-display text-lg font-extrabold text-on-cta sm:size-16 sm:text-xl"
        >
          {initials(provider.name)}
        </span>
        <div className="min-w-0">
          <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
            Profile &amp; settings
          </h1>
          <p className="mt-3 text-[15px] text-ink-muted">{provider.name}</p>
        </div>
      </div>

      <section>
        <SectionTitle>Your business</SectionTitle>
        <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
          <Link href="/provider/onboarding" className={ROW}>
            <RowIcon icon={<Storefront size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Storefront</span>
              <span className="block text-sm text-ink-muted">
                Photos, bio, services and prices
              </span>
            </span>
            <Arrow />
          </Link>
          <Link href={`/provider/${provider.id}/availability`} className={ROW}>
            <RowIcon icon={<Clock size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Working hours</span>
              <span className="block text-sm text-ink-muted">
                When requests can reach you, and time off
              </span>
            </span>
            <Arrow />
          </Link>
          <Link href={`/provider/${provider.id}/stats`} className={ROW}>
            <RowIcon icon={<ChartBar size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Storefront stats</span>
              <span className="block text-sm text-ink-muted">
                Views from your link and the directory, and how many booked
              </span>
            </span>
            <Arrow />
          </Link>
          <Link href={`/provider/${provider.id}/reviews`} className={ROW}>
            <RowIcon icon={<Star size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Reviews</span>
              <span className="block text-sm text-ink-muted">
                Read what clients said and reply publicly
              </span>
            </span>
            <Arrow />
          </Link>
          <Link href={`/provider/${provider.id}/promote`} className={ROW}>
            <RowIcon icon={<Megaphone size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Promote</span>
              <span className="block text-sm text-ink-muted">
                Pay to show up first in search and your city
              </span>
            </span>
            <Arrow />
          </Link>
          {provider.slug ? (
            <Link href={`/pro/${provider.slug}`} className={ROW}>
              <RowIcon icon={<Eye size={20} weight="light" />} />
              <span className="min-w-0 flex-1 font-semibold text-ink">View my storefront</span>
              <Arrow />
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
              <RowIcon
                icon={<Bank size={20} weight="light" />}
                className={provider.payoutsEnabled ? undefined : "text-warning"}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">
                  {provider.payoutsEnabled ? "Bank account" : "Link your bank account"}
                </span>
                <span className="block text-sm text-ink-muted">
                  {provider.payoutsEnabled
                    ? "Linked through Stripe. Change your bank or see your payouts."
                    : "Not linked yet. Your earnings are kept safe until you add it."}
                </span>
              </span>
              <Arrow />
            </a>
          ) : (
            <div className="flex items-center gap-4 px-5 py-4">
              <RowIcon icon={<Bank size={20} weight="light" />} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">Bank account</span>
                <span className="block text-sm text-ink-muted">
                  {provider.payoutsEnabled ? "Linked through Stripe." : "Not linked yet."}
                </span>
              </span>
            </div>
          )}
          <Link href={`/provider/${provider.id}/earnings`} className={ROW}>
            <RowIcon icon={<Wallet size={20} weight="light" />} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">Earnings</span>
              <span className="block text-sm text-ink-muted">
                What you&rsquo;ve been paid, and what&rsquo;s on its way
              </span>
            </span>
            <Arrow />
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
            <RowIcon icon={<Lifebuoy size={20} weight="light" />} />
            <span className="min-w-0 flex-1">Help centre — going live, verification, payouts</span>
            <Arrow />
          </Link>
          <Link href="/support/contact" className={`${ROW} font-semibold text-ink`}>
            <RowIcon icon={<ChatCircle size={20} weight="light" />} />
            <span className="min-w-0 flex-1">Contact support</span>
            <Arrow />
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
                <RowIcon icon={<SignOut size={20} weight="light" />} className="text-warning" />
                Sign out
              </button>
            </form>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function RowIcon({ icon, className }: { icon: ReactNode; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex size-10 shrink-0 items-center justify-center rounded-full bg-surface ${className ?? "text-ink"}`}
    >
      {icon}
    </span>
  );
}

function Arrow() {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
      →
    </span>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}
