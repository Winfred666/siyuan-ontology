import { defineComponent } from "@openuidev/react-lang";
import { memo, useEffect, useState } from "react";
import useSWR from "swr";
import { z } from "zod/v4";
import { mediaType, remoteMedia } from "./RemoteMedia.props";
import { HttpMedia } from "./http-media";
import { absolutePath, mediaUrl } from "./media-url";
import { readJson, errorMessage } from "./runtime-files";
import { useVisibleReads } from "./visible-reads";
import "./runtime-prefabs.css";

const list = z.array(z.object({
    src: z.string().min(1),
    type: mediaType.optional(),
    title: z.string().optional(),
    score: z.number().optional(),
}));

export function MediaFile({ src, runtime, type, title }: z.infer<typeof remoteMedia.props> & { title?: string }) {
    try {
        return <HttpMedia src={mediaUrl(src, runtime)} type={type} title={title} />;
    } catch (error) {
        return <span role="alert">{errorMessage(error)}</span>;
    }
}

const Player = memo(MediaFile);

function LiveMedia({ path, runtime }: { path: string; runtime: string }) {
    const { ref, options } = useVisibleReads();
    const { data: items = [], error, isLoading } = useSWR(["media", runtime, path], async () =>
        list.parse(await readJson(runtime, "/", path)), options);
    const [selected, setSelected] = useState("");
    const item = items.find(entry => entry.src === selected) ?? items[0];
    useEffect(() => { if (item) setSelected(item.src); }, [item?.src]);
    return <div ref={ref} className="ontology-runtime-prefab">
        <div className="workspace-row">
            {item && <select style={{ minWidth: 0, maxWidth: "60%" }} aria-label="Media" value={item.src} onChange={event => setSelected(event.target.value)}>
                {items.map(entry => <option key={entry.src} value={entry.src}>{entry.title ?? entry.src}</option>)}
            </select>}
            {item?.score !== undefined && <span>Score: {item.score}</span>}
            {isLoading && <span role="status">Loading…</span>}
        </div>
        {error && <span role="alert">{errorMessage(error)}</span>}
        {item ? <Player src={item.src} type={item.type} title={item.title} runtime={runtime} />
            : !isLoading && !error && <span>No media</span>}
    </div>;
}

export const RemoteMedia = defineComponent({
    ...remoteMedia,
    component: ({ props }) => {
        const { src, runtime } = props;
        if (runtime && /^\/[^/].*\.json$/i.test(src)) {
            return <LiveMedia key={JSON.stringify([runtime, src])} path={absolutePath("/", src)} runtime={runtime} />;
        }
        return <MediaFile {...props} />;
    },
});
