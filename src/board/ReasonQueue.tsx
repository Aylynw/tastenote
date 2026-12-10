import { useRef } from "react";
import type { Node } from "@xyflow/react";
import { ReasonField, VerdictControl } from "./RightPanel";
import type { MediaData } from "./types";
import { isComposingKey } from "./uiState";

export type QueueProps = {
  index: number;
  total: number;
  node: Node<MediaData> | null;
  onVerdict(v: "like" | "dislike"): void;
  onReason(text: string): void;
  onNext(): void;
  onSkip(): void;
  onDone(): void;
};

/** Without a reason: the cards that still lack a reason, one at a time. Enter saves and moves on, Shift+Enter is a newline, Esc is Done. */
export function ReasonQueue({ index, total, node, onVerdict, onReason, onNext, onSkip, onDone }: QueueProps) {
  const ref = useRef<HTMLElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !isComposingKey({ isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) onDone();
  };
  // A verdict press hands focus back to the reason field.
  const verdict = (v: "like" | "dislike") => {
    onVerdict(v);
    ref.current?.querySelector("textarea")?.focus();
  };
  if (!node) {
    return (
      <aside className="right" ref={ref} onKeyDown={onKeyDown}>
        <div className="insp-kicker">Without a reason</div>
        <div className="insp-name queue-empty" role="status" aria-live="polite">All cards have a reason.</div>
        <button type="button" className="queue-btn" autoFocus onClick={onDone}>
          Done
        </button>
      </aside>
    );
  }
  const d = node.data;
  return (
    <aside className="right" ref={ref} onKeyDown={onKeyDown}>
      <div className="queue-head">
        <div className="insp-kicker">Without a reason</div>
        <div className="insp-kicker queue-count" role="status" aria-live="polite">{`${index} of ${total}`}</div>
      </div>
      {d.src && !d.copying && (
        <div className="insp-thumb">
          <img src={d.src} alt="" />
        </div>
      )}
      <div className="insp-name">{d.name}</div>
      <VerdictControl verdict={d.verdict} onVerdict={verdict} />
      <span className="insp-label" id="insp-why">Why</span>
      <ReasonField key={node.id} autoFocus value={d.reason ?? ""} onChange={onReason} onEnter={onNext} />
      <div className="insp-hint">Enter saves and shows the next card.</div>
      <div className="queue-actions">
        <button type="button" className="queue-btn" onClick={onSkip}>
          Skip
        </button>
        <button type="button" className="queue-btn" onClick={onDone}>
          Done
        </button>
      </div>
    </aside>
  );
}
