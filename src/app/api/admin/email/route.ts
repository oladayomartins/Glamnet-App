import { adminRoute } from "@/lib/api/admin-route";
import { emailPerson } from "@/lib/server/admin/direct-email";

/** POST /api/admin/email — send a new email to a vendor, client or account holder. */
export const POST = adminRoute(async ({ actor, body }) => emailPerson(actor, body));
