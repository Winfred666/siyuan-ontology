import { focusCanvasNodes } from "../fgeneral/canvas-focus";
import { ControlButton, Controls, useReactFlow, useViewport } from "@xyflow/react";
import { Map, Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { CanvasMiniMap } from "./canvas-minimap";
import "./canvas-controls.scss";

export function CanvasControls({ minZoom, maxZoom, canvasRef, onPanStart, onPanEnd }: {
    minZoom: number; maxZoom: number;
    canvasRef: RefObject<HTMLDivElement | null>; onPanStart: () => void; onPanEnd: () => void;
}) {
    const flow = useReactFlow();
    const { zoomIn, zoomOut } = flow;
    const { zoom } = useViewport();
    const toolsRef = useRef<HTMLDivElement>(null);
    const [minimapOpen, setMinimapOpen] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [panning, setPanning] = useState(false);
    const startPan = useCallback(() => { setPanning(true); onPanStart(); }, [onPanStart]);
    const endPan = useCallback(() => { setPanning(false); onPanEnd(); }, [onPanEnd]);
    useEffect(() => {
        const surface = canvasRef.current;
        const move = (event: PointerEvent) => {
            const bounds = toolsRef.current?.getBoundingClientRect();
            setHovered(!!bounds && event.clientX >= bounds.left && event.clientX <= bounds.right &&
                event.clientY >= bounds.top && event.clientY <= bounds.bottom);
        };
        const leave = () => setHovered(false);
        surface?.addEventListener("pointermove", move, true);
        surface?.addEventListener("pointerleave", leave);
        window.addEventListener("blur", leave);
        return () => {
            surface?.removeEventListener("pointermove", move, true);
            surface?.removeEventListener("pointerleave", leave);
            window.removeEventListener("blur", leave);
        };
    }, [canvasRef]);
    return <div ref={toolsRef} className={`ontology-canvas-tools${minimapOpen ? " has-minimap" : ""}`}
        data-revealed={hovered || panning}>
        <Controls position="bottom-right" showZoom={false} showFitView={false} showInteractive={false}>
        <ControlButton className="react-flow__controls-zoomin" title="Zoom in" aria-label="Zoom in"
            disabled={zoom >= maxZoom} onClick={() => { void zoomIn(); }}><Plus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-zoomout" title="Zoom out" aria-label="Zoom out"
            disabled={zoom <= minZoom} onClick={() => { void zoomOut(); }}><Minus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view"
            onClick={() => { void focusCanvasNodes(flow); }}><Maximize aria-hidden="true" /></ControlButton>
        <ControlButton title="Toggle minimap" aria-label="Toggle minimap" aria-expanded={minimapOpen}
            onClick={() => setMinimapOpen(open => !open)}><Map aria-hidden="true" /></ControlButton>
        </Controls>
        {minimapOpen && <CanvasMiniMap canvasRef={canvasRef} onPanStart={startPan} onPanEnd={endPan} />}
    </div>;
}
