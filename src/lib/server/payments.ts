/**
 * Payment gateway (Open Marketplace Directory §D — Stripe Connect engine).
 *
 * Model: separate charges and transfers.
 *
 *   checkout  → a PaymentIntent with capture_method=manual on the platform
 *               account: a pre-authorisation hold, nothing taken yet.
 *   PIN match → capture the hold, then Transfer the vendor's payout to their
 *               Express connected account, tied to the charge with
 *               source_transaction so it cannot outrun the funds.
 *   cancel    → cancel the PaymentIntent, releasing the hold.
 *   payout    → vendor accounts are on manual payouts: the vendor's money
 *               leaves their Stripe balance for their bank only when GLAMNET
 *               pays it out, booking by booking, after the refund window
 *               (lib/server/vendor-payouts.ts). A refund or chargeback can
 *               still take it back until then.
 *
 * Stripe drops an uncaptured hold after about seven days, so a booking
 * further off saves the card instead (a SetupIntent on a Stripe Customer) and
 * the hold is placed off-session a few days before the appointment.
 *
 * Disputes are settled with a partial capture (before release) or a refund
 * plus a transfer reversal (after it).
 *
 * Separate transfers rather than a destination charge because a vendor's
 * payout is only decided at release (PIN, auto-release or dispute ruling),
 * and the retired request-to-many flow authorised cards before any vendor
 * was chosen. One model serves every booking.
 *
 * Stripe is called over its REST API with fetch rather than the SDK, to keep
 * the serverless bundle small. With no STRIPE_SECRET_KEY set, a simulated
 * gateway stands in: every hold "succeeds" instantly and no money moves. The
 * UI labels that mode as a test so it can never be mistaken for a charge.
 */
import { randomUUID } from "node:crypto";

export type PaymentMode = "stripe" | "simulated";

export type AuthorisationState =
  | "PENDING_AUTHORISATION"
  | "AUTHORISED"
  | "FAILED"
  | "VOIDED"
  | "CAPTURED";

export interface Authorisation {
  paymentIntentId: string;
  /** For Stripe.js to confirm the card in the browser. Null when simulated. */
  clientSecret: string | null;
  state: AuthorisationState;
}

