import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireRole } from "@/lib/auth/session";
import { prisma } from "@/lib/server/prisma";
import { signedFileUrl } from "@/lib/server/private-files";
import { AdminHeader } from "../_components/bits";
import { ApprovalQueue, type QueueProvider } from "./approval-queue";
import { setupProgress } from "@/lib/domain/vendor-setup";
import { PAGE_SIZE, Pager, listHref, pageFrom } from "../_components/pager";
import { hasCurrentDeclaration } from "@/lib/legal";

export const dynamic = "force-dynamic";

export const metadata = { title: "Vendors" };

const TABS = [
  { key: "PENDING", label: "Live (no badge)" },
  { key: "APPROVED", label: "Verified" },
  { key: "SUSPENDED", label: "Suspended" },
  { key: "REJECTED", label: "Rejected" },
  { key: "ALL", label: "All" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/** Vendor management: vet applications, suspend, reinstate and feature. */
export default async function AdminProvidersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  await requireRole("ADMIN", "/admin/providers");
  const params = await searchParams;
  const tab: Tab = TABS.some((entry) => entry.key === params.status) ? (params.status as Tab) : "PENDING";
  const q = params.q?.trim() ?? "";
  const page = pageFrom(params.page);

  const where: Prisma.ProviderWhereInput = {
    ...(tab === "ALL" ? {} : { approvalStatus: tab }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [providers, counts, unfinished, total] = await Promise.all([
    prisma.provider.findMany({
      where,
      // Finished applications first: an unfinished wizard is not yet asking
      // for a decision.
      orderBy: [{ onboardedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        hub: { select: { name: true, sector: true, city: true } },
        _count: {
          select: {
            services: true,
            bookings: true,
            availability: true,
            lookbook: true,
            documents: { where: { status: { not: "REJECTED" } } },
          },
        },
        documents: { orderBy: { uploadedAt: "desc" } },
      },
    }),
    prisma.provider.groupBy({ by: ["approvalStatus"], _count: true }),
    prisma.provider.count({ where: { approvalStatus: "PENDING", onboardedAt: null } }),
    prisma.provider.count({ where }),
  ]);
  const countFor = (key: Tab) =>
    key === "ALL"
      ? counts.reduce((sum, row) => sum + row._count, 0)
      : (counts.find((row) => row.approvalStatus === key)?._count ?? 0);

  // Compliance documents are private files; each link is signed for ten
  // minutes, enough to review, useless if it leaks.
  const queue: QueueProvider[] = providers.map((p) => {
    const setup = setupProgress({
      name: p.name,
      avatarUrl: p.avatarUrl,
      slug: p.slug,
      bio: p.bio,
      workspaceType: p.workspaceType,
      workspaceSector: p.workspaceSector,
      workspaceAddress: p.workspaceAddress,
      serviceCount: p._count.services,
      availabilityCount: p._count.availability,
      lookbookCount: p._count.lookbook,
      documentCount: p._count.documents,
      payoutsEnabled: p.payoutsEnabled,
      instagramHandle: p.instagramHandle,
      tiktokHandle: p.tiktokHandle,
      declarationAccepted: hasCurrentDeclaration(p),
      approvalStatus: p.approvalStatus,
    });
    return {
    id: p.id,
    name: p.name,
    email: p.email,
    bio: p.bio,
    avatarUrl: p.avatarUrl,
    hub: `${p.hub.name} (${p.hub.sector}) · ${p.hub.city}`,
    status: p.approvalStatus,
    note: p.approvalNote,
    serviceCount: p._count.services,
    bookingCount: p._count.bookings,
    createdAt: p.createdAt.toISOString(),
    slug: p.slug ?? "",
    submitted: p.onboardedAt !== null,
    payoutsEnabled: p.payoutsEnabled,
    isFeatured: p.isFeatured,
    setupPercent: setup.percent,
    readyForApproval: setup.readyForApproval,
    portfolioChecked: setup.portfolioChecked,
    missing: setup.items.filter((item) => !item.done && !item.optional).map((item) => item.label),
    documents: p.documents.map((document) => ({
      id: document.id,
      kind: document.kind,
      fileName: document.fileName,
      status: document.status,
      url: signedFileUrl(document.url),
      reviewNote: document.reviewNote,
      uploadedAt: document.uploadedAt.toISOString(),
      reviewedAt: document.reviewedAt?.toISOString() ?? null,
      expiresAt: document.expiresAt?.toISOString() ?? null,
    })),
    };
  })
    // Ready to verify first: that's the decision waiting on an admin.
    .sort((a, b) => Number(b.readyForApproval && b.status === "PENDING") - Number(a.readyForApproval && a.status === "PENDING"));

  const href = (status: Tab) => `/admin/providers?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div>
      <AdminHeader
        title="Vendors"
        lede="Vendors go live with the basics — no certificates needed — and become “Portfolio checked” automatically with 4+ photos of their own work, a linked Instagram or TikTok and a Stripe-verified bank — from then on they get urgent requests and appear in the main search results. The Verified badge is optional: award it once their insurance, licence or certificate checks out. Vendors offering licensed treatments (massage, chemical relaxers and bleaching, lash extensions and cluster lashes, acrylic and BIAB nails) are nudged to upload insurance, but it never blocks them. Suspend a vendor who breaks the rules, and feature the best."
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Vendor status" className="flex flex-wrap gap-1.5">
          {TABS.map(({ key, label }) => (
            <Link
              key={key}
              href={href(key)}
              aria-current={tab === key ? "page" : undefined}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition duration-[180ms] ease-glam ${
                tab === key ? "bg-cta text-on-cta" : "bg-sunken text-ink-muted hover:bg-line hover:text-ink"
              }`}
            >
              {label}
              {/* Pending counts finished applications, as the Overview does;
                  wizards still in progress are listed but not waiting on you. */}
              <span
                className="font-mono text-[11px] opacity-70"
                title={key === "PENDING" && unfinished > 0 ? `${unfinished} more still setting up` : undefined}
              >
                {key === "PENDING" ? countFor(key) - unfinished : countFor(key)}
                {key === "PENDING" && unfinished > 0 ? ` +${unfinished} setting up` : ""}
              </span>
            </Link>
          ))}
        </nav>
        <a
          href={`/api/admin/exports/vendors?${new URLSearchParams({ status: tab === "ALL" ? "" : tab, q }).toString()}`}
          download
          className="inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold text-ink bg-sunken transition ease-glam hover:bg-line [.bg-sunken_&]:bg-surface [.bg-sunken_&]:hover:bg-line"
        >
          Download CSV
        </a>
        <form className="w-full sm:w-64">
          <input type="hidden" name="status" value={tab} />
          <input name="q" defaultValue={q} placeholder="Search name, email or link" className="min-h-11 w-full rounded-full border border-transparent bg-sunken px-4 text-sm text-ink outline-none transition ease-glam hover:border-line focus:border-ink focus:bg-surface" />
        </form>
      </div>

      <ApprovalQueue
        providers={queue}
        emptyMessage={q ? `No vendors match “${q}”.` : tab === "PENDING" ? "No applications waiting. New sign-ups appear here." : "Nobody here yet."}
      />
      <Pager
        page={page}
        total={total}
        label="Vendor pages"
        hrefFor={(next) => listHref("/admin/providers", { status: tab, q, page: next })}
      />
    </div>
  );
}
