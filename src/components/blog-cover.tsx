import Image from "next/image";
import { GlamImage } from "@/components/glam-image";
import { isBundledCover } from "@/lib/domain/blog";

/**
 * A blog post's cover: a media-library upload through ImageKit, or one of the
 * covers shipped with the app under public/images/blog, through next/image.
 */
export function BlogCover(props: {
  src: string;
  alt: string;
  width: number;
  height: number;
  sizes: string;
  className: string;
  priority?: boolean;
}) {
  if (isBundledCover(props.src)) {
    return (
      <Image
        src={props.src}
        alt={props.alt}
        width={props.width}
        height={props.height}
        sizes={props.sizes}
        className={props.className}
        priority={props.priority}
      />
    );
  }
  return <GlamImage {...props} />;
}
