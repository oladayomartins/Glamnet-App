import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { getSessionUser } from "@/lib/auth/session";
import { submitEnquiry } from "@/lib/server/support";
import { visitorId } from "@/lib/server/rate-limit";

/** POST /api/support — the contact form. Open to everyone, signed in or not. */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const user = await getSessionUser().catch(() => null);
    const result = await submitEnquiry(body, user?.appUserId ?? null, visitorId(request.headers));
    if (!result.ok) {
      return NextResponse.json(
        { error: { code: result.status === 429 ? "RATE_LIMITED" : "REJECTED", message: result.message } },
        {
          status: result.status,
          headers: result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : undefined,
        },
      );
    }
    return NextResponse.json({ reference: result.reference });
  } catch (error) {
    return errorResponse(error);
  }
}
