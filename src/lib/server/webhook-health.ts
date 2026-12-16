import { prisma } from "./prisma";
import { WEBHOOK_EVENT_TYPES } from "./stripe-webhooks";

/**
 * Whether Stripe's webhooks are reaching GLAMNET, for the admin Settings page.
 *
 * Two things can quietly break them, and neither shows anywhere else:
 *
 *   - a missing signing secret. Stripe gives the platform destination and the
 *     connected-accounts destination a secret each, and STRIPE_WEBHOOK_SECRET
 *     must hold both (comma-separated). Without the second, every event about
 *     a vendor's payout set-up is turned away with a 400 and nothing is logged.
 *   - a destination that isn't subscribed to an event, or no longer delivers.
 *     Every event we handle is recorded on arrival (StripeEvent), so the last
 *     time each type arrived shows whether it is getting through.
 *
 * The secrets' values are never read out: only how many are set.
 */

/** Two destinations, two secrets: the platform's and connected accounts'. */
export const EXPECTED_WEBHOOK_SECRETS = 2;

/** Events about vendors' connected accounts, which need the second destination. */
const CONNECT_EVENT_TYPES = new Set(["account.updated"]);

export interface WebhookEventRow {
  type: string;
  /** "Connected accounts" or "Your account": which Stripe destination sends it. */
  destination: "connect" | "platform";
  lastReceivedAt: Date | null;
}

export interface WebhookHealth {
  secretCount: number;
  ok: boolean;
  detail: string;
  lastReceivedAt: Date | null;
  events: WebhookEventRow[];
}

export function countWebhookSecrets(raw: string | undefined): number {
  return (raw ?? "")
    .split(",")
    .map((secret) => secret.trim())
    .filter(Boolean).length;
}

/** The summary shown to admins, from the secret count and when each event type last arrived. */
export function summariseWebhookHealth(
  secretCount: number,
  lastByType: ReadonlyMap<string, Date>,
  eventTypes: readonly string[] = WEBHOOK_EVENT_TYPES,
): WebhookHealth {
  const events: WebhookEventRow[] = eventTypes.map((type) => ({
    type,
    destination: CONNECT_EVENT_TYPES.has(type) ? "connect" : "platform",
    lastReceivedAt: lastByType.get(type) ?? null,
  }));
  const lastReceivedAt = events.reduce<Date | null>(
    (latest, row) => (row.lastReceivedAt && (!latest || row.lastReceivedAt > latest) ? row.lastReceivedAt : latest),
    null,
  );

  const ok = secretCount >= EXPECTED_WEBHOOK_SECRETS;
  const detail =
    secretCount === 0
      ? "No signing secret set: every Stripe event is refused, so payments the browser doesn't report are never recorded."
      : secretCount < EXPECTED_WEBHOOK_SECRETS
        ? "Only one signing secret set. Add the connected-accounts destination's secret after a comma in STRIPE_WEBHOOK_SECRET, or vendors' bank set-up is never heard about."
        : `${secretCount} signing secrets set (your account and connected accounts).`;

  return { secretCount, ok, detail, lastReceivedAt, events };
}

/** Read the live state: secrets from the environment, last arrivals from the database. */
export async function webhookHealth(): Promise<WebhookHealth> {
  const grouped = await prisma.stripeEvent.groupBy({
    by: ["type"],
    _max: { receivedAt: true },
  });
  const lastByType = new Map<string, Date>();
  for (const row of grouped) {
    if (row._max.receivedAt) lastByType.set(row.type, row._max.receivedAt);
  }
  return summariseWebhookHealth(countWebhookSecrets(process.env.STRIPE_WEBHOOK_SECRET), lastByType);
}
