import { useLayoutEffect, useRef } from "react";
import "../fcomponent/a2ui-author.scss";

export function CanvasContextMenu({ point, close, paste }: {
    point: { x: number; y: number };
    close: () => void;
    paste: () => Promise<void>;
}) {
    const menu = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = menu.current!;
        const doc = element.ownerDocument;
        element.showPopover();
        const { width, height } = element.getBoundingClientRect();
        element.style.left = `${Math.max(0, Math.min(point.x, doc.documentElement.clientWidth - width))}px`;
        element.style.top = `${Math.max(0, Math.min(point.y, doc.documentElement.clientHeight - height))}px`;
        const outside = (event: PointerEvent) => { if (!event.composedPath().includes(element)) close(); };
        const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };
        doc.addEventListener("pointerdown", outside, true);
        doc.addEventListener("keydown", escape, true);
        element.querySelector("button")?.focus();
        return () => {
            doc.removeEventListener("pointerdown", outside, true);
            doc.removeEventListener("keydown", escape, true);
        };
    }, [point, close]);
    return <div ref={menu} popover="manual" role="menu" aria-label="Canvas" className="okf-canvas-context-menu nodrag nopan nowheel">
        <button type="button" role="menuitem" onClick={() => { void paste(); }}>Generate UI from clipboard</button>
    </div>;
}
