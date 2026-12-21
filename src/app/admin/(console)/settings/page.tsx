import { CheckCircle, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { requireRole } from "@/lib/auth/session";
import { getActiveEmergencyConfig } from "@/lib/server/emergency-config";
import { isImageKitConfigured } from "@/lib/imagekit";
import { describeSurcharge, formatDuration } from "@/lib/format";
import { SectionTitle } from "@/components/ui";
import { AdminHeader, Panel } from "../_components/bits";
import { EmergencyConfigForm } from "./config-form";
import { FeeRatesForm, ScheduledFeeChange } from "./fee-rates-form";
import { describeChanges, feeConfigHistory, getFeeConfig, getScheduledFeeChange } from "@/lib/server/fee-config";
import { DEFAULT_FEE_RATES, FEE_RATE_KEYS, FEE_RATE_LABELS, feeRatesFrom, formatRate, percent } from "@/lib/domain/fee-rates";
import { formatDayTime } from "@/lib/format";
import { webhookHealth } from "@/lib/server/webhook-health";

export const dynamic = "force-dynamic";

export const metadata = { title: "Settings" };

/** Platform settings and the health of each outside service. */
export default async function AdminSettingsPage() {
  await requireRole("ADMIN", "/admin/settings");
  const [config, fees, scheduledFees, feeHistory, webhooks] = await Promise.all([
    getActiveEmergencyConfig(),
    getFeeConfig(),
    getScheduledFeeChange(),
    feeConfigHistory(8),
    webhookHealth(),
  ]);
  const scheduledRow = scheduledFees ? feeHistory.find((row) => row.id === scheduledFees.id) : undefined;

  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  const integrations = [
    {
      name: "Payments (Stripe)",
      ok: Boolean(stripeKey),
      detail: stripeKey
        ? stripeKey.startsWith("sk_live_")
          ? "Live mode: real cards are charged."
          : "Test mode: no real money moves."
        : "Not set: checkouts use the simulated gateway.",
    },
    {
      name: "Stripe webhooks",
      ok: webhooks.ok,
      detail: `${webhooks.detail} ${
        webhooks.lastReceivedAt ? `Last event received ${formatDayTime(webhooks.lastReceivedAt)}.` : "No event received yet."
      }`,
    },
    {
      name: "Media (ImageKit)",
      ok: isImageKitConfigured() && Boolean(process.env.IMAGEKIT_PRIVATE_KEY),
      detail: "Photos, lookbooks, ad images and documents.",
    },
    {
      name: "Email (Resend)",
      ok: Boolean(process.env.RESEND_API_KEY),
      detail: "Booking emails, approvals and campaign sends.",
    },
    {
      name: "Scheduled jobs",
      ok: Boolean(process.env.CRON_SECRET),
      detail: "Closes 24-hour dispute windows so vendors get paid.",
    },
  ];

  return (
    <div className="space-y-8">
      <AdminHeader title="Settings" lede="Commercial rules for the platform, and whether each outside service is connected." />

      <section>
        <SectionTitle
          hint={
            config
              ? `Currently ${describeSurcharge(config.surchargeType, config.surchargeValue)} under ${formatDuration(config.thresholdMinutes)} notice`
              : "Off — no emergency surcharge"
          }
        >
          Emergency pricing
        </SectionTitle>
        <EmergencyConfigForm
          thresholdMinutes={config?.thresholdMinutes ?? 720}
          surchargeType={config?.surchargeType ?? "PERCENTAGE"}
          surchargeValue={config?.surchargeValue ?? 2_500}
        />
      </section>

      <section>
        <SectionTitle
          hint={
            fees.id
              ? `${percent(fees.rates.discoveryCommissionBps)} new client · ${percent(fees.rates.repeatCommissionBps)} own link · last changed ${formatDayTime(fees.createdAt!)}`
              : "The launch defaults — not changed yet"
          }
        >
          Commission and fees
        </SectionTitle>
        {scheduledFees?.effectiveFrom ? (
          <ScheduledFeeChange
            startsOn={scheduledFees.effectiveFrom.toISOString()}
            summary={describeChanges(fees.rates, scheduledFees.rates) || "No change to the rates."}
            notified={Boolean(scheduledRow?.vendorsNotifiedAt)}
          />
        ) : null}
        <FeeRatesForm current={fees.rates} locked={Boolean(scheduledFees)} />
        <p className="mt-2 text-xs text-ink-muted">
          New rates apply to bookings made after you publish. A rise in commission or processing waits out 30
          days&rsquo; notice to vendors first, as the terms promise. A booking already made keeps the rates it was made under,
          including its cancellation fees, so no one is charged differently from what they were shown.
        </p>
        {feeHistory.length > 0 ? (
          <Panel className="mt-3 divide-y divide-line">
            {feeHistory.map((row, at) => {
              const after = feeRatesFrom(row);
              const before = feeRatesFrom(feeHistory[at + 1] ?? DEFAULT_FEE_RATES);
              const changes = FEE_RATE_KEYS.filter((key) => before[key] !== after[key]);
              return (
                <div key={row.id} className="px-4 py-2.5 text-sm">
                  <p className="text-ink">
                    {changes.length
                      ? changes.map((key) => `${FEE_RATE_LABELS[key]} ${formatRate(key, before[key])} → ${formatRate(key, after[key])}`).join(" · ")
                      : "Republished with no changes"}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {formatDayTime(row.createdAt)}
                    {row.effectiveFrom.getTime() - row.createdAt.getTime() > 60_000 ? ` · from ${formatDayTime(row.effectiveFrom)}` : ""}
                    {row.createdBy ? ` · ${row.createdBy}` : ""}
                    {row.note ? ` · “${row.note}”` : ""}
                  </p>
                </div>
              );
            })}
          </Panel>
        ) : null}
      </section>

      <section>
        <SectionTitle>Connected services</SectionTitle>
        <Panel className="divide-y divide-line">
          {integrations.map(({ name, ok, detail }) => (
            <div key={name} className="flex items-start gap-3 px-4 py-3">
              {ok ? (
                <CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-normal" aria-label="Connected" />
              ) : (
                <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-warning" aria-label="Not connected" />
              )}
              <div>
                <p className="text-sm font-semibold text-ink">{name}</p>
                <p className="text-xs text-ink-muted">{detail}</p>
              </div>
            </div>
          ))}
        </Panel>
      </section>

      <section>
        <SectionTitle hint="Each type GLAMNET handles, and when it last arrived from Stripe">Stripe events</SectionTitle>
        <Panel className="divide-y divide-line">
          {webhooks.events.map((event) => (
            <div key={event.type} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span>
                <span className="block font-mono text-[13px] text-ink">{event.type}</span>
                <span className="block text-xs text-ink-muted">
                  {event.destination === "connect" ? "Connected accounts destination" : "Your account destination"}
                </span>
              </span>
              <span className={`shrink-0 text-xs ${event.lastReceivedAt ? "text-ink" : "text-ink-muted"}`}>
                {event.lastReceivedAt ? formatDayTime(event.lastReceivedAt) : "Never"}
              </span>
            </div>
          ))}
        </Panel>
        <p className="mt-2 text-xs text-ink-muted">
          &ldquo;Never&rdquo; is normal for an event that hasn&rsquo;t happened yet, such as a chargeback. To check a
          destination, use Send test event on it in Stripe and read its delivery log: 200 means it got through, and a
          400 means its signing secret is missing from STRIPE_WEBHOOK_SECRET.
        </p>
      </section>

      <section>
        <SectionTitle hint="Set by ADMIN_EMAILS in Vercel">Admins</SectionTitle>
        <Panel className="p-4 text-sm">
          {admins.length === 0 ? (
            <p className="text-warning">No admin emails are configured.</p>
          ) : (
            <ul className="space-y-1 font-mono text-[13px] text-ink">
              {admins.map((email) => (
                <li key={email}>{email}</li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-ink-muted">
            To add or remove an admin, edit ADMIN_EMAILS in Vercel and redeploy. It changes on their next sign-in.
          </p>
        </Panel>
      </section>
    </div>
  );
}
