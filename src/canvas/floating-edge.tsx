// Adapted from Winfred666/OKF-brain, src/components/tab/floating-edge.tsx (5675a09).
import { BaseEdge, getBezierPath, useInternalNode, type EdgeProps } from '@xyflow/react';
import { floatingEdgeParams } from './floating-edge-geometry';

export function FloatingEdge({ id, source, target, markerStart, markerEnd, style, label }: EdgeProps) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  if (!sourceNode?.measured.width || !sourceNode.measured.height ||
    !targetNode?.measured.width || !targetNode.measured.height) return null;

  const [path, labelX, labelY] = getBezierPath(floatingEdgeParams(sourceNode, targetNode));
  return <BaseEdge id={id} path={path} markerStart={markerStart} markerEnd={markerEnd} style={style} label={label} labelX={labelX} labelY={labelY} />;
}
