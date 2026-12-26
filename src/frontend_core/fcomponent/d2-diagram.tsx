import DOMPurify from "dompurify";
import { useCallback } from "react";
import type { OpenUIHost } from "./runtime-host";
import { Loader } from "./loader";
import "./d2-diagram.scss";

export function diagramSvg(source: string, openLink: (href: string) => void) {
    const purifier = DOMPurify();
    const links = new Map<Element, string>();
    purifier.addHook("beforeSanitizeAttributes", node => {
        if (node.localName !== "a") return;
        const href = node.getAttribute("href") ?? node.getAttribute("xlink:href");
        if (href) links.set(node, href);
    });
    const svg = purifier.sanitize(source, {
        RETURN_DOM_FRAGMENT: true,
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ["image", "feImage"],
        FORBID_ATTR: ["href", "xlink:href"],
    })?.querySelector("svg");
    if (!svg) throw new Error("Invalid D2 output");

    const badges = svg.querySelectorAll(".appendix-icon:not(:has(title))");
    let index = 0;
    for (const [link, href] of links) {
        if (badges.length === links.size) link.append(badges[index++]);
        link.part.add("link");
        link.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            if (!window.getSelection()?.toString()) openLink(href);
        });
    }
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.style.cssText = `display:block;width:${svg.viewBox.baseVal.width}px;max-width:100%;height:auto;max-height:100%;margin:auto;user-select:text`;
    return svg;
}

export function d2Diagnostics(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    try {
        const diagnostics: unknown = JSON.parse(message);
        if (Array.isArray(diagnostics) && diagnostics.length && diagnostics.every(item => typeof item?.errmsg === "string")) {
            return diagnostics.map(item => String(item.errmsg)).join("\n");
        }
    } catch { return undefined; }
}

export function D2Diagram({ source, host, interactive }: {
    source: string; host: Pick<OpenUIHost, "d2" | "openLink">; interactive?: boolean;
}) {
    return <Loader name="D2" resource={host.d2}>{renderD2 =>
        <Diagram source={source} renderD2={renderD2} openLink={host.openLink} interactive={interactive} />
    }</Loader>;
}

function Diagram({ source, renderD2, openLink, interactive }: {
    source: string; renderD2: (source: string) => Promise<string>; openLink: (href: string) => void; interactive?: boolean;
}) {
    const mount = useCallback((element: HTMLDivElement | null) => {
        if (!element) return;
        const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
        let active = true;
        root.textContent = "Rendering D2…";
        renderD2(source).then(svg => {
            if (active) root.replaceChildren(diagramSvg(svg, openLink));
        }).catch(error => {
            if (!active) return;
            const alert = document.createElement("div");
            alert.part.add("error");
            alert.setAttribute("role", "alert");
            alert.textContent = d2Diagnostics(error) ?? (error instanceof Error ? error.message : String(error));
            root.replaceChildren(alert);
        });
        return () => { active = false; root.replaceChildren(); };
    }, [source, renderD2, openLink]);
    return <div className="ontology-d2 nodrag nopan nowheel" inert={!interactive} ref={mount} />;
}
