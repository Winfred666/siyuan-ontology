import { useRef, type PointerEvent } from "react";
import { Rectangle, ZIndexLayer, usePlotArea, useXAxisInverseDataSnapScale, useYAxisInverseScale } from "recharts";

export function ChartEdit({ onEdit }: { onEdit: (index: number, value: number) => void }) {
    const plot = usePlotArea();
    const xScale = useXAxisInverseDataSnapScale();
    const yScale = useYAxisInverseScale();
    const drag = useRef<{ index: number; scale: NonNullable<typeof yScale> } | null>(null);
    if (!plot || !xScale || !yScale) return null;
    const move = (event: PointerEvent<SVGPathElement>) => {
        if (!drag.current) return;
        event.stopPropagation();
        const bounds = event.currentTarget.getBoundingClientRect();
        const value = drag.current.scale(plot.y + (event.clientY - bounds.top) * plot.height / bounds.height);
        if (typeof value === "number" && Number.isFinite(value)) onEdit(drag.current.index, Math.max(0, Math.round(value)));
    };
    return <ZIndexLayer zIndex={2100}><Rectangle x={plot.x} y={plot.y} width={plot.width} height={plot.height} fill="transparent" stroke="none"
        onPointerDown={event => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            const bounds = event.currentTarget.getBoundingClientRect();
            const index = xScale(plot.x + (event.clientX - bounds.left) * plot.width / bounds.width);
            if (typeof index !== "number") return;
            drag.current = { index, scale: yScale };
            event.currentTarget.setPointerCapture(event.pointerId);
            move(event);
        }} onPointerMove={move} onPointerUp={event => {
            if (!drag.current) return;
            move(event);
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
        }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} /></ZIndexLayer>;
}
