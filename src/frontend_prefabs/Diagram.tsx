/* openui://Diagram?code=Input+-%3E+Model+-%3E+Output */
import { D2 } from "@d2lang/d2";
import { defineComponent, useTriggerAction } from "@openuidev/react-lang";
import { useCallback } from "react";
import { z } from "zod/v4";

let worker: D2 | undefined;
const renders = new Map<string, Promise<string>>();

export function dispose() {
    renders.clear();
    void worker?.dispose();
    worker = undefined;
}

export function render(code: string) {
    if (!code.trim()) return Promise.reject(new Error("Enter D2 code."));
    const cached = renders.get(code);
    if (cached) return cached;
    worker ??= new D2();
    const pending = worker.renderSVG(code, { sketch: false });
    void pending.catch(() => renders.delete(code));
    renders.set(code, pending);
    return pending;
}

export function unsafeAttribute(tag: string, name: string, value: string) {
    return /^on/i.test(name) || tag === "a" && (name === "href" || name === "xlink:href")
        && !/^(openui|remote|https?|siyuan):\/\//i.test(value);
}

export function follow(event: React.MouseEvent, url: string | null | undefined, trigger: ReturnType<typeof useTriggerAction>) {
    if (!url) return;
    event.preventDefault();
    event.stopPropagation();
    trigger("", undefined, { type: "open_url", params: { url } });
}

export default defineComponent({ name: "Diagram", description: "Render a D2 diagram", props: z.object({ code: z.string() }),
    component: ({ props: { code } }) => {
        const trigger = useTriggerAction();
        const mount = useCallback((host: HTMLDivElement | null) => {
            if (!host) return;
            const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
            root.innerHTML = `<style>
                :host { all: initial; display: block; }
                svg { user-select: text; }
                .appendix-icon > svg:first-child { display: none; }
            </style>`;
            let active = true;
            void render(code).then(svg => {
                if (!active) return;
                const template = document.createElement("template");
                template.innerHTML = svg;
                template.content.querySelectorAll("script").forEach(node => node.remove());
                for (const node of template.content.querySelectorAll("*"))
                    for (const attr of [...node.attributes]) if (unsafeAttribute(node.localName, attr.name, attr.value)) node.removeAttributeNode(attr);
                root.append(template.content);
            }).catch((error: Error) => {
                if (!active) return;
                host.role = "alert";
                root.append((/"errmsg":"([^"]+)/.exec(error.message)?.[1] ?? error.message).slice(0, 180));
            });
            return () => { active = false; host.role = null; root.replaceChildren(); };
        }, [code]);
        return <div data-openui-diagram="" ref={mount} onClick={event => {
            const link = event.nativeEvent.composedPath().find((node): node is Element => node instanceof Element && node.localName === "a");
            follow(event, link?.getAttribute("href") ?? link?.getAttribute("xlink:href"), trigger);
        }} />;
    },
});
