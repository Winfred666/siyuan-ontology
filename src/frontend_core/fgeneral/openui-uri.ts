import { createParser, type DefinedComponent, type RendererProps } from "@openuidev/react-lang";
import { isElementNode } from "@openuidev/lang-core";
import { z } from "zod/v4";

export function parseLink(input: string) {
    const href = input.trim();
    const url = URL.parse(href);
    if (!url) return null;
    if (["javascript:", "vbscript:", "data:", "blob:", "file:", "filesystem:", "about:"].includes(url.protocol)
        || /[\r\n\t]/.test(href)) return { kind: "blocked" } as const;
    const kind = url.protocol === "openui:" ? "openui" : url.protocol === "https:" || url.protocol === "http:" ? "web" : "app";
    return { kind, url, href } as const;
}

export function parseOpenUiUri(link: ReturnType<typeof parseLink>, components: readonly DefinedComponent[]) {
    if (link?.kind !== "openui") return null;
    const { url, href } = link;
    if (!url.hostname || url.username || url.password || url.port || url.hash || (url.pathname && url.pathname !== "/")) {
        throw new Error("Use openui://PrefabName?prop=value.");
    }
    const prefab = components.find(component => component.name.toLowerCase() === url.hostname.toLowerCase());
    if (!prefab) throw new Error(`Unknown OpenUI prefab: ${url.hostname}`);
    const input: Record<string, unknown> = Object.fromEntries(url.searchParams);
    for (const [key, value] of url.searchParams) {
        const field = prefab.props._zod.def.shape[key];
        if (!field || z.safeParse(field, value).success) continue;
        try { input[key] = JSON.parse(value) as unknown; } catch { continue; }
    }
    const props: Record<string, unknown> = z.parse(prefab.props, input);
    return { uri: href, prefabName: prefab.name, props };
}

export type OpenUiUri = NonNullable<ReturnType<typeof parseOpenUiUri>>;

function hasChild(value: unknown): boolean {
    return !!value && typeof value === "object" && (isElementNode(value) || Object.values(value).some(hasChild));
}

export function createPrefabNameResolver(library: RendererProps["library"]) {
    let parser: ReturnType<typeof createParser>;
    return (source: string) => {
        parser ??= createParser(library.toJSONSchema(), library.root);
        const { root, meta } = parser.parse(source);
        if (!root || meta.incomplete || meta.unresolved.length || meta.errors.length || hasChild(root.props)) return;
        return library.components[root.typeName]?.name;
    };
}
