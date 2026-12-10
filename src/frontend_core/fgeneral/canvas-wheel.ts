import type { ReactFlowInstance } from "@xyflow/react";

export function listenForCanvasWheel(surface: HTMLDivElement,
    flow: Pick<ReactFlowInstance, "getViewport" | "setViewport">,
    { minZoom, maxZoom }: { minZoom: number; maxZoom: number }) {
    const wheel = (event: WheelEvent) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        const viewport = flow.getViewport();
        const delta = -event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002) * (event.ctrlKey ? 10 : 1);
        const zoom = Math.min(maxZoom, Math.max(minZoom, viewport.zoom * 2 ** delta));
        if (zoom === viewport.zoom) return;
        const bounds = surface.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        const y = event.clientY - bounds.top;
        const scale = zoom / viewport.zoom;
        void flow.setViewport({ x: x - (x - viewport.x) * scale, y: y - (y - viewport.y) * scale, zoom });
    };
    surface.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => surface.removeEventListener("wheel", wheel, { capture: true });
}
