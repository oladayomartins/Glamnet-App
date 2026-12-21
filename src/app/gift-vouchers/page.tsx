import type { Metadata } from "next";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { VOUCHER_VALID_MONTHS } from "@/lib/domain/gift-voucher";
import { BuyVoucherForm } from "./buy-form";

export const metadata: Metadata = {
  title: "Gift vouchers",
  description:
    "Send a GLAMNET gift voucher for braids, locs, barbering, bridal makeup, nails, lashes, facials, massage or mehndi. Emailed straight away, valid for two years.",
  alternates: { canonical: "/gift-vouchers" },
};

export default function GiftVouchersPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 py-8">
      <JsonLd
        data={breadcrumbLd([
          { name: "GLAMNET", path: "/" },
          { name: "Gift vouchers", path: "/gift-vouchers" },
        ])}
      />

      <header className="space-y-4">
        <h1 className="max-w-3xl font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          Give them the appointment, not the guesswork
        </h1>
        <p className="max-w-xl text-base text-ink-muted sm:text-[17px]">
          A GLAMNET voucher spends with any vendor on the marketplace — braids, locs, fades, bridal
          makeup, gele, nails, lashes, waxing, facials, massage or mehndi. They choose who, when and
          where, including at their own door.
        </p>
      </header>

      {/* Side by side from lg: the page is short, and left in one column the
          details card trailed off into a gap above the footer. Beside the
          form the reassurance is also where it is needed — next to the
          amount someone is about to pay. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <BuyVoucherForm />

        <section className="space-y-4 rounded-glam-lg bg-sunken p-5 sm:p-6">
        <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">The details</h2>
        <ul className="space-y-4 text-sm text-ink-muted">
          <li>
            <strong className="text-ink">Emailed straight away.</strong> The voucher goes to them as
            soon as the payment clears, with your message on it. You get a copy with the code, so you
            can hand it over yourself if you would rather.
          </li>
          <li>
            <strong className="text-ink">Valid for {VOUCHER_VALID_MONTHS} months.</strong> Twice the
            twelve months most vouchers give you. An expiry date is money taken for nothing, so we
            are not in a hurry to take yours.
          </li>
          <li>
            <strong className="text-ink">Spendable in parts.</strong> A £100 voucher against a £60
            appointment leaves £40 on it for next time.
          </li>
          <li>
            <strong className="text-ink">Redeemable from January.</strong> Vouchers can be bought and
            sent now; spending one against a booking opens in the new year, well inside the two
            years every voucher has.
          </li>
        </ul>
        </section>
      </div>
    </div>
  );
}
