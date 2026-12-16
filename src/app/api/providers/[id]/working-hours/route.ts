import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/server/prisma";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { requireOwnProvider } from "@/lib/auth/provider-guard";
import { autoListIfReady } from "@/lib/server/provider-portal";
import { windowsProblem } from "@/lib/domain/working-week";

const windowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1_440),
    endMinute: z.number().int().min(0).max(1_440),
  })
  .refine((window) => window.startMinute < window.endMinute, {
    message: "A shift must end after it starts.",
  });

const schema = z.object({ windows: z.array(windowSchema).max(21) });

/**
 * PUT /api/providers/:id/working-hours — replace the weekly pattern.
 *
 * Replace rather than patch: the editor sends the whole week, so there is one
 * obvious meaning for the result and no way for a half-applied update to leave
 * a vendor bookable at a time they removed.
 *
 * The week must keep at least one shift, with no overlaps within a day
 * (windowsProblem). Shrinking it is allowed even when a booking already sits
 * outside the new hours. Working hours decide which slots are *offered*; a commitment
 * already accepted is held by its own reservation and is not up for
 * renegotiation by an edit here.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireApiRole(["PROVIDER", "ADMIN"]);
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const denied = requireOwnProvider(auth.user, id);
    if (denied) return denied;

    const { windows } = schema.parse(await request.json());
    // The same rules the editors check, so nothing else can save an empty
    // week or overlapping shifts.
    const problem = windowsProblem(windows);
    if (problem) {
      return NextResponse.json({ error: { code: "INVALID_HOURS", message: problem } }, { status: 422 });
    }

    await prisma.$transaction([
      prisma.providerAvailability.deleteMany({ where: { providerId: id } }),
      prisma.providerAvailability.createMany({
        data: windows.map((window) => ({ ...window, providerId: id })),
      }),
    ]);

    // Hours are often the last basic a new vendor fills in.
    await autoListIfReady(id);

    const saved = await prisma.providerAvailability.findMany({
      where: { providerId: id },
      orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
    });

    return NextResponse.json({ windows: saved });
  } catch (error) {
    return errorResponse(error);
  }
}
