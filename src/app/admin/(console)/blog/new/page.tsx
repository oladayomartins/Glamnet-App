import { requireRole } from "@/lib/auth/session";
import { siteUrl } from "@/lib/site";
import { BlogEditor } from "../blog-editor";

export const dynamic = "force-dynamic";

export const metadata = { title: "New post" };

export default async function NewBlogPostPage() {
  await requireRole("ADMIN", "/admin/blog/new");
  return <BlogEditor initial={null} siteOrigin={siteUrl()} />;
}
