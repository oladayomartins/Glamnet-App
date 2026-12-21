import Link from "next/link";
import { EnvelopeSimple } from "@phosphor-icons/react/dist/ssr";
import { subscriptionForToken } from "@/lib/server/unsubscribe";
import { UnsubscribeButton } from "./unsubscribe-button";

export const metadata = { title: "Unsubscribe", robots: { index: false } };

/**
 * Where a campaign email's "Unsubscribe" link lands. One tap to confirm, no
 * sign-in. The page itself changes nothing: email scanners open links, and a
 * scanner mustn't unsubscribe anyone.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t = "" } = await searchParams;
  const subscription = await subscriptionForToken(t);

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="rounded-glam-lg bg-sunken p-6 sm:p-8">
        <span aria-hidden className="mb-6 flex size-14 items-center justify-center rounded-full bg-surface text-ink">
          <EnvelopeSimple size={26} />
        </span>
        {subscription ? (
          <UnsubscribeButton token={t} email={subscription.email} initiallyOptedOut={subscription.optedOut} />
        ) : (
          <>
            <h1 className="font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[2.75rem]">This link doesn&rsquo;t work</h1>
            <p className="mt-3 text-[15px] text-ink-muted">
              It may have been copied incompletely. You can turn news and offers off from your{" "}
              <Link href="/account" className="font-semibold text-ink underline underline-offset-4">
                account page
              </Link>{" "}
              instead.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
