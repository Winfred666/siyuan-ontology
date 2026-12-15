import { defineComponent } from "@openuidev/react-lang";
import DOMPurify from "dompurify";
import { useCallback } from "react";
import { diagram } from "./Diagram.props";

export function defineDiagram(render: (code: string, signal: AbortSignal) => Promise<string>) {
    return defineComponent({
        ...diagram,
        component: function DiagramView({ props: { code } }) {
            const mount = useCallback((host: HTMLDivElement | null) => {
                if (!host) return;
                const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
                const controller = new AbortController();
                const { signal } = controller;
                render(code, signal).then(source => {
                    if (signal.aborted) return;
                    const svg = DOMPurify.sanitize(source, {
                        RETURN_DOM_FRAGMENT: true,
                        USE_PROFILES: { svg: true, svgFilters: true },
                        FORBID_TAGS: ["image"],
                        ALLOWED_URI_REGEXP: /^(?:(?:https?|openui|siyuan):|[^:]*$)/i,
                    })?.querySelector("svg");
                    if (!svg) throw new Error("Invalid D2 output");
                    svg.style.userSelect = "text";
                    svg.querySelectorAll("a").forEach(link => link.style.setProperty("-webkit-user-drag", "none"));
                    if (svg.matches("[viewBox]:not([width], [height])")) {
                        const { width, height } = svg.viewBox.baseVal;
                        svg.style.width = width + "px";
                        svg.style.height = height + "px";
                    }
                    root.replaceChildren(svg);
                }).catch(error => {
                    if (!signal.aborted) root.textContent = error.message;
                });
                return () => { controller.abort(); root.replaceChildren(); };
            }, [code]);
            return <div className="prefab-diagram" ref={mount} />;
        },
    });
}
