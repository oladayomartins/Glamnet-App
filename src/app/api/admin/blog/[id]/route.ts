import { adminRoute } from "@/lib/api/admin-route";
import { deleteBlogPost, updateBlogPost } from "@/lib/server/admin/blog";

export const PATCH = adminRoute<{ id: string }>(async ({ actor, params, body }) => ({
  post: await updateBlogPost(actor, params.id, body),
}));

export const DELETE = adminRoute<{ id: string }>(async ({ actor, params }) => {
  await deleteBlogPost(actor, params.id);
});
