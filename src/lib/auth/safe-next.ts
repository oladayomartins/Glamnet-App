/**
 * Where to send someone after they sign in.
 *
 * `next` arrives in the query string, so anyone can write it. Only same-site
 * paths are honoured: "//evil.example" and "/\\evil.example" are
 * protocol-relative URLs that a browser treats as another host, and would
 * turn the sign-in page into a trusted-looking redirect to a phishing site.
 *
 * Prefix checks alone are not enough: the URL parser strips tabs and
 * newlines, so "/\t/evil.example" passes a startsWith test and still resolves
 * to another host. The path is therefore resolved the way a browser would and
 * kept only if it stays on the same origin.
 */
const SENTINEL = "http://glamnet.invalid";

export function safeNext(next: string | null | undefined, fallback = "/account"): string {
  if (!next || !next.startsWith("/") || /[\x00-\x1f\x7f\\]/.test(next)) return fallback;
  let resolved: URL;
  try {
    resolved = new URL(next, SENTINEL);
  } catch {
    return fallback;
  }
  if (resolved.origin !== SENTINEL || next.startsWith("//")) return fallback;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}
