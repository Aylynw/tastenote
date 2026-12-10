import { BaseEdge, getSmoothStepPath, type ConnectionLineComponentProps, type EdgeProps } from "@xyflow/react";

export const ARROW_ID = "tn-arrow";
export const ARROW_SEL_ID = "tn-arrow-sel";

const Arrow = ({ id, color }: { id: string; color: string }) => (
  <marker id={id} viewBox="0 0 14 14" refX="11" refY="7" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto">
    <path d="M4 2.5L11 7L4 11.5" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </marker>
);

// Open arrowhead, same geometry as design/surface.html edgeDefs. Defined once on the canvas.
export function EdgeDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <Arrow id={ARROW_ID} color="#E4E4E4" />
        <Arrow id={ARROW_SEL_ID} color="#3B82F6" />
      </defs>
    </svg>
  );
}

const HANDLE = 9;

export function ElbowEdge({ id, selected, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }: EdgeProps) {
  const [path] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12 });
  return (
    <>
      <BaseEdge id={id} path={path} interactionWidth={28} className={selected ? "edge is-selected" : "edge"} markerEnd={`url(#${selected ? ARROW_SEL_ID : ARROW_ID})`} />
      {selected &&
        [[sourceX, sourceY], [targetX, targetY]].map(([x, y], i) => (
          <rect key={i} className="edge-handle" x={x - HANDLE / 2} y={y - HANDLE / 2} width={HANDLE} height={HANDLE} rx={2} />
        ))}
    </>
  );
}

/** Live line while dragging a new connector: same path, radius and arrowhead as the finished edge. */
export function ConnectionLine({ fromX, fromY, toX, toY, fromPosition, toPosition }: ConnectionLineComponentProps) {
  const [path] = getSmoothStepPath({
    sourceX: fromX, sourceY: fromY, targetX: toX, targetY: toY, sourcePosition: fromPosition, targetPosition: toPosition, borderRadius: 12,
  });
  return <path className="edge" d={path} markerEnd={`url(#${ARROW_ID})`} />;
}
