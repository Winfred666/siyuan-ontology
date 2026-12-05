import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";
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
    const { search: { query, activeId }, setSearch } = useCanvasSearch();
    const [result, setResult] = useState<{ origin: XYPosition; current: number; total: number }>();
    const [open, setOpen] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const flow = useReactFlow<CanvasCardNode>();
    const ready = useNodesInitialized();
    const clear = useCallback(() => {
        setSearch({ query: "" });
        setResult(undefined);
        setOpen(false);
        select();
        surfaceRef.current?.focus({ preventScroll: true });
    }, [setSearch, select, surfaceRef]);
    useEffect(() => {
        const surface = surfaceRef.current;
        if (!surface) return;
        return listenForCanvasKeys(surface, () => visible && surface.checkVisibility({ visibilityProperty: true }) &&
            !!surface.clientWidth && !!surface.clientHeight, () => {
            setOpen(true); input.current?.focus(); input.current?.select();
        }, clear);
    }, [surfaceRef, visible, clear]);
    return visible && open ? <form className="okf-canvas-search nodrag nopan nowheel" role="search" aria-label="Canvas nodes"
        onSubmit={event => {
            event.preventDefault();
            if (!query.trim() || !ready || !flow.viewportInitialized) return;
            const surface = surfaceRef.current;
            if (!surface) return;
            const rect = (surface.querySelector(".react-flow") ?? surface).getBoundingClientRect();
            const origin = result?.origin ?? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
            const matches = canvasMatches(nodes.filter(node => !node.hidden).map(node => ({ id: node.id, label: node.data.record.label })),
                query, origin, id => flow.getNodesBounds([id]));
            const id = nextCanvasMatch(matches, activeId);
            setResult({ origin, current: id ? matches.indexOf(id) + 1 : 0, total: matches.length });
            setSearch({ query, activeId: id });
            select(id);
            if (id) void flow.fitView({ nodes: [{ id }], padding: 0.2, maxZoom: 2, duration: 300 });
        }}>
        <input ref={input} autoFocus type="search" aria-label="Search canvas nodes" placeholder="Find nodes"
            title="Press Enter to search the graph or find the next match" value={query} onChange={event => {
                const query = event.target.value;
                setSearch({ query });
                setResult(undefined);
                if (!query.trim()) select();
            }} />
        <output aria-live="polite">{result && `${result.current} / ${result.total}`}</output>
        <button type="button" className="okf-card-icon" aria-label="Close canvas find" title="Close (Esc)" onClick={clear}><X size={16} /></button>
    </form> : null;
}
