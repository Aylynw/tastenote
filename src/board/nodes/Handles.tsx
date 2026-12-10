import { createContext, useContext } from "react";
import { Handle, Position } from "@xyflow/react";
import type { Tool } from "../uiState";

/** Board tool, passed through context so node data stays plain. */
export const ToolContext = createContext<Tool>("select");

/** Id of the frame a dragged card would drop into, or null. */
export const DropContext = createContext<string | null>(null);

/** Handles show on selected items, and on every item while the connector tool is active. */
export function useShowHandles(selected: boolean | undefined): boolean {
  const tool = useContext(ToolContext);
  return !!selected || tool === "connector";
}

const SIDES = [
  ["t", Position.Top],
  ["r", Position.Right],
  ["b", Position.Bottom],
  ["l", Position.Left],
] as const;

/** Four connection points. Always mounted so a drag can end on any side; drawn as dots only when `show`. */
export function Handles({ show }: { show: boolean }) {
  const tool = useContext(ToolContext);
  return (
    <>
      {/* With the connector tool the whole card is a grab area; Board maps "body" to the side facing the other card.
          Always mounted (React Flow measures handles once), live only in connector mode. */}
      <Handle id="body" type="source" position={Position.Top} className={tool === "connector" ? "hdl-body is-on" : "hdl-body"} />
      {SIDES.map(([id, position]) => (
        <Handle key={id} id={id} type="source" position={position} className={show ? "hdl hdl-on" : "hdl"} />
      ))}
    </>
  );
}
