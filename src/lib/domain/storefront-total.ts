/**
 * The total a storefront shows before the server has priced a time.
 *
 * Everything that doesn't depend on the time is known up front: the menu
 * prices, the flat trust fee every booking carries, and the travel fee when
 * the vendor comes to the customer. Only a short-notice (emergency) surcharge
 * waits for a time, and once one is picked the server's quote replaces this.
 * Showing the bare menu subtotal instead made the price jump at checkout, and
 * disagree with the search card the customer clicked through from.
 */
export function storefrontEstimateMinor(input: {
  basketMinor: number;
  trustFeeMinor: number;
  travelFeeMinor: number;
  travelling: boolean;
}): number {
  if (input.basketMinor <= 0) return 0;
  return input.basketMinor + input.trustFeeMinor + (input.travelling ? input.travelFeeMinor : 0);
}

/** The server's quote when it is for what is chosen now, else the estimate. */
export function storefrontTotalMinor(
  estimateMinor: number,
  quote: { chargeMinor: number; priceKey: string } | null,
  priceKey: string | null,
): { totalMinor: number; quoted: boolean } {
  if (quote && priceKey && quote.priceKey === priceKey) return { totalMinor: quote.chargeMinor, quoted: true };
  return { totalMinor: estimateMinor, quoted: false };
}
