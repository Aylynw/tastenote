import type { FitViewOptions } from "@xyflow/react";

type Padding = NonNullable<FitViewOptions["padding"]>;

/** Fit padding that keeps items clear of the floating chrome (top bar, side panels, bottom toolbar), plus `gap` px of air. */
export function chromePadding(gap = 24): Padding {
  const c = document.querySelector("main.canvas")?.getBoundingClientRect();
  if (!c) return 0.2;
  const bottomOf = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().bottom;
  const leftPanel = document.querySelector("aside.left")?.getBoundingClientRect();
  const rightPanel = document.querySelector("aside.right")?.getBoundingClientRect();
  const toolbar = document.querySelector(".toolbar-wrap")?.getBoundingClientRect();
  const top = Math.max(0, (bottomOf("header") ?? c.top) - c.top);
  const left = leftPanel && leftPanel.width > 0 ? Math.max(0, leftPanel.right - c.left) : 0;
  const right = rightPanel && rightPanel.width > 0 ? Math.max(0, c.right - rightPanel.left) : 0;
  const bottom = toolbar ? Math.max(0, c.bottom - toolbar.top) : 0;
  return { top: `${top + gap}px`, left: `${left + gap}px`, right: `${right + gap}px`, bottom: `${bottom + gap}px` };
}
