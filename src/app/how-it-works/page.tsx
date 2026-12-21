import type { Metadata } from "next";
import Link from "next/link";
import { MagnifyingGlass, CalendarCheck, House, Star } from "@phosphor-icons/react/dist/ssr";
import { getPricingContext } from "@/lib/server/emergency-config";
import { Card } from "@/components/ui";
import { describeSurcharge } from "@/lib/format";
import { JsonLd, absoluteUrl, breadcrumbLd } from "@/components/json-ld";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "How it works",
  description:
    "Search for the service you need, see who is genuinely free, and book them to your door. Here is what happens at each step.",
  alternates: { canonical: "/how-it-works" },
};

const STEPS = [
  {
    icon: <MagnifyingGlass size={22} weight="bold" />,
    title: "Search",
    body: "Tell us what you need and where you are. You only see services a vendor can actually deliver in your area — nothing that leads to a dead end.",
  },
  {
    icon: <CalendarCheck size={22} weight="bold" />,
    title: "Choose your vendor and time",
    body: "We check each nearby vendor's real calendar, including travel and the gap between jobs, and show only times they can genuinely make. Look at their work and reviews, then pick the vendor you want. You see the full price, itemised, before you authorise anything.",
  },
  {
    icon: <House size={22} weight="bold" />,
    title: "Book — at their place or yours",
    body: "Confirm the booking and your card is held, not charged. The time is locked into your vendor's calendar so nobody double-books you, and you visit their studio, salon or chair — or they come to your door.",
  },
  {
    icon: <Star size={22} weight="bold" />,
    title: "PIN, then pay",
    body: "When the service is completed you give your vendor your 4-digit PIN, and only then are they paid. Then you rate the work.",
  },
];

export default async function HowItWorksPage() {
  const { config, thresholdMinutes } = await getPricingContext();
  const thresholdHours = Math.round(thresholdMinutes / 60);

  return (
    <div className="space-y-10 pb-4">
      <section className="pt-4">
        <h1 className="max-w-3xl font-display text-[2.75rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[4rem]">
          How GLAMNET works
        </h1>
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "HowTo",
            name: "How to book a beauty appointment on GLAMNET",
            description: "Four steps from searching for a service to a verified vendor doing it, with payment held until the service is completed.",
            url: absoluteUrl("/how-it-works"),
            step: STEPS.map((step, index) => ({
              "@type": "HowToStep",
              position: index + 1,
              name: step.title,
              text: step.body,
            })),
          }}
        />
        <JsonLd data={breadcrumbLd([{ name: "Home", path: "/" }, { name: "How it works", path: "/how-it-works" }])} />
        <p className="mt-4 max-w-xl text-base text-ink-muted sm:text-[17px]">
          Four steps from &ldquo;I need my hair done&rdquo; to a verified
          vendor doing it — at their studio or at your door.
        </p>
      </section>

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <div className="h-full rounded-glam-lg bg-sunken p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-cta text-on-cta">
                  {step.icon}
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
                  Step {index + 1}
                </span>
              </div>
              <h2 className="mt-6 font-display text-xl font-extrabold leading-tight tracking-[-0.02em] text-ink">
                {step.title}
              </h2>
              <p className="mt-2 text-sm text-ink-muted">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <section>
        <Card className="border-l-4 border-l-emergency p-5 sm:p-6">
          <h2 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">
            Need someone at short notice?
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-ink-muted">
            You can book an appointment that starts within {thresholdHours}{" "}
            hours. Short notice is harder to staff, so these bookings carry
            {config
              ? ` a ${describeSurcharge(config.surchargeType, config.surchargeValue)} rate`
              : " a higher rate"}
            . At checkout it is marked as an emergency booking and shown as its
            own line in the price, before you authorise payment — never
            afterwards.
          </p>
        </Card>
      </section>

      <section>
        <div className="on-dark rounded-glam-lg bg-black p-6 ring-1 ring-line sm:p-10">
          <h2 className="font-display text-[2rem] font-extrabold leading-none tracking-[-0.04em] text-ink sm:text-[2.5rem]">
            For vendors
          </h2>
          <p className="mt-3 max-w-2xl text-[15px] text-ink-muted">
            Set your services, your area and your working hours. Requests come
            to you with the time, duration, location and exactly what you will
            earn — including any short-notice uplift — so you can decide before
            accepting. Accepting reserves the slot plus a 15-minute gap, so you
            are never sent a job that overlaps one you already have.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/sign-up"
              className="inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-[15px] font-bold text-on-cta transition duration-[180ms] ease-glam active:scale-[0.98]"
            >
              Apply to join
            </Link>
            <Link
              href="/search"
              className="inline-flex min-h-12 items-center rounded-full px-6 text-[15px] font-bold text-ink ring-1 ring-line transition duration-[180ms] ease-glam hover:ring-ink"
            >
              Find a service
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
