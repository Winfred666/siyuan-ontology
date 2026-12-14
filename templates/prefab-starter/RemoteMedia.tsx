import { defineComponent } from "@openuidev/react-lang";
import { useEffect, useState } from "react";
import { z } from "zod/v4";
import { mediaType, remoteMedia } from "./RemoteMedia.props";
import { HttpMedia } from "./http-media";
import { mediaUrl } from "./media-url";
import { command, errorMessage } from "./runtime-files";
import { Button } from "./prefab-controls";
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

function LiveMedia({ path, runtime }: { path: string; runtime: string }) {
    const [items, setItems] = useState<z.infer<typeof list>>([]);
    const [selected, setSelected] = useState("");
    const [refresh, setRefresh] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setError("");
        command(runtime, "/", ["python3", "-c",
            "import json,sys; print(json.dumps(json.load(open(sys.argv[1], encoding='utf-8'))))", path],
            { signal }).then(raw => {
            setItems(list.parse(JSON.parse(raw)));
        }).catch(cause => {
            if (!signal.aborted) setError(errorMessage(cause));
        }).finally(() => {
            if (!signal.aborted) setLoading(false);
        });
        return () => controller.abort();
    }, [path, runtime, refresh]);

    const item = items.find(entry => entry.src === selected) ?? items[0];
    return <div className="ontology-runtime-prefab">
        <div className="workspace-row">
            {item && <select style={{ minWidth: 0, maxWidth: "60%" }} aria-label="Media" value={item.src} onChange={event => setSelected(event.target.value)}>
                {items.map(entry => <option key={entry.src} value={entry.src}>{entry.title ?? entry.src}</option>)}
            </select>}
            {item?.score !== undefined && <span>Score: {item.score}</span>}
            <Button disabled={loading} onClick={() => setRefresh(value => value + 1)}>{loading ? "Loading…" : "Refresh"}</Button>
        </div>
        {error && <span role="alert">{error}</span>}
        {item ? <MediaFile {...item} runtime={runtime} /> : !loading && !error && <span>No media</span>}
    </div>;
}

export const RemoteMedia = defineComponent({
    ...remoteMedia,
    component: ({ props }) => {
        const { src, runtime } = props;
        if (runtime && /^\/[^/].*\.json$/i.test(src)) {
            return <LiveMedia key={JSON.stringify([runtime, src])} path={src} runtime={runtime} />;
        }
        return <MediaFile {...props} />;
    },
});
