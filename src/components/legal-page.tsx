import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "@/lib/legal";

export interface LegalSection {
  heading: string;
  body: ReactNode;
}

const PAGES = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/cookies", label: "Cookies" },
  { href: "/cancellations", label: "Cancellations & refunds" },
];

/** The shared frame for the legal pages: plain, readable, numbered. */
export function LegalPage({
  title,
  intro,
  sections,
  current,
}: {
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
  current: string;
}) {
  return (
    <article className="mx-auto max-w-5xl pb-10">
      <nav
        aria-label="Legal"
        className="mb-8 inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-sunken p-1 [scrollbar-width:none]"
      >
        {PAGES.map((page) => (
          <Link
            key={page.href}
            href={page.href}
            aria-current={page.href === current ? "page" : undefined}
            className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-xs font-bold transition ease-glam ${
              page.href === current ? "bg-cta text-on-cta" : "text-ink-muted hover:text-ink"
            }`}
          >
            {page.label}
          </Link>
        ))}
      </nav>
      <header className="max-w-3xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-muted">Last updated {LEGAL.lastUpdated}</p>
        <h1 className="mt-3 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          {title}
        </h1>
        <div className="mt-4 space-y-3 text-[15px] leading-relaxed text-ink-muted">{intro}</div>
      </header>
      <div className="mt-10 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
        <nav aria-label={title} className="hidden lg:block">
          <ol className="sticky top-24 space-y-0.5 border-l-2 border-line">
            {sections.map((section, index) => (
              <li key={section.heading}>
                <a
                  href={`#s${index + 1}`}
                  className="-ml-0.5 flex gap-2 border-l-2 border-transparent py-1.5 pl-4 text-[13px] leading-snug text-ink-muted transition ease-glam hover:border-ink hover:text-ink"
                >
                  <span className="font-mono text-[11px] leading-5 text-ink-muted">{index + 1}</span>
                  <span>{section.heading}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <ol className="max-w-3xl divide-y divide-line border-y border-line">
          {sections.map((section, index) => (
            <li key={section.heading} id={`s${index + 1}`} className="scroll-mt-24 py-7 sm:grid sm:grid-cols-[3rem_minmax(0,1fr)]">
              <span
                aria-hidden
                className="mb-3 flex size-8 items-center justify-center rounded-full bg-sunken font-mono text-xs font-semibold text-ink-muted sm:mb-0 sm:mt-0.5"
              >
                {index + 1}
              </span>
              <div>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-2xl">
                  <span className="sr-only">{index + 1}. </span>
                  {section.heading}
                </h2>
                <div className="legal-prose mt-3 space-y-2.5 text-[15px] leading-relaxed text-ink">{section.body}</div>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-10 rounded-glam-lg bg-sunken p-5 text-sm text-ink-muted sm:p-6 lg:ml-[calc(13rem+3rem)] lg:max-w-3xl">
        Questions? Email{" "}
        <a href={`mailto:${LEGAL.contactEmail}`} className="font-bold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
          {LEGAL.contactEmail}
        </a>
        .
      </p>
    </article>
  );
}

/** A tidy bulleted list for the legal pages. */
export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-ink">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}
