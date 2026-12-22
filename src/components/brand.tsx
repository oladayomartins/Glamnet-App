import Image from "next/image";

/**
 * The GLAMNET lockup: the "GN" tile beside the wordmark. Source files live in
 * public/brand/ — replace them there rather than re-drawing or re-lettering
 * the mark in code.
 *
 * Everywhere the logo appears it is the main foil-gold logo
 * (glamnet-logo.png) with its lens-flare glow (part of the brand identity).
 * The site header, footer and voucher card are black, so the foil gold sits
 * on them as drawn. Where the ground turns white in light mode, `adaptive`
 * swaps in the deeper-gold cut of the same artwork (glamnet-logo-on-light.png)
 * so it keeps its contrast, with globals.css showing whichever matches the
 * theme.
 */
export function GlamNetLogo({
  height = 28,
  className = "",
  priority = false,
  adaptive = false,
}: {
  height?: number;
  className?: string;
  priority?: boolean;
  adaptive?: boolean;
}) {
  // Every cut is 1200 × 215.
  const width = Math.round((height * 1200) / 215);
  const logo = (src: string, themeClass: string) => (
    <Image
      src={src}
      alt="GLAMNET"
      width={width}
      height={height}
      priority={priority}
      className={`shrink-0 ${themeClass} ${className}`}
      style={{ width, height }}
    />
  );
  if (!adaptive) return logo("/brand/glamnet-logo.png", "");
  return (
    <>
      {logo("/brand/glamnet-logo-on-light.png", "glam-logo-light-ground")}
      {logo("/brand/glamnet-logo.png", "glam-logo-dark-ground")}
    </>
  );
}

/** The "GN" app-icon tile on its own, for places too small for the lockup. */
export function GlamNetMark({
  size = 32,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Image
      src="/brand/glamnet-mark.png"
      alt=""
      aria-hidden
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
    />
  );
}