export interface PaymentGateway {
  readonly mode: PaymentMode;
  createConnectedAccount(input: { email: string; providerId: string }): Promise<string>;
  createOnboardingLink(input: {
    accountId: string;
    refreshUrl: string;
    returnUrl: string;
  }): Promise<string>;
  payoutsEnabled(accountId: string): Promise<boolean>;
  /**
   * A one-time sign-in link to the vendor's Stripe Express dashboard, where
   * they change their bank account and see their payouts. Express accounts
   * can't change a linked bank through the onboarding form, so a vendor who
   * has finished onboarding is sent here instead. Stripe refuses it for an
   * account that hasn't finished onboarding.
   */
  createDashboardLink(input: { accountId: string; returnUrl: string }): Promise<string>;
  authorise(input: {
    bookingId: string;
    amountMinor: number;
    customerEmail: string;
    description: string;
    /** 0 for the first hold on a booking; each retry needs a fresh key. */
    attempt?: number;
    /**
     * Klarna alone, for a booking too far off for a card hold: the customer
     * chose Klarna, so no card form is offered and nothing falls back to one.
     */
    klarnaOnly?: boolean;
  }): Promise<Authorisation>;
  authorisationState(paymentIntentId: string): Promise<AuthorisationState>;
  /**
   * Capture a hold and pay the vendor. `captureMinor` below the held amount
   * captures part of it (the rest goes back to the customer); a zero
   * `payoutMinor` captures without paying anyone.
   */
  captureAndTransfer(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    payoutMinor: number;
    captureMinor?: number;
  }): Promise<{ transferId: string }>;
  /**
   * Pay a vendor their share of a charge captured earlier, which GLAMNET kept
   * back while they were unverified. Linked to the original charge so the
   * transfer waits on its funds.
   */
  transferHeldPayout(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    amountMinor: number;
  }): Promise<{ transferId: string }>;
  /**
   * Pay a vendor from GLAMNET's own Stripe balance, with no charge behind it.
   *
   * For a booking a gift voucher covered in full: the customer paid us when
   * they bought the voucher, so there is no hold to capture and nothing to
   * tie the transfer to. Every other payout uses source_transaction, which
   * Stripe will not let exceed its charge — which is exactly why a
   * voucher-funded payout cannot go through that path.
   */
  transferFromBalance(input: {
    bookingId: string;
    destinationAccountId: string;
    amountMinor: number;
  }): Promise<{ transferId: string }>;
  /** Release an uncaptured hold. A hold that is already cancelled counts as released. */
  void(paymentIntentId: string): Promise<void>;

  /** The Stripe Customer a saved card belongs to, created on first use. */
  ensureCustomer(input: { customerId: string; email: string; name: string; existingId: string }): Promise<string>;
  /** Save a card for later (a SetupIntent), for bookings too far off to hold. */
  saveCard(input: { bookingId: string; stripeCustomerId: string; attempt?: number }): Promise<SavedCard>;
  savedCardState(setupIntentId: string): Promise<SavedCard>;
  /** Place a hold on a saved card, without the customer present. */
  authoriseSaved(input: {
    bookingId: string;
    amountMinor: number;
    stripeCustomerId: string;
    paymentMethodId: string;
    description: string;
    attempt: number;
  }): Promise<Authorisation & { failureReason: string }>;
  /**
   * Pay a vendor a tip the customer added after the job, from the tip's own
   * Checkout payment. Its own idempotency key: it never collides with the
   * booking's payout transfer.
   */
  transferTip(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    amountMinor: number;
  }): Promise<{ transferId: string }>;
  /** Refund part or all of a captured charge. */
  refund(input: { bookingId: string; paymentIntentId: string; amountMinor: number }): Promise<{ refundId: string }>;
  /** Take back part or all of what a vendor was transferred. */
  reverseTransfer(input: {
    bookingId: string;
    transferId: string;
    amountMinor: number;
    /** Defaults to one per booking; pass another for a second reversal (a chargeback, a dashboard refund). */
    idempotencyKey?: string;
  }): Promise<{ reversalId: string }>;
  /**
   * Payout guardrails 1 and 3 (lib/server/vendor-payouts.ts): put a vendor's
   * account on manual payouts with debits for a negative balance, and read
   * back what Stripe holds, including who is responsible for losses.
   */
  applyPayoutControls(accountId: string): Promise<PayoutControls>;
  /** A vendor's Stripe balance in GBP and whether their bank can be paid. */
  vendorAccountState(accountId: string): Promise<VendorAccountState>;
  /** What a transfer still leaves with the vendor: sent less reversed. */
  transferNet(transferId: string): Promise<number>;
  /** Pay out from a vendor's Stripe balance to their bank. */
  createVendorPayout(input: {
    accountId: string;
    bookingId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<{ payoutId: string }>;

  /**
   * A one-off charge on Stripe's hosted Checkout page, captured straight
   * away — for what vendors buy from GLAMNET (promotions), not bookings.
   */
  createCheckout(input: CheckoutRequest): Promise<{ sessionId: string; url: string }>;
  checkoutState(sessionId: string): Promise<CheckoutState>;
  /**
   * A one-off charge the buyer confirms in the page with Stripe Elements,
   * captured straight away — what vendors buy from GLAMNET (promotions). The
   * browser gets the client secret; the server never sees the card.
   */
  createPayment(input: PaymentRequest): Promise<{ paymentIntentId: string; clientSecret: string | null }>;
  paymentState(paymentIntentId: string): Promise<PaymentState>;
  /** Stop an unpaid charge from being paid. A payment already made is left alone. */
  cancelPayment(paymentIntentId: string): Promise<void>;
  /** Refund part or all of a Checkout or in-page payment. */
  refundPayment(input: { reference: string; paymentIntentId: string; amountMinor: number }): Promise<{ refundId: string }>;
}

/** The payout guardrails as Stripe reports them on a vendor's account. */
export interface PayoutControls {
  manualPayouts: boolean;
  debitNegativeBalances: boolean;
  /** controller.losses.payments is "application": GLAMNET covers a negative balance. */
  lossesOnPlatform: boolean;
}

export interface VendorAccountState {
  availableMinor: number;
  pendingMinor: number;
  payoutsEnabled: boolean;
  /** Stripe has restricted the account (requirements.disabled_reason). */
  underReview: boolean;
  /** The payout destination is a debit card, which can't be debited back. */
  paysToCard: boolean;
}

export interface CheckoutRequest {
  /** Our id for what is being bought; also the idempotency key. */
  reference: string;
  amountMinor: number;
  name: string;
  description: string;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
  /** When the page stops taking payment. Stripe needs 30 minutes to 24 hours. */
  expiresAt: Date;
  metadata: Record<string, string>;
}

export interface PaymentRequest {
  /** Our id for what is being bought; also the idempotency key. */
  reference: string;
  amountMinor: number;
  description: string;
  receiptEmail: string;
  metadata: Record<string, string>;
}

export interface PaymentState {
  paid: boolean;
  /** Cancelled: it can no longer be paid. */
  closed: boolean;
  /** When the money was taken, from the charge; null while unpaid. */
  paidAt: Date | null;
}

export interface CheckoutState {
  paid: boolean;
  expired: boolean;
  paymentIntentId: string;
}

export interface SavedCard {
  setupIntentId: string;
  clientSecret: string | null;
  state: "PENDING" | "SAVED" | "FAILED";
  paymentMethodId: string;
}

export class PaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentError";
  }
}

/**
 * The card hold behind a booking is gone: Stripe dropped it (after about
 * seven days) or it was cancelled, so there is nothing left to capture. The
 * customer has to put a card in again; see payment-flow's holdGoneAtRelease.
 */
