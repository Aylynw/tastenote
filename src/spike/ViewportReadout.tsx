import { useViewport } from "@xyflow/react";

export function ViewportReadout() {
  const { x, y, zoom } = useViewport();
  return (
    <div className="readout" data-testid="viewport">
      x {x.toFixed(2)} · y {y.toFixed(2)} · zoom {zoom.toFixed(2)}
    </div>
  );
}
