import Link from "next/link";
import { ArrowRight, ChatCircleText } from "@phosphor-icons/react/dist/ssr";

/** "Still need help?" — the way from an answer to a person. */
export function ContactCta() {
  return (
    <section className="on-dark flex flex-col items-start gap-6 rounded-glam-lg bg-black p-6 ring-1 ring-line sm:flex-row sm:items-center sm:justify-between sm:p-8">
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-cta text-on-cta">
          <ChatCircleText size={22} weight="bold" aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">Still need help?</h2>
          <p className="mt-1 text-[15px] text-ink-muted">Send us a message and we&rsquo;ll reply by email, usually within one working day.</p>
        </div>
      </div>
      <Link
        href="/support/contact"
        className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-cta px-6 text-[15px] font-bold text-on-cta transition duration-[180ms] ease-glam active:scale-[0.98]"
      >
        Contact us <ArrowRight size={14} weight="bold" aria-hidden />
      </Link>
    </section>
  );
}
