import Link from "next/link";
import { notFound } from "next/navigation";
import { MagnifyingGlass, NotePencil, UsersThree } from "@phosphor-icons/react/dist/ssr";
import { prisma } from "@/lib/server/prisma";
import { listClients } from "@/lib/server/clients";
import { EmptyState } from "@/components/ui";
import { formatDay, formatDayTime, formatMoney } from "@/lib/format";
import { requireVendorPage } from "../access";

export const dynamic = "force-dynamic";

/**
 * The vendor's clients: everyone they have had a booking with, coming-up
 * first, with their private note on each. Names only — the client's contact
 * details stay with GLAMNET.
 */
export default async function VendorClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const [{ id }, { q = "" }] = await Promise.all([params, searchParams]);
  await requireVendorPage(id, `/provider/${id}/clients`);
  const provider = await prisma.provider.findUnique({ where: { id }, select: { id: true } });
  if (!provider) notFound();

  const query = q.slice(0, 80);
  const clients = await listClients(id, query);
  const repeat = clients.filter((client) => client.visits > 1).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">Clients</h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          Everyone you&rsquo;ve had a booking with, and your private notes on them.
          {clients.length > 0 && !query
            ? ` ${clients.length} ${clients.length === 1 ? "client" : "clients"}${repeat > 0 ? ` · ${repeat} came back` : ""}.`
            : ""}
        </p>
      </div>

      <form role="search" className="focus-shell flex min-h-14 items-center gap-3 rounded-full bg-sunken px-5">
        <MagnifyingGlass size={20} weight="bold" className="text-ink" aria-hidden />
        <label htmlFor="client-search" className="sr-only">
          Search clients by name
        </label>
        <input
          id="client-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by name"
          className="min-h-12 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-muted"
        />
      </form>

      {clients.length === 0 ? (
        <EmptyState icon={<UsersThree size={24} weight="light" />}>
          {query
            ? `No clients called “${query}”.`
            : "No clients yet. Everyone who books you will appear here, with space for your own notes."}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {clients.map((client) => (
            <li key={client.customerId}>
              <Link href={`/provider/${id}/clients/${client.customerId}`} className="block">
                <div className="flex items-center gap-4 rounded-glam-lg bg-sunken p-4 transition duration-[180ms] ease-glam hover:bg-line sm:px-5 sm:py-5">
                  <span aria-hidden className="flex size-12 shrink-0 items-center justify-center self-start rounded-full bg-cta font-display text-base font-extrabold text-on-cta sm:size-14 sm:text-lg">
                    {initials(client.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="font-display text-lg font-extrabold tracking-[-0.02em] text-ink">{client.name}</span>
                    <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink-muted" data-numeric>
                      {client.visits === 0 ? "New client" : `${client.visits} ${client.visits === 1 ? "visit" : "visits"}`}
                      {client.earnedMinor > 0 ? ` · ${formatMoney(client.earnedMinor)}` : ""}
                      {client.averageRating !== null ? ` · gave ${client.averageRating.toFixed(1)}★` : ""}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    {client.nextBookingAt ? (
                      <span className="font-semibold text-ink">Next: {formatDayTime(client.nextBookingAt)}</span>
                    ) : client.lastVisitAt ? (
                      `Last visit ${formatDay(client.lastVisitAt)}`
                    ) : (
                      "No visits yet"
                    )}
                    {client.noShows > 0 ? ` · ${client.noShows} no-show${client.noShows === 1 ? "" : "s"}` : ""}
                    {client.cancellations > 0
                      ? ` · ${client.cancellations} cancelled`
                      : ""}
                  </p>
                  {client.note ? (
                    <p className="mt-2 flex items-start gap-1.5 text-sm text-ink">
                      <NotePencil size={15} className="mt-0.5 shrink-0 text-ink" aria-hidden />
                      <span className="line-clamp-2">{client.note}</span>
                    </p>
                  ) : null}
                  </div>
                  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Up to two initials for the client's avatar circle. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
