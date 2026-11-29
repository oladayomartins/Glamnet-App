import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { requireApiVendor } from "@/lib/auth/api-guard";
import { acceptDeclaration } from "@/lib/server/provider-portal";

/**
 * POST /api/provider/declaration — the signed-in vendor accepts the current
 * vendor declaration (GLAMNET policy §2). Stored with its version and time.
 */
export async function POST() {
  try {
    const auth = await requireApiVendor();
    if ("response" in auth) return auth.response;
    await acceptDeclaration(auth.providerId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
