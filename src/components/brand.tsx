import Image from "next/image";

/**
 * The GLAMNET lockup: the "GN" tile beside the wordmark. Source files live in
 * public/brand/ — replace them there rather than re-drawing or re-lettering
 * the mark in code.
 *
 * The site chrome is monochrome, so the lockup is too: solid white on the
 * black header and footer (glamnet-logo-white.png), solid black where the
 * ground turns white in light mode (glamnet-logo-black.png, via `adaptive`,
 * with globals.css showing whichever matches the theme). Both are cut from
 * the foil-gold master (glamnet-logo.png) with its lens-flare glow kept (it
 * is part of the brand identity), so letterforms and glow are identical; the
 * gold master is kept for share images and print.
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
  if (!adaptive) return logo("/brand/glamnet-logo-white.png", "");
  return (
    <>
      {logo("/brand/glamnet-logo-black.png", "glam-logo-light-ground")}
      {logo("/brand/glamnet-logo-white.png", "glam-logo-dark-ground")}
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
