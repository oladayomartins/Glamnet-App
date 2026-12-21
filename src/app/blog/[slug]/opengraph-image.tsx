import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { absoluteUrl } from "@/components/json-ld";
import { isBundledCover } from "@/lib/domain/blog";
import { isTrustedImageUrl } from "@/lib/imagekit";
import { getPublishedPost } from "@/lib/server/blog";

/**
 * A guide's link preview: its cover photo (when it has one) under the title,
 * with the GLAMNET lockup. Shared to WhatsApp, X, LinkedIn and iMessage, and
 * used as the article image in structured data when there is no cover.
 */
export const alt = "A GLAMNET beauty guide";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const [display, body, logo] = await Promise.all([
  readFile(join(process.cwd(), "assets/fonts/InterTight-ExtraBold.woff")),
  readFile(join(process.cwd(), "assets/fonts/Inter-Medium.woff")),
  readFile(join(process.cwd(), "public/brand/glamnet-logo.png"), "base64"),
]);
const logoSrc = `data:image/png;base64,${logo}`;

// The site's dark palette: black canvas, white type, grey labels.
const BLACK = "#000000";
const SURFACE = "#141414";
const LINE = "#2B2B2B";
const INK = "#FFFFFF";
const INK_MUTED = "#A8A8A8";

async function photoDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  let sized: URL;
  if (isBundledCover(url)) {
    // Shipped with the app: already a web-sized JPEG.
    sized = new URL(absoluteUrl(url));
  } else if (isTrustedImageUrl(url)) {
    sized = new URL(url);
    sized.searchParams.set("tr", `w-${size.width},h-${size.height},fo-auto,f-jpg`);
  } else {
    return null;
  }
  try {
    const response = await fetch(sized, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    return `data:image/jpeg;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPublishedPost(slug).catch(() => null);
  const photo = await photoDataUri(post?.coverImageUrl ?? null);
  const title = post?.title ?? "Beauty guides from GLAMNET";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: BLACK, fontFamily: "Inter" }}>
        {photo ? (
          <img src={photo} alt="" width={size.width} height={size.height} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }} />
        ) : (
          <div
            style={{
              position: "absolute",
              top: 24,
              left: 24,
              width: size.width - 48,
              height: size.height - 48,
              display: "flex",
              background: SURFACE,
              border: `1px solid ${LINE}`,
              borderRadius: 28,
            }}
          />
        )}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 420,
            display: "flex",
            backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.92) 45%)",
          }}
        />
        <div style={{ position: "absolute", left: 64, right: 64, bottom: 56, display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 22, color: INK_MUTED, letterSpacing: 3, textTransform: "uppercase" }}>{post?.category ?? "Guides"}</div>
          <div
            style={{
              marginTop: 14,
              fontFamily: "Inter Tight",
              fontSize: title.length > 70 ? 50 : title.length > 45 ? 58 : 68,
              lineHeight: 1.04,
              letterSpacing: -2,
              color: INK,
            }}
          >
            {title}
          </div>
          <div style={{ marginTop: 28, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <img src={logoSrc} alt="" width={220} height={39} />
            <div style={{ fontSize: 22, color: INK_MUTED }}>glamnet guides</div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Inter Tight", data: display, weight: 800, style: "normal" },
        { name: "Inter", data: body, weight: 500, style: "normal" },
      ],
    },
  );
}
