import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { type InspectorView, mediaFacts } from "./inspector";
import { dropTypedBreak, isComposingKey, reasonEnter } from "./uiState";
import { ReasonQueue, type QueueProps } from "./ReasonQueue";
import { SlideThumb } from "./SlideThumb";
import { StyleControls } from "./StyleControls";
import type { StylePatch } from "./model/edit";

export type RightPanelProps = {
  view: InspectorView;
  onVerdict: (v: "like" | "dislike") => void;
  onReason: (id: string, text: string) => void;
  /** Set while the Without a reason mode is on; it replaces the Inspector. */
  queue?: QueueProps | null;
  onEnterQueue?: () => void;
  /** Changes a memo, text, shape or pen stroke's color, line or size. */
  onStyle: (id: string, patch: StylePatch) => void;
};

/** The reason field: Enter is a newline, Esc leaves the field, height follows the text. `onEnter` replaces Enter (the queue), IME-safe in WebKit. */
export function ReasonField({ value, onChange, autoFocus, onEnter }: { value: string; onChange: (text: string) => void; autoFocus?: boolean; onEnter?: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Enter is counted, and `onEnter` runs after the render that holds the committed text.
  const [enters, setEnters] = useState(0);
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;
  useEffect(() => {
    if (enters > 0) onEnterRef.current?.();
  }, [enters]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="reason"
      rows={1}
      value={value}
      placeholder="Why? One line is enough."
      aria-labelledby="insp-why"
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        const native = { isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode };
        if (onEnter) {
          const act = reasonEnter({ key: e.key, shiftKey: e.shiftKey, ...native });
          if (act === "submit") {
            e.preventDefault();
            setEnters((n) => n + 1);
            return;
          }
          if (act === "late") {
            // The syllable is committed and WebKit still types the break: let it land, take it out, then move on.
            const el = e.currentTarget;
            setTimeout(() => {
              const text = dropTypedBreak(el.value, el.selectionStart ?? el.value.length);
              if (text !== el.value) onChangeRef.current(text);
              setEnters((n) => n + 1);
            }, 0);
            return;
          }
        }
        if (isComposingKey(native)) return;
        if (e.key === "Escape") e.currentTarget.blur();
      }}
    />
  );
}

/** The Like / Dislike segmented control; `verdict` lights one side (or neither). */
export function VerdictControl({ verdict, onVerdict }: { verdict: "like" | "dislike" | null | undefined; onVerdict: (v: "like" | "dislike") => void }) {
  return (
    <div className="verdict">
      <SlideThumb selector=".v.is-on" tone={verdict ?? undefined} />
      <button type="button" className={verdict === "like" ? "v v-like is-on" : "v v-like"} title="Like" aria-pressed={verdict === "like"} onClick={() => onVerdict("like")}>
        <Icon name="like" />
        <span>Like</span>
      </button>
      <button type="button" className={verdict === "dislike" ? "v v-dislike is-on" : "v v-dislike"} title="Dislike" aria-pressed={verdict === "dislike"} onClick={() => onVerdict("dislike")}>
        <Icon name="dislike" />
        <span>Dislike</span>
      </button>
    </div>
  );
}

export function RightPanel({ view, onVerdict, onReason, queue, onEnterQueue, onStyle }: RightPanelProps) {
  if (queue) return <ReasonQueue {...queue} />;
  if (view.kind === "summary") {
    return (
      <aside className="right">
        <div className="insp-kicker">Board</div>
        {view.withoutReason > 0 && onEnterQueue ? (
          <>
            <dl className="facts">
              <dt>Cards</dt>
              <dd>{view.cards}</dd>
            </dl>
            <button type="button" className="sum-btn" aria-label={`Without a reason: ${view.withoutReason}. Start`} onClick={onEnterQueue}>
              <span>Without a reason</span>
              <span>{view.withoutReason}</span>
              <Icon name="caretR" />
            </button>
          </>
        ) : (
          <dl className="facts">
            <dt>Cards</dt>
            <dd>{view.cards}</dd>
            <dt>Without a reason</dt>
            <dd>{view.withoutReason}</dd>
          </dl>
        )}
      </aside>
    );
  }
  if (view.kind === "many") {
    return (
      <aside className="right">
        <div className="insp-kicker">{view.ids.length} selected</div>
        {view.verdict === "mixed" && <span className="insp-mixed">Mixed</span>}
        {!view.noCards && <VerdictControl verdict={view.verdict === "mixed" ? null : view.verdict} onVerdict={onVerdict} />}
      </aside>
    );
  }
  if (view.kind === "item") {
    return (
      <aside className="right">
        <div className="insp-kicker">Selected · {view.type}</div>
        {/* A memo or comment shows its whole text here (up to eight lines); the canvas may cut it. */}
        <div className={view.node?.type === "memo" || view.type === "Comment" ? "insp-name is-text" : "insp-name"}>{view.label}</div>
        {view.node && <StyleControls node={view.node} onStyle={onStyle} />}
      </aside>
    );
  }
  const d = view.node.data;
  const facts = mediaFacts(d);
  return (
    <aside className="right">
      <div className="insp-kicker">Selected · {d.kind}</div>
      {d.src && !d.copying && (
        <div className="insp-thumb">
          <img src={d.src} alt="" />
        </div>
      )}
      <div className="insp-name">{d.name}</div>
      {/* A card still being copied takes no verdict or reason. */}
      {!d.copying && (
        <>
          <VerdictControl verdict={d.verdict} onVerdict={onVerdict} />
          <span className="insp-label" id="insp-why">Why</span>
          <ReasonField key={view.node.id} value={d.reason ?? ""} onChange={(t) => onReason(view.node.id, t)} />
        </>
      )}
      {d.source && (
        <>
          <span className="insp-label">Source</span>
          <div className="src">
            <Icon name="link" />
            <span>{d.source}</span>
          </div>
        </>
      )}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </aside>
  );
}
