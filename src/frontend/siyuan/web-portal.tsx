import type { WebViewProps } from "../../frontend_core/fcomponent/prefab-registry";
import { getFrontend } from "siyuan";


export function WebPortal({ url, interactive = true }: WebViewProps) {
    const style = { width: "100%", height: "100%", border: 0, pointerEvents: interactive ? "auto" as const : "none" as const };
    return ["desktop", "desktop-window"].includes(getFrontend())
        ? <webview src={url} partition="persist:ontology" style={style} />
        : <iframe title={url} src={url} allow="clipboard-read; clipboard-write" style={{ ...style, display: "block" }} />;
}
