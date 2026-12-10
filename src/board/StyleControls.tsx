import type { StylePatch } from "./model/edit";
import { SlideThumb } from "./SlideThumb";
import { INK_COLORS, MEMO_COLORS, STROKE_WIDTHS, TEXT_SIZES, type BoardNode } from "./types";

const title = (s: string) => s[0].toUpperCase() + s.slice(1);

/** One row of color dots; a ring slides to the chosen one. */
function Colors<T extends string>({ label, values, value, dot, onPick }: { label: string; values: T[]; value: T; dot: (v: T) => string; onPick: (v: T) => void }) {
  return (
    <>
      <span className="insp-label">{label}</span>
      <div className="style-row" role="radiogroup" aria-label={label}>
        <SlideThumb selector="button.on" />
        {values.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} aria-label={title(v)} title={title(v)} className={v === value ? "on" : undefined} onClick={() => onPick(v)}>
            <span className={`dot ${dot(v)}`} />
          </button>
        ))}
      </div>
    </>
  );
}

/** A segmented choice; the fill slides to the chosen segment. */
function Segments<T extends string>({ label, values, value, show, onPick }: { label: string; values: T[]; value: T; show: (v: T) => React.ReactNode; onPick: (v: T) => void }) {
  return (
    <>
      <span className="insp-label">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        <SlideThumb selector="button.on" />
        {values.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} aria-label={title(v)} title={title(v)} className={v === value ? "on" : undefined} onClick={() => onPick(v)}>
            {show(v)}
          </button>
        ))}
      </div>
    </>
  );
}

const LINE_PX = { thin: 1, medium: 2, thick: 4 } as const;
const SIZE_LABEL = { small: "S", medium: "M", large: "L" } as const;

/** Inspector rows for a memo, text, shape or pen stroke. */
export function StyleControls({ node, onStyle }: { node: BoardNode; onStyle: (id: string, patch: StylePatch) => void }) {
  const set = (patch: StylePatch) => onStyle(node.id, patch);
  if (node.type === "memo" && !node.data.look) {
    return <Colors label="Color" values={MEMO_COLORS} value={node.data.color ?? "blue"} dot={(c) => `c-${c}`} onPick={(color) => set({ color })} />;
  }
  if (node.type !== "memo" && node.type !== "ink") return null;
  const d = node.data;
  const isText = node.type === "memo" && node.data.look === "text";
  return (
    <>
      <Colors label="Color" values={INK_COLORS} value={d.ink ?? "white"} dot={(c) => `ink-${c}`} onPick={(ink) => set({ ink })} />
      {isText ? (
        <Segments label="Size" values={TEXT_SIZES} value={node.type === "memo" ? (node.data.size ?? "medium") : "medium"} show={(v) => SIZE_LABEL[v]} onPick={(size) => set({ size })} />
      ) : (
        <Segments label="Stroke" values={STROKE_WIDTHS} value={d.width ?? "medium"} show={(v) => <span className="line" style={{ height: LINE_PX[v] }} />} onPick={(width) => set({ width })} />
      )}
    </>
  );
}