export class HoldGoneError extends PaymentError {
  constructor(message = "The hold on the client's card has expired, so it can't be charged.") {
    super(message);
    this.name = "HoldGoneError";
  }
}

/**
 * Stripe saying a vendor's connected account isn't ours: it was made with
 * other keys (test mode, or before the live keys went in), by the simulated
 * gateway, or has since been deleted.
 */
export function isUnknownAccountError(error: unknown): boolean {
  return (
    error instanceof PaymentError &&
    /not connected to your platform|does not exist|no such (account|destination)/i.test(error.message)
  );
}

// --- Stripe -------------------------------------------------------------

/**
 * Payout guardrails 1 and 3, set on every vendor account: nothing leaves for
 * their bank unless GLAMNET pays it out per booking, and a negative balance
 * (a refund or chargeback after the money went out) is debited from their
 * bank account rather than left for GLAMNET to cover.
 */
const PAYOUT_CONTROL_SETTINGS = {
  payouts: { schedule: { interval: "manual" }, debit_negative_balances: true },
};

interface StripeAccount {
  payouts_enabled?: boolean;
  settings?: { payouts?: { schedule?: { interval?: string }; debit_negative_balances?: boolean } };
  controller?: { losses?: { payments?: string } };
  requirements?: { disabled_reason?: string | null };
  external_accounts?: { data?: { object?: string; default_for_currency?: boolean }[] };
}

export function payoutControlsOf(account: StripeAccount): PayoutControls {
  return {
    manualPayouts: account.settings?.payouts?.schedule?.interval === "manual",
    debitNegativeBalances: account.settings?.payouts?.debit_negative_balances === true,
    lossesOnPlatform: account.controller?.losses?.payments === "application",
  };
}

/** Overridable only so the Stripe paths can be exercised against a local stand-in. */
const STRIPE_API = process.env.STRIPE_API_BASE?.trim() || "https://api.stripe.com/v1";

