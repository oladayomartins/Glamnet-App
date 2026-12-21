import Link from "next/link";
import { currentFeeRates } from "@/lib/server/fee-config";
import { percent } from "@/lib/domain/fee-rates";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { safeNext } from "@/lib/auth/safe-next";
import { AuthLayout } from "@/components/auth-layout";
import { SignUpForm } from "./sign-up-form";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Create your account",
  description: "Sign up to book verified Black and Asian beauty vendors across the UK, or to list your own beauty business on GLAMNET.",
  alternates: { canonical: "/sign-up" },
};

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; next?: string }>;
}) {
  const [{ role, next: rawNext }] = await Promise.all([searchParams]);
  // Where a customer was headed when they were asked to sign in — usually a
  // booking they had already chosen. Same-site paths only.
  const next = rawNext ? safeNext(rawNext) : null;
  if (await getSessionUser()) redirect(next ?? "/account");

  // Arriving from the vendor landing page preselects that side of the form,
  // so the choice is not made twice. It is only a default: the account's real
  // role still comes from what is submitted and is verified server-side.
  const vendorFirst = role === "vendor";
  const ownLinkCommission = percent((await currentFeeRates()).repeatCommissionBps);

  return (
    <AuthLayout
      eyebrow={vendorFirst ? "For vendors" : "Join GLAMNET"}
      title={vendorFirst ? "Claim your free storefront" : "Create your account"}
      lede={
        vendorFirst
          ? `Your own booking page, your prices, and ${ownLinkCommission} commission on clients from your link.`
          : "Book verified Black and Asian beauty vendors across the UK — at their studio or at your door."
      }
      reassurance="Portfolio checked vendors show their real work and have had their ID checked; Verified vendors have also had their insurance or certificates checked."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href={`${vendorFirst ? "/sign-in/vendor" : "/sign-in"}${next ? `?next=${encodeURIComponent(next)}` : ""}`}
            className="font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
            Sign in
          </Link>
        </>
      }
    >
      <SignUpForm
        initialIntent={vendorFirst ? "PROVIDER" : "CUSTOMER"}
        next={next}
      />
    </AuthLayout>
  );
}
