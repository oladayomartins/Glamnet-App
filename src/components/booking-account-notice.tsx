/**
 * Shown where a booking would be confirmed, to someone signed in with an
 * account that can't book: a vendor or the team. Bookings are placed against
 * a client account, so the Confirm button used to sit disabled with no
 * reason given, and "Sign in to book" sent them to a sign-in page that
 * bounced straight back because they were already signed in.
 *
 * Signing out returns them to sign-in with the page they were on as the next
 * stop, so a client account picks the booking up where it was left.
 */
export function BookingAccountNotice({ role, returnTo }: { role: string; returnTo: string }) {
  const who = role === "PROVIDER" ? "your vendor account" : role === "ADMIN" ? "a team account" : "an account that can't book";
  return (
    <div role="note" className="space-y-3 rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
      <p>
        You&rsquo;re signed in with {who}. Bookings are made from a client account, so sign in as a client to book
        this.
      </p>
      <form action="/auth/sign-out" method="post">
        <input type="hidden" name="next" value={`/sign-in?next=${encodeURIComponent(returnTo)}`} />
        <button
          type="submit"
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-metal px-5 text-sm font-bold text-metal-ink"
        >
          Sign out and sign in as a client
        </button>
      </form>
    </div>
  );
}