/** Flatten nested params into Stripe's form encoding: a[b]=c. */
function encodeForm(params: Record<string, unknown>, prefix = ""): string[] {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object" && !Array.isArray(value)) {
      parts.push(...encodeForm(value as Record<string, unknown>, name));
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        parts.push(`${encodeURIComponent(`${name}[${index}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts;
}

/**
 * Cards only, named outright. Leaving it to the dashboard's payment-method
 * settings (automatic_payment_methods) failed every checkout with "No valid
 * payment method types for this Payment Intent" when nothing switched on
 * there supported a manual-capture hold in GBP. Apple Pay and Google Pay are
 * cards to Stripe, so they still show in the card form where available.
 */
const CARD_ONLY = ["card"];

/**
 * What a customer paying on the spot is offered: cards plus Klarna by
 * default, overridable with STRIPE_PAYMENT_METHOD_TYPES (comma-separated,
 * e.g. "card" to switch Klarna off). Each type is still named outright, for
 * the reason above. Klarna supports GBP and manual capture, so it works for
 * the booking hold too; the Payment Element hides it when the amount or the
 * customer's country does not qualify. Saving a card for a later hold stays
 * card-only: that is charged off-session, which Klarna does not do.
 */
function checkoutMethodTypes(): string[] {
  const configured = (process.env.STRIPE_PAYMENT_METHOD_TYPES ?? "")
    .split(",")
    .map((type) => type.trim().toLowerCase())
    .filter(Boolean);
  const types = configured.length > 0 ? configured : ["card", "klarna"];
  return types.includes("card") ? types : ["card", ...types];
}

/** Stripe refusing a payment method type the account has not switched on. */
function isPaymentMethodTypeRefusal(error: unknown) {
  return error instanceof PaymentError && /payment method type/i.test(error.message);
}

class StripeGateway implements PaymentGateway {
  readonly mode = "stripe" as const;

  constructor(private readonly secretKey: string) {}

  private async call<T>(
    method: "GET" | "POST",
    path: string,
    params: Record<string, unknown> = {},
    idempotencyKey?: string,
    /** Act on a vendor's connected account rather than GLAMNET's own. */
    stripeAccount?: string,
  ): Promise<T> {
    const body = encodeForm(params).join("&");
    const url = method === "GET" && body ? `${STRIPE_API}${path}?${body}` : `${STRIPE_API}${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${this.secretKey}`,
        // Pinned so response shapes (e.g. latest_charge on a capture) do not
        // shift with the account's default API version.
        "stripe-version": "2024-06-20",
        "content-type": "application/x-www-form-urlencoded",
        // Retrying a request that timed out must not place a second hold or
        // pay a vendor twice.
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
        ...(stripeAccount ? { "stripe-account": stripeAccount } : {}),
      },
      body: method === "POST" ? body : undefined,
      cache: "no-store",
    });
    const payload = (await response.json()) as T & {
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new PaymentError(payload.error?.message ?? `Stripe returned ${response.status}.`);
    }
    return payload;
  }

  /**
   * POST with the checkout method types, falling back to cards alone when
   * Stripe refuses one (e.g. Klarna not activated on this account), so a
   * dashboard setting can never stop customers paying by card. The fallback
   * uses its own idempotency key: Stripe replays the refusal for the first.
   */
  private async postWithCheckoutMethods<T>(
    path: string,
    params: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<T> {
    const types = checkoutMethodTypes();
    try {
      return await this.call<T>("POST", path, { ...params, payment_method_types: types }, idempotencyKey);
    } catch (error) {
      if (types.length === 1 || !isPaymentMethodTypeRefusal(error)) throw error;
      console.warn(`[payments] ${types.join(",")} refused, falling back to card only:`, (error as Error).message);
      return this.call<T>("POST", path, { ...params, payment_method_types: CARD_ONLY }, `${idempotencyKey}-card`);
    }
  }

  async createConnectedAccount(input: { email: string; providerId: string }) {
    const account = await this.call<{ id: string }>(
      "POST",
      "/accounts",
      {
        // An Express account, spelled out so who carries what is explicit:
        // GLAMNET pays Stripe's fees and is responsible for losses (a
        // negative balance), and the vendor gets the Express dashboard.
        controller: {
          fees: { payer: "application" },
          losses: { payments: "application" },
          requirement_collection: "stripe",
          stripe_dashboard: { type: "express" },
        },
        country: "GB",
        email: input.email,
        business_type: "individual",
        capabilities: { transfers: { requested: true } },
        // Payout guardrails 1 and 3 from the start, before any money arrives.
        settings: PAYOUT_CONTROL_SETTINGS,
        metadata: { providerId: input.providerId },
      },
      // Unique per attempt. Stripe replays whatever it first answered to a
      // key for 24 hours, errors included, so a fixed per-vendor key would
      // keep returning a refusal (e.g. from before Connect was enabled) long
      // after the cause is fixed. Duplicates are prevented by the caller
      // checking and claiming stripeAccountId instead.
      `account-${input.providerId}-${randomUUID()}`,
    );
    return account.id;
  }

  async createOnboardingLink(input: {
    accountId: string;
    refreshUrl: string;
    returnUrl: string;
  }) {
    const link = await this.call<{ url: string }>("POST", "/account_links", {
      account: input.accountId,
      refresh_url: input.refreshUrl,
      return_url: input.returnUrl,
      type: "account_onboarding",
    });
    return link.url;
  }

  async payoutsEnabled(accountId: string) {
    const account = await this.call<{ payouts_enabled?: boolean }>(
      "GET",
      `/accounts/${encodeURIComponent(accountId)}`,
    );
    return Boolean(account.payouts_enabled);
  }

  async createDashboardLink(input: { accountId: string }) {
    const link = await this.call<{ url: string }>(
      "POST",
      `/accounts/${encodeURIComponent(input.accountId)}/login_links`,
    );
    return link.url;
  }

  async authorise(input: {
    bookingId: string;
    amountMinor: number;
    customerEmail: string;
    description: string;
    attempt?: number;
    klarnaOnly?: boolean;
  }): Promise<Authorisation> {
    const params = {
      amount: input.amountMinor,
      currency: "gbp",
      capture_method: "manual",
      receipt_email: input.customerEmail,
      description: input.description,
      // Groups the charge and its later transfer in the Stripe dashboard.
      transfer_group: `booking_${input.bookingId}`,
      metadata: { bookingId: input.bookingId },
    };
    const key = input.attempt ? `hold-${input.bookingId}-${input.attempt}` : `hold-${input.bookingId}`;
    type Intent = { id: string; client_secret: string; status: string };
    const intent = input.klarnaOnly
      ? await this.call<Intent>("POST", "/payment_intents", { ...params, payment_method_types: ["klarna"] }, `${key}-klarna`)
      : await this.postWithCheckoutMethods<Intent>("/payment_intents", params, key);
    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      state: mapIntentStatus(intent.status),
    };
  }

  async authorisationState(paymentIntentId: string) {
    const intent = await this.call<{ status: string }>(
      "GET",
      `/payment_intents/${encodeURIComponent(paymentIntentId)}`,
    );
    return mapIntentStatus(intent.status);
  }

  /**
   * Capture a hold, recovering from a refusal that only says it was already
   * done. A retry outliving its idempotency key (24 hours) is refused with
   * "unexpected state" rather than replayed: if the payment was in fact
   * captured, for the amount asked, that is success and the payout must still
   * go out. A hold that is gone is reported as such ({@link HoldGoneError}).
   */
  private async capture(input: {
    bookingId: string;
    paymentIntentId: string;
    captureMinor?: number;
  }): Promise<{ latestCharge: string | null; alreadyCaptured: boolean }> {
    const path = `/payment_intents/${encodeURIComponent(input.paymentIntentId)}`;
    try {
      const captured = await this.call<{ latest_charge: string | null }>(
        "POST",
        `${path}/capture`,
        input.captureMinor !== undefined ? { amount_to_capture: input.captureMinor } : {},
        `capture-${input.bookingId}`,
      );
      return { latestCharge: captured.latest_charge, alreadyCaptured: false };
    } catch (error) {
      if (!(error instanceof PaymentError)) throw error;
      const intent = await this.call<{ status: string; latest_charge: string | null; amount_received: number }>(
        "GET",
        path,
      ).catch(() => null);
      if (!intent) throw error;
      if (
        intent.status === "succeeded" &&
        (input.captureMinor === undefined || intent.amount_received === input.captureMinor)
      ) {
        console.warn(`[payments] booking ${input.bookingId}: hold was already captured; carrying on.`);
        return { latestCharge: intent.latest_charge, alreadyCaptured: true };
      }
      if (intent.status === "canceled") throw new HoldGoneError();
      throw error;
    }
  }

  /**
   * The booking's payout transfer, if one was already made: a release that
   * captured and paid but never recorded it, retried after its idempotency
   * key ran out, must find it rather than pay the vendor a second time. Tips
   * are separate transfers in the same group and don't count.
   */
  private async existingPayoutTransfer(bookingId: string, destination: string): Promise<string | null> {
    const transfers = await this.call<{
      data: { id: string; destination: string; metadata?: Record<string, string> }[];
    }>("GET", "/transfers", { transfer_group: `booking_${bookingId}`, limit: 100 });
    const payout = transfers.data.find(
      (transfer) => transfer.destination === destination && transfer.metadata?.tip !== "true",
    );
    return payout?.id ?? null;
  }

  async captureAndTransfer(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    payoutMinor: number;
    captureMinor?: number;
  }) {
    const captured = await this.capture(input);
    if (input.payoutMinor <= 0) return { transferId: "" };
    if (captured.alreadyCaptured) {
      const existing = await this.existingPayoutTransfer(input.bookingId, input.destinationAccountId);
      if (existing) return { transferId: existing };
    }
    const transfer = await this.call<{ id: string }>(
      "POST",
      "/transfers",
      {
        amount: input.payoutMinor,
        currency: "gbp",
        destination: input.destinationAccountId,
        transfer_group: `booking_${input.bookingId}`,
        source_transaction: captured.latestCharge ?? undefined,
        metadata: { bookingId: input.bookingId },
      },
      `transfer-${input.bookingId}`,
    );
    return { transferId: transfer.id };
  }

  async transferFromBalance(input: {
    bookingId: string;
    destinationAccountId: string;
    amountMinor: number;
  }) {
    if (input.amountMinor <= 0) return { transferId: "" };
    // No source_transaction: the funds come from the platform balance, where
    // the voucher purchase settled. Its own idempotency key, so it can never
    // collide with a charge-backed payout for the same booking.
    const transfer = await this.call<{ id: string }>(
      "POST",
      "/transfers",
      {
        amount: input.amountMinor,
        currency: "gbp",
        destination: input.destinationAccountId,
        transfer_group: `booking_${input.bookingId}`,
        metadata: { bookingId: input.bookingId, fundedBy: "gift_voucher" },
      },
      `voucher-transfer-${input.bookingId}`,
    );
    return { transferId: transfer.id };
  }

  async transferHeldPayout(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    amountMinor: number;
  }) {
    if (input.amountMinor <= 0) return { transferId: "" };
    const intent = await this.call<{ latest_charge: string | null }>(
      "GET",
      `/payment_intents/${encodeURIComponent(input.paymentIntentId)}`,
    );
    const transfer = await this.call<{ id: string }>(
      "POST",
      "/transfers",
      {
        amount: input.amountMinor,
        currency: "gbp",
        destination: input.destinationAccountId,
        transfer_group: `booking_${input.bookingId}`,
        source_transaction: intent.latest_charge ?? undefined,
        metadata: { bookingId: input.bookingId, held: "true" },
      },
      // The same key a release would have used: a held payout and an
      // immediate one can never both go out for one booking.
      `transfer-${input.bookingId}`,
    );
    return { transferId: transfer.id };
  }

  async transferTip(input: {
    bookingId: string;
    paymentIntentId: string;
    destinationAccountId: string;
    amountMinor: number;
  }) {
    if (input.amountMinor <= 0) return { transferId: "" };
    const intent = await this.call<{ latest_charge: string | null }>(
      "GET",
      `/payment_intents/${encodeURIComponent(input.paymentIntentId)}`,
    );
    const transfer = await this.call<{ id: string }>(
      "POST",
      "/transfers",
      {
        amount: input.amountMinor,
        currency: "gbp",
        destination: input.destinationAccountId,
        transfer_group: `booking_${input.bookingId}`,
        source_transaction: intent.latest_charge ?? undefined,
        metadata: { bookingId: input.bookingId, tip: "true" },
      },
      `tip-transfer-${input.bookingId}`,
    );
    return { transferId: transfer.id };
  }

  async void(paymentIntentId: string) {
    const path = `/payment_intents/${encodeURIComponent(paymentIntentId)}`;
    try {
      await this.call("POST", `${path}/cancel`);
    } catch (error) {
      // Already cancelled (by Stripe when a hold lapses, or by an earlier
      // attempt): the hold is gone, which is what was asked for. Anything
      // else, a captured payment included, is still a failure.
      const intent = await this.call<{ status: string }>("GET", path).catch(() => null);
      if (intent?.status !== "canceled") throw error;
    }
  }

  async ensureCustomer(input: { customerId: string; email: string; name: string; existingId: string }) {
    if (input.existingId) return input.existingId;
    const customer = await this.call<{ id: string }>(
      "POST",
      "/customers",
      { email: input.email, name: input.name, metadata: { customerId: input.customerId } },
      // Per attempt, like connected accounts: a fixed key would replay a
      // failure for 24 hours. The caller stores the id, so a customer is
      // created once in practice.
      `customer-${input.customerId}-${randomUUID()}`,
    );
    return customer.id;
  }

  async saveCard(input: { bookingId: string; stripeCustomerId: string; attempt?: number }): Promise<SavedCard> {
    const intent = await this.call<SetupIntentPayload>(
      "POST",
      "/setup_intents",
      {
        customer: input.stripeCustomerId,
        usage: "off_session",
        payment_method_types: CARD_ONLY,
        metadata: { bookingId: input.bookingId },
      },
      input.attempt ? `setup-${input.bookingId}-${input.attempt}` : `setup-${input.bookingId}`,
    );
    return fromSetupIntent(intent);
  }

  async savedCardState(setupIntentId: string): Promise<SavedCard> {
    const intent = await this.call<SetupIntentPayload>(
      "GET",
      `/setup_intents/${encodeURIComponent(setupIntentId)}`,
    );
    return fromSetupIntent(intent);
  }

  async authoriseSaved(input: {
    bookingId: string;
    amountMinor: number;
    stripeCustomerId: string;
    paymentMethodId: string;
    description: string;
    attempt: number;
  }) {
    try {
      const intent = await this.call<{ id: string; status: string; last_payment_error?: { message?: string } }>(
        "POST",
        "/payment_intents",
        {
          amount: input.amountMinor,
          currency: "gbp",
          capture_method: "manual",
          customer: input.stripeCustomerId,
          payment_method: input.paymentMethodId,
          off_session: true,
          confirm: true,
          description: input.description,
          transfer_group: `booking_${input.bookingId}`,
          metadata: { bookingId: input.bookingId },
        },
        `hold-${input.bookingId}-${input.attempt}`,
      );
      return {
        paymentIntentId: intent.id,
        clientSecret: null,
        state: mapIntentStatus(intent.status),
        failureReason: intent.last_payment_error?.message ?? "",
      };
    } catch (error) {
      // A declined saved card is an answer, not a crash: the customer is asked
      // to put in another one.
      if (error instanceof PaymentError) {
        return { paymentIntentId: "", clientSecret: null, state: "FAILED" as const, failureReason: error.message };
      }
      throw error;
    }
  }

  async refund(input: { bookingId: string; paymentIntentId: string; amountMinor: number }) {
    const refund = await this.call<{ id: string }>(
      "POST",
      "/refunds",
      {
        payment_intent: input.paymentIntentId,
        amount: input.amountMinor,
        reason: "requested_by_customer",
        metadata: { bookingId: input.bookingId },
      },
      `refund-${input.bookingId}`,
    );
    return { refundId: refund.id };
  }

  async reverseTransfer(input: { bookingId: string; transferId: string; amountMinor: number; idempotencyKey?: string }) {
    const reversal = await this.call<{ id: string }>(
      "POST",
      `/transfers/${encodeURIComponent(input.transferId)}/reversals`,
      { amount: input.amountMinor, metadata: { bookingId: input.bookingId } },
      input.idempotencyKey ?? `reversal-${input.bookingId}`,
    );
    return { reversalId: reversal.id };
  }

  async applyPayoutControls(accountId: string) {
    // The update answers with the account as Stripe now holds it: the read-back.
    const account = await this.call<StripeAccount>(
      "POST",
      `/accounts/${encodeURIComponent(accountId)}`,
      { settings: PAYOUT_CONTROL_SETTINGS },
    );
    return payoutControlsOf(account);
  }

  async vendorAccountState(accountId: string): Promise<VendorAccountState> {
    const account = await this.call<StripeAccount>("GET", `/accounts/${encodeURIComponent(accountId)}`);
    const balance = await this.call<{
      available?: { amount: number; currency: string }[];
      pending?: { amount: number; currency: string }[];
    }>("GET", "/balance", {}, undefined, accountId);
    const gbp = (rows: { amount: number; currency: string }[] = []) =>
      rows.filter((row) => row.currency === "gbp").reduce((sum, row) => sum + row.amount, 0);
    const destinations = account.external_accounts?.data ?? [];
    const main = destinations.find((destination) => destination.default_for_currency) ?? destinations[0];
    return {
      availableMinor: gbp(balance.available),
      pendingMinor: gbp(balance.pending),
      payoutsEnabled: Boolean(account.payouts_enabled),
      underReview: Boolean(account.requirements?.disabled_reason),
      paysToCard: main?.object === "card",
    };
  }

  async transferNet(transferId: string) {
    const transfer = await this.call<{ amount: number; amount_reversed?: number }>(
      "GET",
      `/transfers/${encodeURIComponent(transferId)}`,
    );
    return transfer.amount - (transfer.amount_reversed ?? 0);
  }

  async createVendorPayout(input: { accountId: string; bookingId: string; amountMinor: number; idempotencyKey: string }) {
    const payout = await this.call<{ id: string }>(
      "POST",
      "/payouts",
      {
        amount: input.amountMinor,
        currency: "gbp",
        description: `GLAMNET booking ${input.bookingId}`,
        metadata: { bookingId: input.bookingId },
      },
      input.idempotencyKey,
      input.accountId,
    );
    return { payoutId: payout.id };
  }

  async createCheckout(input: CheckoutRequest) {
    const session = await this.postWithCheckoutMethods<{ id: string; url: string }>(
      "/checkout/sessions",
      {
        mode: "payment",
        customer_email: input.customerEmail,
        client_reference_id: input.reference,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "gbp",
              unit_amount: input.amountMinor,
              product_data: { name: input.name, description: input.description },
            },
          },
        ],
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        expires_at: Math.floor(input.expiresAt.getTime() / 1000),
        metadata: input.metadata,
        payment_intent_data: { description: input.name, metadata: input.metadata },
      },
      `checkout-${input.reference}`,
    );
    return { sessionId: session.id, url: session.url };
  }

  async checkoutState(sessionId: string): Promise<CheckoutState> {
    const session = await this.call<{ status: string; payment_status: string; payment_intent: string | null }>(
      "GET",
      `/checkout/sessions/${encodeURIComponent(sessionId)}`,
    );
    return {
      paid: session.payment_status === "paid",
      expired: session.status === "expired",
      paymentIntentId: session.payment_intent ?? "",
    };
  }

  async createPayment(input: PaymentRequest) {
    const intent = await this.postWithCheckoutMethods<{ id: string; client_secret: string }>(
      "/payment_intents",
      {
        amount: input.amountMinor,
        currency: "gbp",
        description: input.description,
        receipt_email: input.receiptEmail || undefined,
        metadata: input.metadata,
      },
      `payment-${input.reference}`,
    );
    return { paymentIntentId: intent.id, clientSecret: intent.client_secret };
  }

  async paymentState(paymentIntentId: string): Promise<PaymentState> {
    const intent = await this.call<{ status: string; latest_charge: { created: number } | string | null }>(
      "GET",
      `/payment_intents/${encodeURIComponent(paymentIntentId)}`,
      { expand: ["latest_charge"] },
    );
    const paid = intent.status === "succeeded";
    const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
    return {
      paid,
      closed: intent.status === "canceled",
      paidAt: paid ? (charge ? new Date(charge.created * 1000) : new Date()) : null,
    };
  }

  async cancelPayment(paymentIntentId: string) {
    try {
      await this.call("POST", `/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`);
    } catch (error) {
      // Already paid or already cancelled: there is nothing to stop.
      const state = await this.paymentState(paymentIntentId).catch(() => null);
      if (!state || (!state.paid && !state.closed)) throw error;
    }
  }

  async refundPayment(input: { reference: string; paymentIntentId: string; amountMinor: number }) {
    const refund = await this.call<{ id: string }>(
      "POST",
      "/refunds",
      { payment_intent: input.paymentIntentId, amount: input.amountMinor, metadata: { reference: input.reference } },
      `refund-${input.reference}`,
    );
    return { refundId: refund.id };
  }
}

