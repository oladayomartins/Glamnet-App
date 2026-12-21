import type { MetadataRoute } from "next";

/** PWA manifest — GLAMNET is delivered as an installable web app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GLAMNET",
    short_name: "GLAMNET",
    description:
      "The UK's marketplace for the Black and Asian beauty, wellness and celebrations community — find and book verified vendors at their home salon, private room or chair, or get one to you at short notice.",
    start_url: "/",
    id: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "en-GB",
    dir: "ltr",
    categories: ["lifestyle", "beauty", "shopping"],
    prefer_related_applications: false,
    // Tapping the icon or a notification brings the open app to the front
    // rather than starting a second copy (Chrome and Edge; others ignore it).
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    // Pure black, the site header bar and --glam-canvas in dark mode: the
    // splash screen and status bar run straight into the header. Update them
    // together with the tokens in globals.css.
    background_color: "#000000",
    theme_color: "#000000",
    // The "GN" tile: the brand mark's letters in white on black, matching the
    // black header (cut from public/brand/glamnet-mark.png). Installing (and
    // so push on iPhone) needs raster icons, and "maskable" lets Android crop
    // to its own shape — its letters sit inside the 80% safe zone.
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Long-press the app icon (Android, Windows, macOS) for these.
    shortcuts: [
      { name: "Find a vendor", short_name: "Find a vendor", url: "/salons", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Book a service", short_name: "Book", url: "/search", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "My bookings", short_name: "Bookings", url: "/account", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Vendor dashboard", short_name: "Dashboard", url: "/provider", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
