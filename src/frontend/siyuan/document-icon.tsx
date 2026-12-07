import type { DocumentIconProps } from "../../frontend_core/fcomponent/document-icon";

export function NativeDocumentIcon({ icon, size, className }: DocumentIconProps) {
    const host = window.siyuan;
    const images = host.storage?.["local-images"] as { file?: string } | undefined;
    const style = { width: size, height: size, fontSize: size, lineHeight: 1, objectFit: "contain" as const };
    if (!icon && host.config?.fileTree.useSVGDefaultIcon === true) {
        return <svg className={className} style={style} aria-hidden="true" fill="currentColor"><use href="#iconFile" /></svg>;
    }
    const value = icon || images?.file;
    if (!value) return null;
    const decoded = value.replace(/&amp;/g, "&");
    let network: URL | undefined;
    try {
        const url = new URL(decoded.trim());
        if (url.protocol === "http:" || url.protocol === "https:") network = url;
    } catch {}
    const dynamic = value.startsWith("api/icon/getDynamicIcon");
    if (!dynamic && !network && (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value) || value.startsWith("//"))) return null;
    if (dynamic || network || value.includes(".")) {
        return <img className={className} style={style} aria-hidden="true" alt="" draggable={false}
            src={dynamic ? decoded : network ? network.href : `/emojis/${value}`}
            referrerPolicy={network ? "no-referrer" : undefined} />;
    }
    let emoji = "";
    try {
        for (const part of value.split("-")) emoji += String.fromCodePoint(parseInt(part, 16));
    } catch {}
    return <span className={className} style={style} aria-hidden="true">{emoji}</span>;
}