interface SetupIntentPayload {
  id: string;
  client_secret: string;
  status: string;
  payment_method: string | null;
}

function fromSetupIntent(intent: SetupIntentPayload): SavedCard {
  return {
    setupIntentId: intent.id,
    clientSecret: intent.client_secret,
    state:
      intent.status === "succeeded"
        ? "SAVED"
        : intent.status === "canceled"
          ? "FAILED"
          : "PENDING",
    paymentMethodId: intent.payment_method ?? "",
  };
}

function mapIntentStatus(status: string): AuthorisationState {
  switch (status) {
    case "requires_capture":
      return "AUTHORISED";
    case "succeeded":
      return "CAPTURED";
    case "canceled":
      return "VOIDED";
    case "requires_payment_method":
    case "requires_confirmation":
    case "requires_action":
    case "processing":
      return "PENDING_AUTHORISATION";
    default:
      return "FAILED";
  }
}

// --- Simulated ------------------------------------------------------------

class SimulatedGateway implements PaymentGateway {
  readonly mode = "simulated" as const;

  async createConnectedAccount(input: { providerId: string }) {
    return `sim_acct_${input.providerId}`;
  }

  async applyPayoutControls(): Promise<PayoutControls> {
    return { manualPayouts: true, debitNegativeBalances: true, lossesOnPlatform: true };
  }

