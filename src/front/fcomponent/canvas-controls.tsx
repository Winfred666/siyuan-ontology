import { ControlButton, Controls, useReactFlow, useViewport } from "@xyflow/react";
import { Maximize, Minus, Plus } from "lucide-react";

export function CanvasControls({ minZoom, maxZoom }: { minZoom: number; maxZoom: number }) {
    const { zoomIn, zoomOut, fitView } = useReactFlow();
    const { zoom } = useViewport();
    return <Controls position="bottom-right" showZoom={false} showFitView={false} showInteractive={false}>
        <ControlButton className="react-flow__controls-zoomin" title="Zoom in" aria-label="Zoom in"
            disabled={zoom >= maxZoom} onClick={() => { void zoomIn(); }}><Plus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-zoomout" title="Zoom out" aria-label="Zoom out"
            disabled={zoom <= minZoom} onClick={() => { void zoomOut(); }}><Minus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view"
            onClick={() => { void fitView(); }}><Maximize aria-hidden="true" /></ControlButton>
    </Controls>;
}
