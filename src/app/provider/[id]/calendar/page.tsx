import Link from "next/link";
import { Clock } from "@phosphor-icons/react/dist/ssr";
import { CalendarPanel } from "../calendar-panel";
import { requireVendorPage } from "../access";
import { CalendarSync } from "../calendar-sync";
import { calendarTokenFor, feedUrls } from "@/lib/server/calendar-feed";

export const dynamic = "force-dynamic";

/** The Calendar tab: the diary on its own, with a way to the working hours. */
export default async function VendorCalendarPage({ params }: PageProps<"/provider/[id]/calendar">) {
  const { id } = await params;
  const viewer = await requireVendorPage(id, `/provider/${id}/calendar`);
  // Only the vendor sees their own feed link; it is a key to their diary.
  const token = viewer.providerId === id ? await calendarTokenFor(id) : null;

  return (
    <div className="space-y-4">
      <CalendarPanel providerId={id} heading="Calendar" asPage />
      <Link
        href={`/provider/${id}/availability`}
        className="flex min-h-16 items-center gap-4 rounded-glam-lg bg-sunken px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line"
      >
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink"
        >
          <Clock size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">Working hours and time off</span>
          <span className="block text-sm text-ink-muted">
            Requests are only sent for times inside your hours
          </span>
        </span>
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink"
        >
          →
        </span>
      </Link>
      {viewer.providerId === id ? <CalendarSync initialUrls={token ? feedUrls(token) : null} /> : null}
    </div>
  );
}
