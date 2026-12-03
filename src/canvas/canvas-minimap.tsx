// Adapted from Winfred666/OKF-brain, src/components/tab/canvas-minimap.tsx (5675a09).
import { useEffect, useState, type RefObject } from 'react';
import { MiniMap, useReactFlow, type Rect } from '@xyflow/react';
import type { CanvasFlowNode } from './flow';

export function minimapPlacement(canvas: Rect) {
  const right = 56, bottom = 15;
  const width = Math.max(0, Math.min(180, canvas.width - right - 15));
  const height = Math.max(0, Math.min(120, canvas.height - bottom - 15));
  return { right, bottom, width, height };
}

export function CanvasMiniMap({ canvasRef, onPanStart, onPanEnd }: {
  canvasRef: RefObject<HTMLDivElement | null>; onPanStart?: () => void; onPanEnd?: () => void;
}) {
  const flow = useReactFlow<CanvasFlowNode>();
  const [placement, setPlacement] = useState({ right: 56, bottom: 15, width: 180, height: 120 });
  useEffect(() => {
    let active = false;
    const start = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element) || !event.target.closest('.canvas-minimap') || active) return;
      active = true; onPanStart?.();
    };
    const end = () => { if (active) { active = false; onPanEnd?.(); } };
    const canvas = canvasRef.current;
    canvas?.addEventListener('pointerdown', start, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    return () => {
      canvas?.removeEventListener('pointerdown', start, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', end);
    };
  }, [canvasRef, onPanStart, onPanEnd]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const update = () => setPlacement(minimapPlacement(canvas.getBoundingClientRect()));
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    update();
    return () => { observer.disconnect(); };
  }, [canvasRef]);
  return placement.width > 0 && placement.height > 0 ? <MiniMap<CanvasFlowNode> className="canvas-minimap" position="bottom-right" style={placement}
      ariaLabel="Canvas navigation minimap" pannable
      onClick={(_event, point) => { void flow.setCenter(point.x, point.y, { zoom: flow.getZoom() }); }}
      nodeColor={node => node.data.record.type === 'group' ? 'transparent' : 'var(--b3-theme-on-surface)'}
      nodeStrokeColor="var(--b3-border-color)" nodeStrokeWidth={1} nodeBorderRadius={2}
      bgColor="var(--b3-theme-surface)"
      maskColor="color-mix(in srgb, var(--b3-theme-background) 65%, transparent)"
      maskStrokeColor="var(--b3-theme-primary)" maskStrokeWidth={1.5} /> : null;
}
