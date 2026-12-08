import type { Metadata, Viewport } from "next";
import {
  Bricolage_Grotesque,
  Instrument_Sans,
  JetBrains_Mono,
} from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { GlamNetLogo } from "@/components/brand";
import { getSessionUser } from "@/lib/auth/session";
import { SiteFooter } from "@/components/site-footer";
import { InstallBanner } from "@/components/pwa/install-banner";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { INSTALL_CAPTURE_SCRIPT } from "@/components/pwa/install-state";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TAGLINE,
  gaMeasurementId,
  isProductionSite,
  siteUrl,
} from "@/lib/site";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileMenu } from "@/components/mobile-menu";
import { UserMenu } from "@/components/user-menu";
import { OfflineNotice } from "@/components/offline-notice";
import { Analytics, GoogleTag } from "@/components/analytics";
import { JsonLd, siteLd } from "@/components/json-ld";

/**
 * The brand families, paired with the token layer in globals.css.
 *
 * Two families only, no third font ever (brand guide §03): Instrument Sans for
 * everything human, JetBrains Mono for everything exact — ids, timers, sector
 * codes, money that ticks. There is deliberately no display serif: the display
 * voice comes from weight and tight tracking, not a third typeface.
 */
const brandSans = Instrument_Sans({
  variable: "--font-brand-sans",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const brandDisplay = Bricolage_Grotesque({
  variable: "--font-brand-display",
  subsets: ["latin"],
  // Variable axis rather than fixed cuts: headings sit at 800 and the wordmark
  // at 700, and shipping one file for both is lighter than two.
  weight: ["700", "800"],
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
    default: `${SITE_NAME} — ${SITE_TAGLINE}`,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp: { capable: true, statusBarStyle: "default", title: SITE_NAME },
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
  // Obsidian Black, matching the dark canvas the app now starts in (Open
  // Marketplace Directory §1), so the browser chrome runs into the page.
  themeColor: "#121212",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Public navigation. Role-specific links are added from the session below. */
const NAV = [
  { href: "/salons", label: "Salons" },
  { href: "/search", label: "Find a service" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/blog", label: "Guides" },
  { href: "/become-a-vendor", label: "Become a vendor" },
];

/**
 * The root layout must stay free of data access.
 *
 * It wraps every route, including the statically prerendered 404 — so a
 * database read here forces that page to reach the database at build time,
 * and the whole build fails wherever one is not available. The emergency
 * threshold is stated with its live value on the screens where it actually
 * matters (the home page and checkout), which load it themselves.
 */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The only data this layout reads is the viewer's own session, which is
  // request-scoped and cannot be prerendered — so it does not reintroduce the
  // build-time database dependency that the 404 page was tripping over.
  const user = await getSessionUser();
  const gaId = gaMeasurementId();

  const roleLinks = [
    ...(user?.role === "PROVIDER"
      ? [{ href: "/account", label: "My work" }]
      : []),
    ...(user?.role === "ADMIN" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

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
              tracking effects run. Admins are staff: their clicks around the
              console would only skew the numbers, so they are never tracked. */}
          <GoogleTag measurementId={user?.role === "ADMIN" ? null : gaId} />
          <Analytics
            measurementId={user?.role === "ADMIN" ? null : gaId}
            user={user ? { id: user.appUserId, role: user.role } : null}
          />
          <OfflineNotice />
          <ServiceWorkerRegister />

          <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur">
            <div className="mx-auto flex w-full max-w-[var(--glam-page-max)] items-center justify-between gap-2 px-4 py-3">
              <Link
                href="/"
                aria-label="GLAMNET home"
                className="tap-44 flex items-center gap-2.5"
              >
                <GlamNetLogo height={28} priority adaptive />
              </Link>
              <nav className="flex items-center gap-1" aria-label="Main">
                {/* The full link row from large screens; below that the links
                    live in the menu sheet so the header never wraps. */}
                {[...NAV, ...roleLinks].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="tap-44 hidden rounded-glam-sm px-3 py-1.5 text-sm font-medium text-ink-muted transition hover:bg-sunken hover:text-ink lg:inline-flex"
                  >
                    {item.label}
                  </Link>
                ))}

                {user ? (
                  <UserMenu name={user.name} email={user.email} avatarUrl={user.avatarUrl} role={user.role} />
                ) : (
                  <>
                    {/* Sign up is the quiet option, Sign in the button. */}
                    <Link
                      href="/sign-up"
                      className="tap-44 hidden rounded-glam-sm px-3 py-1.5 text-sm font-semibold text-ink transition hover:text-accent-700 sm:inline-flex"
                    >
                      Sign up
                    </Link>
                    <Link
                      href="/sign-in"
                      className="tap-44 ml-1 inline-flex min-h-10 items-center rounded-full bg-metal px-4 text-sm font-bold text-metal-ink shadow-card transition hover:brightness-105"
                    >
                      Sign in
                    </Link>
                  </>
                )}

                <span className="hidden lg:inline-flex">
                  <ThemeToggle />
                </span>
                <MobileMenu links={[...NAV, ...roleLinks, { href: "/support", label: "Help & support" }]} signedIn={Boolean(user)} />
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
          <InstallBanner />
        </ThemeProvider>
      </body>
    </html>
  );
}
