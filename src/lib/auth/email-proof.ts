/**
 * Has this person shown they control their email address?
 *
 * Supabase's `email_confirmed_at` can't answer that on its own: with "Confirm
 * email" switched off, Supabase marks every signup confirmed the moment it is
 * made, so anyone could type someone else's address and be "confirmed". These
 * checks look at how the person actually signed in instead.
 */

/**
 * Sign-in methods (the session's `amr` claim) that only work for someone who
 * received an email at the address: a magic link or code, the signup
 * confirmation link, an email-change link, a password-reset link, or an
 * invitation. "password" proves nothing about the address, nor does
 * "anonymous"; "oauth" is judged by the provider's own say-so below.
 */
const EMAIL_PROOF_METHODS = new Set(["otp", "magiclink", "email/signup", "email_change", "recovery", "invite"]);

/** Whether a session's `amr` claim includes a method that went through the inbox. */
export function amrProvesEmail(amr: unknown): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    const method = typeof entry === "string" ? entry : (entry as { method?: unknown } | null)?.method;
    return typeof method === "string" && EMAIL_PROOF_METHODS.has(method);
  });
}

interface IdentityLike {
  provider?: string;
  identity_data?: Record<string, unknown>;
}

/**
 * Whether a linked Google identity vouches for this exact address. Google
 * only reports `email_verified` for an address it has checked, and Supabase
 * records what Google said when the identity was linked.
 */
export function googleVouchesFor(identities: IdentityLike[] | undefined, email: string): boolean {
  const wanted = email.trim().toLowerCase();
  return (identities ?? []).some(
    (identity) =>
      identity.provider === "google" &&
      identity.identity_data?.email_verified === true &&
      String(identity.identity_data?.email ?? "").trim().toLowerCase() === wanted,
  );
}
