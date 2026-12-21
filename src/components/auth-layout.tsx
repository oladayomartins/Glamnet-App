import type { ReactNode } from "react";
import { LockKey, SealCheck, ShieldCheck, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { BrandImage } from "@/components/brand-image";
import { CATEGORY_IMAGE_PATHS } from "@/lib/imagekit";

/**
 * The shared auth layout: the form on the left, a brand panel on the right,
 * form only on phones.
 *
 * The panel is a mosaic of the category photography cut into the GLAMNET
 * pin — the same silhouette as the logo — on a black panel, with
 * the three promises a new user actually wants to hear before handing over
 * an email address. It is hidden below the large breakpoint rather than
 * shrunk: on a phone the form is the whole job.
 */
export function AuthLayout({
  title,
  lede,
  children,
  footer,
  reassurance,
  eyebrow,
}: {
  title: string;
  lede: string;
  children: ReactNode;
  footer: ReactNode;
  reassurance: string;
  eyebrow?: string;
}) {
  return (
    <div className="grid gap-10 py-4 lg:min-h-[calc(100dvh-9rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:items-stretch lg:gap-14">
      <div className="flex items-center">
        <div className="mx-auto w-full max-w-[26rem] py-6">
          {eyebrow ? (
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-muted">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="mt-3 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[2.75rem]">
            {title}
          </h1>
          <p className="mt-3 text-[15px] text-ink-muted">{lede}</p>

          <div className="mt-8">{children}</div>

          <p className="mt-6 flex items-start gap-3 rounded-glam-lg bg-sunken p-4 text-xs leading-relaxed text-ink-muted">
            <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
              <ShieldCheck size={16} weight="bold" />
            </span>
            <span className="self-center">{reassurance}</span>
          </p>

          <div className="mt-6 border-t border-line pt-5 text-center text-sm text-ink-muted">
            {footer}
          </div>
        </div>
      </div>

      <BrandPanel />
    </div>
  );
}

/** Pin silhouette: round on three corners, pointed on the fourth. */
const PIN = "rounded-[999px_999px_999px_18px]";
const PIN_FLIPPED = "rounded-[999px_999px_18px_999px]";

function BrandPanel() {
  const photos = [
    CATEGORY_IMAGE_PATHS["MUA Glam & Asian Bridal"],
    CATEGORY_IMAGE_PATHS["Afro & Textured"],
    CATEGORY_IMAGE_PATHS["Manicures & Pedicures"],
  ];

  return (
    <aside
      aria-hidden
      className="relative hidden overflow-hidden rounded-[28px] border border-line bg-black p-8 lg:flex lg:flex-col"
    >
      {/* A faint lift at the top-left, so the black reads as a surface
          rather than a hole in the page. */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_20%_0%,rgba(255,255,255,0.08),transparent_70%)]" />

      <div className="relative mx-auto grid w-full max-w-[22rem] flex-1 grid-cols-2 content-center gap-4">
        <Tile shape={PIN} className="translate-y-4">
          <BrandImage path={photos[0]} alt="" width={360} height={420} className="h-full w-full object-cover" />
        </Tile>
        <Tile shape={PIN_FLIPPED} className="bg-[#1c1c1c]">
          <span className="flex h-full flex-col items-center justify-center gap-2 text-center text-white">
            <SealCheck size={34} weight="fill" className="text-white" />
            <span className="px-3 font-display text-[15px] font-bold leading-tight">Real work, checked</span>
          </span>
        </Tile>
        <Tile shape={PIN_FLIPPED} className="translate-y-4 bg-[#1c1c1c]">
          <span className="flex h-full flex-col items-center justify-center gap-2 text-center text-white">
            <LockKey size={34} weight="fill" className="text-white" />
            <span className="px-3 font-display text-[15px] font-bold leading-tight">Paid by PIN, when you&rsquo;re happy</span>
          </span>
        </Tile>
        <Tile shape={PIN}>
          <BrandImage path={photos[1]} alt="" width={360} height={420} className="h-full w-full object-cover" />
        </Tile>
        <Tile shape={PIN} className="translate-y-4">
          <BrandImage path={photos[2]} alt="" width={360} height={420} className="h-full w-full object-cover" />
        </Tile>
        <Tile shape={PIN_FLIPPED} className="bg-[#1c1c1c]">
          <span className="flex h-full flex-col items-center justify-center gap-2 text-center text-white">
            <Sparkle size={34} weight="fill" className="text-white" />
            <span className="px-3 font-display text-[15px] font-bold leading-tight">Hair, glam, nails &amp; wellness</span>
          </span>
        </Tile>
      </div>

      <p className="relative mt-8 text-center font-display text-lg font-bold tracking-[-0.02em] text-white">
        The Black and Asian beauty, wellness and celebrations community, in one place.
      </p>
    </aside>
  );
}

function Tile({
  children,
  shape,
  className = "",
}: {
  children: ReactNode;
  shape: string;
  className?: string;
}) {
  return (
    <div
      className={`aspect-square overflow-hidden ring-1 ring-white/10 ${shape} ${className}`}
    >
      {children}
    </div>
  );
}
