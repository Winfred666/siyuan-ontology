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

export function HttpMedia({ src, type, title }: HttpMediaProps) {
    if (!isHttpUrl(src)) return <span role="alert">Expected an HTTP(S) media URL.</span>;
    const path = new URL(src).pathname;
    const kind = type ?? (/\.(mp4|webm|mov|m4v|ogv)$/i.test(path) ? "video" :
        /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(path) ? "audio" : "image");
    if (kind === "audio") return <audio controls preload="metadata" aria-label={title} src={src} />;
    return <Lightbox plugins={[Inline, Video]} inline={{ style: { width: "100%", height: "min(50vh, 420px)" } }}
        carousel={{ finite: true }} render={{ buttonPrev: () => null, buttonNext: () => null }}
        slides={[kind === "video"
            ? { type: "video", sources: [{ src, type: "" }], preload: "metadata" }
            : { src, alt: title ?? "Remote image" }]} />;
}