  async vendorAccountState(): Promise<VendorAccountState> {
    return { availableMinor: 0, pendingMinor: 0, payoutsEnabled: true, underReview: false, paysToCard: false };
  }

  async transferNet() {
    // No money moved, so none waits to be paid out.
    return 0;
  }

  async createVendorPayout(input: { bookingId: string }) {
    return { payoutId: `sim_po_${input.bookingId}` };
  }

  async createOnboardingLink(input: { returnUrl: string }) {
    // Straight back: there is no bank form to fill in on a test deployment.
    return input.returnUrl;
  }

  async payoutsEnabled() {
    return true;
  }

  async createDashboardLink(input: { returnUrl: string }) {
    // No Stripe dashboard on a test deployment: straight back.
    return input.returnUrl;
  }

  async authorise(input: { bookingId: string; attempt?: number }): Promise<Authorisation> {
    return {
      paymentIntentId: input.attempt ? `sim_pi_${input.bookingId}_${input.attempt}` : `sim_pi_${input.bookingId}`,
      clientSecret: null,
      state: "AUTHORISED",
    };
  }

  async authorisationState() {
    return "AUTHORISED" as const;
  }

  async captureAndTransfer(input: { bookingId: string; payoutMinor: number }) {
    return { transferId: input.payoutMinor > 0 ? `sim_tr_${input.bookingId}` : "" };
  }

