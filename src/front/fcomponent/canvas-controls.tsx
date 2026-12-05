import { ControlButton, Controls, Panel, useReactFlow, useViewport } from "@xyflow/react";
import { Map, Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { CanvasMiniMap } from "./canvas-minimap";
import "./canvas-controls.scss";

export function CanvasControls({ minZoom, maxZoom, frameDetailScale, onFrameDetailChange, canvasRef, onPanStart, onPanEnd }: {
    minZoom: number; maxZoom: number; frameDetailScale: number; onFrameDetailChange: (value: number) => void;
    canvasRef: RefObject<HTMLDivElement | null>; onPanStart: () => void; onPanEnd: () => void;
}) {
    const { zoomIn, zoomOut, fitView } = useReactFlow();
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
    return <><Panel position="top-right" className="okf-frame-detail-control nodrag nopan">
        <label title="Controls when frame contents appear while zooming. Does not resize frames.">Frame detail
            <select aria-label="Frame detail" value={frameDetailScale} onChange={event => onFrameDetailChange(Number(event.target.value))}>
                <option value={.75}>More detail</option><option value={1}>Standard</option><option value={1.5}>Less detail</option>
            </select>
        </label>
    </Panel><div ref={toolsRef} className={`okf-canvas-tools${minimapOpen ? " has-minimap" : ""}`}
        data-revealed={hovered || panning}>
        <Controls position="bottom-right" showZoom={false} showFitView={false} showInteractive={false}>
        <ControlButton className="react-flow__controls-zoomin" title="Zoom in" aria-label="Zoom in"
            disabled={zoom >= maxZoom} onClick={() => { void zoomIn(); }}><Plus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-zoomout" title="Zoom out" aria-label="Zoom out"
            disabled={zoom <= minZoom} onClick={() => { void zoomOut(); }}><Minus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view"
            onClick={() => { void fitView(); }}><Maximize aria-hidden="true" /></ControlButton>
        <ControlButton title="Toggle minimap" aria-label="Toggle minimap" aria-expanded={minimapOpen}
            onClick={() => setMinimapOpen(open => !open)}><Map aria-hidden="true" /></ControlButton>
        </Controls>
        {minimapOpen && <CanvasMiniMap canvasRef={canvasRef} onPanStart={startPan} onPanEnd={endPan} />}
    </div></>;
}
