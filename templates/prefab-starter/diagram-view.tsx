import { defineComponent, useTriggerAction } from "@openuidev/react-lang";
import DOMPurify from "dompurify";
import { useCallback } from "react";
import { diagram } from "./Diagram.props";

function diagramSvg(source: string, open: (url: string) => void) {
    const purifier = DOMPurify();
    const links = new Map<Element, string>();
    purifier.addHook("beforeSanitizeAttributes", node => {
        if (node.localName !== "a") return;
        const url = node.getAttribute("href") ?? node.getAttribute("xlink:href");
        if (url) links.set(node, url);
    });
    const svg = purifier.sanitize(source, {
        RETURN_DOM_FRAGMENT: true,
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ["image"],
        FORBID_ATTR: ["href", "xlink:href"],
    })?.querySelector("svg");
    if (!svg) throw new Error("Invalid D2 output");

    const badges = svg.querySelectorAll(".appendix-icon:not(:has(title))");
    let index = 0;
    for (const [link, url] of links) {
        if (badges.length === links.size) link.append(badges[index++]);
        link.part.add("link");
        link.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            if (!window.getSelection()?.toString()) open(url);
        });
    }
    svg.style.userSelect = "text";
    if (svg.matches("[viewBox]:not([width], [height])")) {
        const { width, height } = svg.viewBox.baseVal;
        svg.style.width = width + "px";
        svg.style.height = height + "px";
    }
    return svg;
}

export function defineDiagram(render: (code: string, signal: AbortSignal) => Promise<string>) {
    return defineComponent({
        ...diagram,
        component: function DiagramView({ props: { code } }) {
            const trigger = useTriggerAction();
            const mount = useCallback((host: HTMLDivElement | null) => {
                if (!host) return;
                const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
                const controller = new AbortController();
                const { signal } = controller;
                render(code, signal).then(source => {
                    if (signal.aborted) return;
                    root.replaceChildren(diagramSvg(source, url => {
                        void trigger("", undefined, { type: "open_url", params: { url } });
                    }));
                }).catch(error => {
                    if (!signal.aborted) root.textContent = error.message;
                });
                return () => { controller.abort(); root.replaceChildren(); };
            }, [code, trigger]);
            return <div className="prefab-diagram" ref={mount} />;
        },
    });
}