  async transferHeldPayout(input: { bookingId: string; amountMinor: number }) {
    return { transferId: input.amountMinor > 0 ? `sim_tr_${input.bookingId}` : "" };
  }

  async transferTip(input: { bookingId: string; amountMinor: number }) {
    return { transferId: input.amountMinor > 0 ? `sim_tr_tip_${input.bookingId}` : "" };
  }

  async void() {}

  async ensureCustomer(input: { customerId: string; existingId: string }) {
    return input.existingId || `sim_cus_${input.customerId}`;
  }

  async saveCard(input: { bookingId: string }): Promise<SavedCard> {
    return { setupIntentId: `sim_seti_${input.bookingId}`, clientSecret: null, state: "SAVED", paymentMethodId: "sim_pm_card" };
  }

  async savedCardState(setupIntentId: string): Promise<SavedCard> {
    return { setupIntentId, clientSecret: null, state: "SAVED", paymentMethodId: "sim_pm_card" };
  }

  async authoriseSaved(input: { bookingId: string; attempt: number }) {
    return {
      paymentIntentId: `sim_pi_${input.bookingId}_${input.attempt}`,
      clientSecret: null,
      state: "AUTHORISED" as const,
      failureReason: "",
    };
  }

  async transferFromBalance(input: { bookingId: string; amountMinor: number }) {
    return { transferId: input.amountMinor > 0 ? `sim_tr_voucher_${input.bookingId}` : "" };
  }

