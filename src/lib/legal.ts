/**
 * The business behind GLAMNET, as the legal pages state it.
 *
 * Fill these in once and every page picks them up. Empty fields are left out
 * of the text rather than shown as blanks.
 */
export const LEGAL = {
  /** The trading name customers know. */
  tradingName: "GLAMNET",
  /** Registered company name, as the GLAMNET policy names it. */
  companyName: "GLAMNET LTD",
  /** Companies House number. */
  companyNumber: "",
  /** Registered office address. */
  registeredAddress: "",
  /** ICO registration number (data protection fee). */
  icoNumber: "",
  /** Where customers, vendors and data requests go. */
  contactEmail: "support@glamnetapp.com",
  /** When the policies last changed. Update with any change to the text. */
  lastUpdated: "29 November 2026",
} as const;

/**
 * The vendor declaration under the GLAMNET policy §2. Bump the version when
 * its wording (or the vendor terms it points to) changes materially, and every
 * vendor is asked to accept it again before their next approval.
 */
export const VENDOR_DECLARATION_VERSION = "2026-11-29";

export const VENDOR_DECLARATION_TEXT =
  "I confirm I'm self-employed and have the legal right to work in the UK, I handle my own HMRC tax, I hold the insurance, council licences and qualifications my services need and keep my workspace hygienic, and every photo I upload is my own work. I agree to the GLAMNET Terms & Conditions.";

/** Whether a vendor has accepted the current declaration. */
export function hasCurrentDeclaration(vendor: { declarationVersion: string }): boolean {
  return vendor.declarationVersion === VENDOR_DECLARATION_VERSION;
}

/** "Glamnet Ltd (company 12345678), registered office …" or just the trading name. */
export function whoWeAre(): string {
  const parts: string[] = [];
  if (LEGAL.companyName) {
    parts.push(
      `${LEGAL.tradingName} is operated by ${LEGAL.companyName}` +
        (LEGAL.companyNumber ? ` (company number ${LEGAL.companyNumber})` : "") +
        (LEGAL.registeredAddress ? `, registered office ${LEGAL.registeredAddress}` : "") +
        ".",
    );
  } else {
    parts.push(`${LEGAL.tradingName} ("we", "us") runs the website and app at glamnetapp.com.`);
  }
  return parts.join(" ");
}
