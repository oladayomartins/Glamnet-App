import Link from "next/link";
import { notFound } from "next/navigation";
import { Star } from "@phosphor-icons/react/dist/ssr";
import { BookingError } from "@/lib/server/booking-service";
import { getClient } from "@/lib/server/clients";
import { LifecycleChip, SectionTitle } from "@/components/ui";
import { ClientNoteEditor } from "@/components/client-note-editor";
import { formatDay, formatDayTime, formatMoney } from "@/lib/format";
import { requireVendorPage } from "../../access";

export const dynamic = "force-dynamic";

/** One client: the vendor's private note, and every booking between them. */
export default async function VendorClientPage({
  params,
}: {
  params: Promise<{ id: string; customerId: string }>;
}) {
  const { id, customerId } = await params;
  const viewer = await requireVendorPage(id, `/provider/${id}/clients/${customerId}`);
  const client = await getClient(id, customerId).catch((error) => {
    if (error instanceof BookingError && error.status === 404) return null;
    throw error;
  });
  if (!client) notFound();
  const { summary } = client;
  const isOwner = viewer.providerId === id;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/provider/${id}/clients`} className="inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink">
          ← Clients
        </Link>
        <h1 className="mt-1 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">{summary.name}</h1>
        <p className="mt-3 text-[15px] text-ink-muted" data-numeric>
          {summary.visits === 0 ? "New client" : `${summary.visits} ${summary.visits === 1 ? "visit" : "visits"}`}
          {summary.earnedMinor > 0 ? ` · ${formatMoney(summary.earnedMinor)} earned` : ""}
          {summary.lastVisitAt ? ` · last seen ${formatDay(summary.lastVisitAt)}` : ""}
          {summary.noShows > 0 ? ` · ${summary.noShows} no-show${summary.noShows === 1 ? "" : "s"}` : ""}
        </p>
      </div>

      {summary.nextBookingAt && summary.nextBookingId ? (
        <Link href={`/bookings/${summary.nextBookingId}`} className="block">
          <div className="on-dark rounded-glam-lg bg-black p-5 ring-1 ring-line transition duration-[180ms] ease-glam active:scale-[0.99] sm:p-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">Next booking</p>
            <p className="mt-2 font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">{formatDayTime(summary.nextBookingAt)} →</p>
          </div>
        </Link>
      ) : null}

      <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
        <SectionTitle>Your notes</SectionTitle>
        {isOwner ? (
          <ClientNoteEditor customerId={customerId} clientName={summary.name} initialNote={client.note} />
        ) : (
          <p className="whitespace-pre-line text-[15px] text-ink">{client.note || "No notes."}</p>
        )}
      </div>

      <section>
        <SectionTitle hint={`${client.bookings.length} in total`}>History</SectionTitle>
        <ul className="space-y-2">
          {client.bookings.map((booking) => (
            <li key={booking.id}>
              <Link href={`/bookings/${booking.id}`} className="block">
                <div className="rounded-glam-lg bg-sunken p-4 transition duration-[180ms] ease-glam hover:bg-line sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[15px] font-semibold text-ink">{formatDayTime(booking.at)}</span>
                    <LifecycleChip status={booking.status} size="sm" />
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    {booking.services.join(" + ")}
                    {booking.atWorkspace ? " · at your workspace" : " · at their address"}
                    {booking.payoutMinor > 0 && ["COMPLETED", "REVIEWED", "PAYMENT_RELEASED"].includes(booking.status)
                      ? ` · ${formatMoney(booking.payoutMinor)}`
                      : ""}
                  </p>
                  {booking.rating !== null ? (
                    <p className="mt-2 flex items-start gap-1.5 text-sm text-ink">
                      <Star size={14} weight="fill" className="mt-0.5 shrink-0 text-accent-500" aria-hidden />
                      <span>
                        {booking.rating}/5{booking.reviewNote ? ` — “${booking.reviewNote}”` : ""}
                      </span>
                    </p>
                  ) : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
