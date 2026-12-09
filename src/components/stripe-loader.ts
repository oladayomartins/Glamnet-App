import { loadStripe, type Stripe } from "@stripe/stripe-js";

/** Loaded once per page, and only when a publishable key exists. */
let stripePromise: Promise<Stripe | null> | null = null;

/** Stripe.js for Elements, or null when card payments aren't configured. */
export function loadStripeClient(): Promise<Stripe | null> | null {
  const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!key) return null;
  stripePromise ??= loadStripe(key);
  return stripePromise;
}
