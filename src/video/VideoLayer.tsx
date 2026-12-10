import { useContext, useEffect, useRef } from "react";
import { PlaybackContext, shownTime } from "./PlaybackContext";

type Props = {
  id: string;
  play: string;
  poster: string;
  /** Called with the mediaTime and duration of every frame the video puts on screen. */
  onTime(t: number, duration: number): void;
};

/** The card's original video, laid over its picture at the same size. */
export function VideoLayer({ id, play, poster, onTime }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const { register } = useContext(PlaybackContext);
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  useEffect(() => {
    register(id, ref.current);
    return () => register(id, null);
  }, [id, register]);

  // The frame number comes from the frame actually shown (same method as the M0 spike).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let handle = 0;
    const onFrame: VideoFrameRequestCallback = (_now, meta) => {
      shownTime.set(el, meta.mediaTime);
      onTimeRef.current(meta.mediaTime, el.duration);
      handle = el.requestVideoFrameCallback(onFrame);
    };
    handle = el.requestVideoFrameCallback(onFrame);
    return () => el.cancelVideoFrameCallback(handle);
  }, [play]);

  return <video ref={ref} className="video-layer" src={play} poster={poster || undefined} muted playsInline preload="metadata" />;
}

type ScrubProps = { id: string; progress: number };

/** Thin timeline under a selected video card; pressing pauses and every move seeks. */
export function Scrub({ id, progress }: ScrubProps) {
  const { scrub } = useContext(PlaybackContext);
  const seek = (el: HTMLElement, clientX: number) => {
    const r = el.getBoundingClientRect();
    scrub(id, r.width > 0 ? (clientX - r.left) / r.width : 0);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    seek(el, e.clientX);
    const move = (ev: PointerEvent) => seek(el, ev.clientX);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const pct = `${Math.min(1, Math.max(0, progress)) * 100}%`;
  return (
    <div className="scrub nodrag nopan" onPointerDown={onPointerDown}>
      <div className="scrub-track">
        <div className="scrub-fill" style={{ width: pct }} />
      </div>
    </div>
  );
}
