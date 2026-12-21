import { Images, SealCheck } from "@phosphor-icons/react/dist/ssr";

/**
 * A vendor's trust tier, wherever their name is shown to clients. Every tier
 * says something positive and true — there is no "Not verified":
 *
 *   - Verified: the optional badge. GLAMNET has checked their insurance,
 *     licence or certificate.
 *   - Portfolio checked: 4+ photos of their own work, a linked Instagram or
 *     TikTok, and ID and bank checked by Stripe. Automatic.
 *   - New: listed and bookable, still building their GLAMNET profile.
 */
export function VerifiedBadge({
  verified,
  portfolioChecked = false,
  size = 16,
  label = false,
}: {
  verified: boolean;
  /** Tier 1, shown when the vendor isn't Verified. */
  portfolioChecked?: boolean;
  /** Icon size in px. */
  size?: number;
  /** Show the word "Verified" beside the seal, not only the seal. */
  label?: boolean;
}) {
  if (verified) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-accent-700" title="Verified badge: insurance, licence or certificate checked by GLAMNET">
        <SealCheck size={size} weight="fill" className="text-accent-500" aria-label={label ? undefined : "Verified"} aria-hidden={label || undefined} />
        {label ? <span className="font-sans text-xs font-semibold">Verified</span> : null}
      </span>
    );
  }
  if (portfolioChecked) {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-normal-soft px-2 py-0.5 font-sans text-[11px] font-semibold leading-tight text-normal-ink ring-1 ring-normal/25"
        title="Portfolio checked: real photos of their own work, a linked Instagram or TikTok, and ID and bank checked by Stripe"
      >
        <Images size={12} weight="fill" aria-hidden />
        Portfolio checked
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border border-line bg-sunken px-2 py-0.5 font-sans text-[11px] font-semibold leading-tight text-ink-muted"
      title="New to GLAMNET: listed and bookable, still building their profile"
    >
      New to GLAMNET
    </span>
  );
}
