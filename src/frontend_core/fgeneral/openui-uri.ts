import type { DefinedComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

export function parseOpenUiUri(href: string, components: readonly DefinedComponent[]) {
    let url: URL;
    try { url = new URL(href); } catch { return null; }
    if (url.protocol !== "openui:") return null;
    if (!url.hostname || url.username || url.password || url.port || url.hash || (url.pathname && url.pathname !== "/")) {
        throw new Error("Use openui://PrefabName?prop=value.");
    }
    const name = url.hostname.toLowerCase();
    const prefab = components.find(component => component.name.toLowerCase() === name);
    if (!prefab) throw new Error(`Unknown OpenUI prefab: ${url.hostname}`);
    const props: Record<string, unknown> = z.parse(prefab.props, Object.fromEntries(url.searchParams));
    url.hostname = name;
    url.pathname = "";
    url.searchParams.sort();
    return { uri: url.href, prefabName: prefab.name, props };
}

export type OpenUiUri = NonNullable<ReturnType<typeof parseOpenUiUri>>;
