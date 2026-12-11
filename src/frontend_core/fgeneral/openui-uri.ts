import type { DefinedComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

export function parseOpenUiUri(href: string, components: readonly DefinedComponent[]) {
    let url: URL;
    try { url = new URL(href); } catch { return null; }
    if (url.protocol !== "openui:") return null;
    if (!url.hostname || url.username || url.password || url.port || url.hash || (url.pathname && url.pathname !== "/")) {
        throw new Error("Use openui://PrefabName?prop=value.");
    }
    url.hostname = url.hostname.toLowerCase();
    const prefab = components.find(component => component.name.toLowerCase() === url.hostname);
    if (!prefab) throw new Error(`Unknown OpenUI prefab: ${url.hostname}`);
    const input: Record<string, unknown> = Object.fromEntries(url.searchParams);
    for (const [key, value] of url.searchParams) {
        const field = prefab.props._zod.def.shape[key];
        if (!field || z.safeParse(field, value).success) continue;
        try { input[key] = JSON.parse(value) as unknown; } catch { /* Let the source schema report invalid input. */ }
    }
    const props: Record<string, unknown> = z.parse(prefab.props, input);
    url.pathname = "";
    url.searchParams.sort();
    return { uri: url.href, prefabName: prefab.name, props };
}

export type OpenUiUri = NonNullable<ReturnType<typeof parseOpenUiUri>>;
