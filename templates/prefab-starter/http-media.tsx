import Lightbox from "yet-another-react-lightbox";
import Inline from "yet-another-react-lightbox/plugins/inline";
import Video from "yet-another-react-lightbox/plugins/video";
import "yet-another-react-lightbox/styles.css";
import { isHttpUrl } from "./media-url";
import type { z } from "zod/v4";
import type { mediaType } from "./RemoteMedia.props";

interface HttpMediaProps {
    src: string;
    type?: z.infer<typeof mediaType>;
    title?: string;
}

export function mediaKind(path: string) {
    if (/\.(mp4|webm|mov|m4v|ogv|mkv|avi|mpe?g)$/i.test(path)) return "video";
    if (/\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|aiff?)$/i.test(path)) return "audio";
    if (/\.(jpe?g|png|apng|gif|webp|svg|avif|bmp|ico|tiff?|heic|heif)$/i.test(path)) return "image";
}

export function HttpMedia({ src, type, title }: HttpMediaProps) {
    if (!isHttpUrl(src)) return <span role="alert">Expected an HTTP(S) media URL.</span>;
    const kind = type ?? mediaKind(new URL(src).pathname) ?? "image";
    if (kind === "audio") return <audio controls preload="metadata" aria-label={title} src={src} />;
    return <Lightbox plugins={[Inline, Video]} inline={{ style: { width: "100%", height: "min(50vh, 420px)" } }}
        carousel={{ finite: true }} render={{ buttonPrev: () => null, buttonNext: () => null }}
        slides={[kind === "video"
            ? { type: "video", sources: [{ src, type: "" }], preload: "metadata" }
            : { src, alt: title ?? "Remote image" }]} />;
}
