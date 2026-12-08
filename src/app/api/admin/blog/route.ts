import { adminRoute } from "@/lib/api/admin-route";
import { createBlogPost } from "@/lib/server/admin/blog";

export const POST = adminRoute(async ({ actor, body }) => ({ post: await createBlogPost(actor, body) }));