  async refund(input: { bookingId: string }) {
    return { refundId: `sim_re_${input.bookingId}` };
  }

  async reverseTransfer(input: { bookingId: string }) {
    return { reversalId: `sim_trr_${input.bookingId}` };
  }

  async createCheckout(input: CheckoutRequest) {
    // No payment page on a test deployment: straight to the success page,
    // which then reads the session as paid.
    return { sessionId: `sim_cs_${input.reference}`, url: input.successUrl };
  }

  async checkoutState(sessionId: string): Promise<CheckoutState> {
    return { paid: true, expired: false, paymentIntentId: sessionId.replace("sim_cs_", "sim_pi_") };
  }

  async createPayment(input: PaymentRequest) {
    // No card form on a test deployment: the payment reads as made at once.
    return { paymentIntentId: `sim_pi_${input.reference}`, clientSecret: null };
  }

  async paymentState(): Promise<PaymentState> {
    return { paid: true, closed: false, paidAt: new Date() };
  }

  async cancelPayment() {}

  async refundPayment(input: { reference: string }) {
    return { refundId: `sim_re_${input.reference}` };
  }
}

let gateway: PaymentGateway | null = null;

export function paymentGateway(): PaymentGateway {
  if (!gateway) {
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    gateway = key ? new StripeGateway(key) : new SimulatedGateway();
  }
  return gateway;
}

/** The browser needs the publishable key to mount Stripe Elements. */
export function stripePublishableKey(): string | null {
  return process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || null;
}
