import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useNodesInitialized, useReactFlow, type XYPosition } from "@xyflow/react";
import type { CanvasCardNode } from "./canvas-card";
import { canvasMatches, listenForCanvasKeys, nextCanvasMatch } from "../fgeneral/canvas-search";
import { useCanvasSearch } from "./canvas-search-text";
import "./canvas-search.scss";

export function CanvasSearch({ surfaceRef, nodes, visible, select }: {
    surfaceRef: RefObject<HTMLDivElement | null>;
    nodes: CanvasCardNode[];
    visible: boolean;
    select: (id?: string) => void;
}) {
    const { search: { query }, setSearch } = useCanvasSearch();
    const [result, setResult] = useState<{ origin: XYPosition; id?: string; current: number; total: number }>();
    const [pending, setPending] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const flow = useReactFlow<CanvasCardNode>();
    const ready = useNodesInitialized();
    const focus = () => { input.current?.focus(); input.current?.select(); };
    const clear = useCallback(() => {
        setSearch({ query: "" });
        setResult(undefined);
        setPending(false);
        select();
        surfaceRef.current?.focus({ preventScroll: true });
    }, [setSearch, select, surfaceRef]);
    useEffect(() => {
        const surface = surfaceRef.current;
        if (!surface) return;
        return listenForCanvasKeys(surface, () => visible && surface.checkVisibility({ visibilityProperty: true }) &&
            !!surface.clientWidth && !!surface.clientHeight, focus, clear);
    }, [surfaceRef, visible, clear]);
    useEffect(() => {
        if (!visible || !pending || !ready || !flow.viewportInitialized) return;
        const surface = surfaceRef.current;
        if (!surface) return;
        const rect = (surface.querySelector(".react-flow") ?? surface).getBoundingClientRect();
        const origin = result?.origin ?? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
        const matches = canvasMatches(nodes.filter(node => !node.hidden).map(node => ({ id: node.id, label: node.data.record.label })),
            query, origin, id => flow.getNodesBounds([id]));
        const id = nextCanvasMatch(matches, result?.id);
        setResult({ origin, id, current: id ? matches.indexOf(id) + 1 : 0, total: matches.length });
        setSearch({ query, activeId: id });
        setPending(false);
        select(id);
        if (id) void flow.fitView({ nodes: [{ id }], padding: 0.2, maxZoom: 2, duration: 300 });
    }, [visible, pending, ready, flow, surfaceRef, nodes, query, result, select, setSearch]);
    return visible ? <form className="okf-canvas-search nodrag nopan nowheel" role="search" aria-label="Canvas nodes"
        onSubmit={event => { event.preventDefault(); if (query.trim()) setPending(true); }} onKeyDown={event => {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); clear(); }
            if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
                event.preventDefault(); event.stopPropagation(); focus();
            }
        }}>
        <input ref={input} type="search" aria-label="Search canvas nodes" placeholder="Search nodes by title or ID"
            title="Press Enter to search the graph or find the next match" value={query} onChange={event => {
                const query = event.target.value;
                setSearch({ query });
                setResult(undefined);
                setPending(false);
                if (!query.trim()) select();
            }} />
        <output aria-live="polite">{pending ? "Searching…" : result && `${result.current} / ${result.total}`}</output>
    </form> : null;
}
