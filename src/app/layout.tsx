import type { Metadata, Viewport } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import "./globals.css";
import { GlamNetLogo } from "@/components/brand";
import { SiteFooter } from "@/components/site-footer";
import { InstallBanner } from "@/components/pwa/install-banner";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { INSTALL_CAPTURE_SCRIPT } from "@/components/pwa/install-state";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_TITLE,
  gaMeasurementId,
  isProductionSite,
  siteUrl,
} from "@/lib/site";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { OfflineNotice } from "@/components/offline-notice";
import { JsonLd, siteLd } from "@/components/json-ld";
import {
  CustomerAppointment,
  HeaderAccount,
  HeaderAccountFallback,
  HeaderMobileMenu,
  HeaderMobileMenuFallback,
  PUBLIC_NAV,
  SiteTracking,
} from "@/components/header-account";

/**
 * The brand families, paired with the token layer in globals.css.
 *
 * Three families and no more: Inter for everything human, Inter Tight for
 * headings — the same skeleton cut narrower, so a heading can sit at 800 with
 * tight tracking and still read as the same voice — and JetBrains Mono for
 * everything exact: ids, timers, sector codes, money that ticks.
 */
const brandSans = Inter({
  variable: "--font-brand-sans",
  subsets: ["latin"],
  display: "swap",
});

const brandDisplay = Inter_Tight({
  variable: "--font-brand-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const brandMono = JetBrains_Mono({
  variable: "--font-brand-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  // Without a base, Open Graph images and canonical links are emitted as
  // relative paths, which crawlers and social scrapers discard — so a shared
  // link would preview as a bare URL.
  metadataBase: new URL(siteUrl()),
  title: {
    // Short enough to survive Google's ~60-character cut; the fuller tagline
    // stays on the Open Graph and Twitter titles below, which are not cut.
    default: SITE_TITLE,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp: { capable: true, statusBarStyle: "black", title: SITE_NAME },
  // iOS reads the home-screen icon from here, not the manifest.
  icons: { apple: "/apple-touch-icon.png" },
  // No canonical here: metadata is inherited, so a canonical of "/" on the
  // layout told search engines that every page without its own was a copy
  // of the home page. Each indexable page states its own.
  alternates: {
    types: { "application/rss+xml": [{ url: "/blog/feed.xml", title: `${SITE_NAME} beauty guides` }] },
  },
  keywords: [
    "Black hairdresser near me",
    "Afro hair salon",
    "knotless braids",
    "silk press",
    "Asian bridal makeup",
    "gele tying",
    "mobile hairdresser",
    "beauty booking UK",
  ],
  category: "beauty",
  formatDetection: { telephone: false, address: false, email: false },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "en_GB",
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
  },
  // Preview deployments must never be indexed alongside the real site.
  robots: isProductionSite()
    ? { index: true, follow: true }
    : { index: false, follow: false },
};

export const viewport: Viewport = {
  // Black, matching the header bar, so the browser chrome runs into it.
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * The root layout must stay free of data access — and must not wait for any.
 *
 * It wraps every route, including the statically prerendered 404 — so a
 * database read here forces that page to reach the database at build time,
 * and the whole build fails wherever one is not available. The emergency
 * threshold is stated with its live value on the screens where it actually
 * matters (the home page and checkout), which load it themselves.
 *
 * The viewer's own session is the one thing the chrome needs, and it is read
 * only inside <Suspense> boundaries (see header-account.tsx). Awaiting it up
 * here held back the whole document — header, page and the loading spinner
 * alike — behind a round trip to Supabase on every visit.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  const gaId = gaMeasurementId();

  return (
    <html
      lang="en-GB"
      // next-themes writes data-theme here before paint, which React would
      // otherwise flag as a hydration mismatch.
      suppressHydrationWarning
      className={`${brandSans.variable} ${brandDisplay.variable} ${brandMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-canvas font-sans text-ink">
        {/* Before hydration: Chrome's one-time install offer can fire before
            React is listening, and is lost for the visit if nobody keeps it. */}
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
        {/* Who publishes the site and how to search it, for search engines
            and AI assistants. Constants only: no data access here. */}
        <JsonLd data={siteLd()} />
        <ThemeProvider>
          {/* First in the tree so gtag is configured before any page's own
              tracking effects run. */}
          <Suspense fallback={null}>
            <SiteTracking />
          </Suspense>
          <OfflineNotice />
          <ServiceWorkerRegister />

          {/* A black bar in both themes — `on-dark` scopes the dark palette,
              so every control inside renders its dark self. */}
          <header className="on-dark sticky top-0 z-20 border-b border-white/10 bg-black text-ink">
            {/* Always the wide width, whatever the page beneath it uses: the
                full link row does not fit in the app width, and wrapped
                onto two lines on the vendor and booking screens. */}
            <div className="mx-auto flex h-16 w-full max-w-[80rem] items-center justify-between gap-2 px-4">
              <Link
                href="/"
                aria-label="GLAMNET home"
                className="tap-44 flex items-center gap-2.5"
              >
                <GlamNetLogo height={26} priority />
              </Link>
              <nav className="flex items-center gap-0.5" aria-label="Main">
                {/* The full link row from large screens; below that the links
                    live in the menu sheet so the header never wraps. */}
                {PUBLIC_NAV.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="tap-44 hidden whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-ink transition hover:bg-white/10 lg:inline-flex"
                  >
                    {item.label}
                  </Link>
                ))}

                <Suspense fallback={<HeaderAccountFallback />}>
                  <HeaderAccount />
                </Suspense>

                <span className="hidden lg:inline-flex">
                  <ThemeToggle />
                </span>
                <Suspense fallback={<HeaderMobileMenuFallback />}>
                  <HeaderMobileMenu />
                </Suspense>
              </nav>
            </div>
          </header>

          <main
            data-page-shell
            className="mx-auto w-full max-w-[var(--glam-page-max)] flex-1 px-4 py-6"
          >
            {children}
          </main>

          <SiteFooter cookieSettings={gaId !== null} />
          <Suspense fallback={null}>
            <CustomerAppointment />
          </Suspense>
          <InstallBanner />
        </ThemeProvider>
      </body>
    </html>
  );
}
