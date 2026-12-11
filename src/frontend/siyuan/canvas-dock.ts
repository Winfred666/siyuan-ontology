import { createRoot, type Root } from "react-dom/client";
import type { Plugin } from "siyuan";

export function registerCanvasDock(plugin: Plugin, renderCanvas: (root: Root, visible: boolean, container: HTMLElement) => void) {
    let active = true;
    const views = new Map<Element, { root: Root; observer: ResizeObserver; render: () => void }>();
    const destroy = (element: Element) => {
        const view = views.get(element);
        if (!view) return;
        view.observer.disconnect();
        view.root.unmount();
        views.delete(element);
        element.replaceChildren();
    };
    plugin.addDock({
        type: "ontology_canvas_dock",
        config: {
            position: "LeftBottom", size: { width: 320, height: 0 },
            icon: "iconGraph", title: "Ontology Canvas", show: true,
        },
        data: {},
        init() {
            if (!active) return;
            destroy(this.element);
            const wrapper = this.element.ownerDocument.createElement("div");
            wrapper.className = "ontology-root ontology-canvas-dock";
            wrapper.innerHTML = `<div class="block__icons">
                <div class="block__logo"><svg class="block__logoicon"><use href="#iconGraph"></use></svg>Ontology Canvas</div>
                <span class="fn__flex-1 fn__space"></span>
                <span data-type="min" class="block__icon ariaLabel" aria-label="Hide Ontology Canvas"><svg><use href="#iconMin"></use></svg></span>
            </div>`;
            const container = this.element.ownerDocument.createElement("div");
            container.className = "ontology-root ontology-canvas-tab";
            wrapper.append(container);
            this.element.append(wrapper);
            const root = createRoot(container);
            const render = () => {
                if (active) renderCanvas(root, container.checkVisibility({ visibilityProperty: true }) &&
                    container.clientWidth > 0 && container.clientHeight > 0, container);
            };
            const observer = new ResizeObserver(render);
            views.set(this.element, { root, observer, render });
            observer.observe(container);
            render();
        },
        resize() { views.get(this.element)?.render(); },
        update() { views.get(this.element)?.render(); },
        destroy() { destroy(this.element); },
    });
    return { dispose() {
        active = false;
        for (const element of views.keys()) destroy(element);
    } };
}
