// Adapted from Winfred666/OKF-brain, src/components/tab/floating-edge-geometry.ts (5675a09).
import { Position, type InternalNode } from '@xyflow/react';

// React Flow's simple-floating-edge practice: choose sides from current centers.
// https://reactflow.dev/examples/edges/simple-floating-edges
function endpoint(node: InternalNode, other: InternalNode) {
  const center = (n: InternalNode) => ({
    x: n.internals.positionAbsolute.x + n.measured.width! / 2,
    y: n.internals.positionAbsolute.y + n.measured.height! / 2,
  });
  const a = center(node), b = center(other);
  const position = Math.abs(a.x - b.x) > Math.abs(a.y - b.y)
    ? (a.x > b.x ? Position.Left : Position.Right)
    : (a.y > b.y ? Position.Top : Position.Bottom);
  const handle = node.internals.handleBounds!.source!.find(handle => handle.position === position)!;
  // Use the outer handle edge so the arrowhead remains visible at the card boundary.
  const offsetX = position === Position.Left ? 0 : position === Position.Right ? handle.width : handle.width / 2;
  const offsetY = position === Position.Top ? 0 : position === Position.Bottom ? handle.height : handle.height / 2;
  return { x: node.internals.positionAbsolute.x + handle.x + offsetX,
    y: node.internals.positionAbsolute.y + handle.y + offsetY, position };
}

export function floatingEdgeParams(source: InternalNode, target: InternalNode) {
  const a = endpoint(source, target), b = endpoint(target, source);
  return { sourceX: a.x, sourceY: a.y, targetX: b.x, targetY: b.y,
    sourcePosition: a.position, targetPosition: b.position };
}
