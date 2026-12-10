import type { InboxItem } from "./types";

/** A drag out of the Inbox widget: the item grabbed at pointerdown and where the pointer is now. */
export type InboxDrag = { item: InboxItem; x: number; y: number } | null;
export type InboxDragAction =
  | { type: "down"; item: InboxItem; x: number; y: number }
  | { type: "move"; x: number; y: number }
  | { type: "cancel" };

/** The grabbed item stays the same for the whole drag, whatever the widget shows meanwhile. */
export function inboxDrag(s: InboxDrag, a: InboxDragAction): InboxDrag {
  switch (a.type) {
    case "down":
      return { item: a.item, x: a.x, y: a.y };
    case "move":
      return s && { item: s.item, x: a.x, y: a.y };
    case "cancel":
      return null;
  }
}
