import Link from "next/link";
import { getSessionUser } from "@/lib/auth/session";
import { gaMeasurementId } from "@/lib/site";
import { UserMenu } from "./user-menu";
import { MobileMenu } from "./mobile-menu";
import { Analytics, GoogleTag } from "./analytics";
import { AppointmentPopup } from "./appointment-popup";

/**
 * The parts of the site chrome that depend on who is signed in.
 *
 * Each is its own async component, rendered inside a <Suspense> boundary by
 * the root layout. Looking the viewer up costs a round trip to Supabase and a
 * database read; when the layout awaited that itself, nothing at all — not
 * the header, not the page's loading spinner — could reach the browser until
 * it finished. Now the shell paints straight away and these stream in.
 * getSessionUser is request-cached, so the three share one lookup.
 */

/** Public navigation. Role-specific links are added from the session. */
export const PUBLIC_NAV = [
  { href: "/salons", label: "Salons" },
  { href: "/search", label: "Find a service" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/blog", label: "Guides" },
  { href: "/gift-vouchers", label: "Gift vouchers" },
  { href: "/become-a-vendor", label: "Become a vendor" },
];

type Viewer = Awaited<ReturnType<typeof getSessionUser>>;

function roleLinks(user: Viewer) {
  return [
    ...(user?.role === "PROVIDER" ? [{ href: "/account", label: "My work" }] : []),
    ...(user?.role === "ADMIN" ? [{ href: "/admin", label: "Admin" }] : []),
  ];
}

const NAV_LINK =
  "tap-44 hidden whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-ink transition hover:bg-white/10 lg:inline-flex";

/** Role links on large screens, then the account menu or the sign-in pair. */
export async function HeaderAccount() {
  const user = await getSessionUser();
  return (
    <>
      {roleLinks(user).map((item) => (
        <Link key={item.href} href={item.href} className={NAV_LINK}>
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
            className="tap-44 hidden whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold text-ink transition hover:bg-white/10 sm:inline-flex"
          >
            Sign up
          </Link>
          <Link
            href="/sign-in"
            className="tap-44 ml-1 inline-flex min-h-10 items-center rounded-full bg-metal px-4 text-sm font-semibold text-metal-ink transition"
          >
            Sign in
          </Link>
        </>
      )}
    </>
  );
}

/** Holds the account control's place while the viewer is looked up. */
export function HeaderAccountFallback() {
  return <span aria-hidden className="ml-1 inline-flex h-10 w-10 rounded-full bg-sunken sm:w-20" />;
}

/** The phone and tablet menu, with the viewer's own links in it. */
export async function HeaderMobileMenu() {
  const user = await getSessionUser();
  return (
    <MobileMenu
      links={[...PUBLIC_NAV, ...roleLinks(user), { href: "/support", label: "Help & support" }]}
      signedIn={Boolean(user)}
    />
  );
}

/** Same footprint as the menu button, so the header does not shift. */
export function HeaderMobileMenuFallback() {
  return <span aria-hidden className="inline-flex h-11 w-11 lg:hidden" />;
}

/** The ongoing appointment, on every page, for customers only. It loads its own details. */
export async function CustomerAppointment() {
  const user = await getSessionUser();
  return user?.role === "CUSTOMER" && user.customerId ? <AppointmentPopup /> : null;
}

/**
 * GA4: the tag and the consent runtime. Admins are staff — their clicks
 * around the console would only skew the numbers, so they are never tracked.
 */
export async function SiteTracking() {
  const gaId = gaMeasurementId();
  if (!gaId) return null;
  const user = await getSessionUser();
  const measurementId = user?.role === "ADMIN" ? null : gaId;
  return (
    <>
      <GoogleTag measurementId={measurementId} />
      <Analytics measurementId={measurementId} user={user ? { id: user.appUserId, role: user.role } : null} />
    </>
  );
}
