import { ControlButton, Controls, Panel, useReactFlow, useViewport } from "@xyflow/react";
import { Maximize, Minus, Plus } from "lucide-react";

export function CanvasControls({ minZoom, maxZoom, frameDetailScale, onFrameDetailChange }: {
    minZoom: number; maxZoom: number; frameDetailScale: number; onFrameDetailChange: (value: number) => void;
}) {
    const { zoomIn, zoomOut, fitView } = useReactFlow();
    const { zoom } = useViewport();
    return <><Panel position="top-right" className="okf-frame-detail-control nodrag nopan">
        <label title="Controls when frame contents appear while zooming. Does not resize frames.">Frame detail
            <select aria-label="Frame detail" value={frameDetailScale} onChange={event => onFrameDetailChange(Number(event.target.value))}>
                <option value={.75}>More detail</option><option value={1}>Standard</option><option value={1.5}>Less detail</option>
            </select>
        </label>
    </Panel><Controls position="bottom-right" showZoom={false} showFitView={false} showInteractive={false}>
        <ControlButton className="react-flow__controls-zoomin" title="Zoom in" aria-label="Zoom in"
            disabled={zoom >= maxZoom} onClick={() => { void zoomIn(); }}><Plus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-zoomout" title="Zoom out" aria-label="Zoom out"
            disabled={zoom <= minZoom} onClick={() => { void zoomOut(); }}><Minus aria-hidden="true" /></ControlButton>
        <ControlButton className="react-flow__controls-fitview" title="Fit view" aria-label="Fit view"
            onClick={() => { void fitView(); }}><Maximize aria-hidden="true" /></ControlButton>
    </Controls></>;
}
