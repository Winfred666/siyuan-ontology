import { getFrontend } from "siyuan";
import type { WebViewProps } from "../../contracts/vault-graph";

export function WebPortal({ url, interactive = true }: WebViewProps) {
    const frontend = getFrontend();
    const style = { width: "100%", height: "100%", border: 0, display: "block", pointerEvents: interactive ? "auto" as const : "none" as const };
    return frontend === "desktop" || frontend === "desktop-window"
        ? <webview src={url} partition="persist:okf" style={style} />
        : <iframe title={url} src={url} allow="clipboard-read; clipboard-write" style={style} />;
}
