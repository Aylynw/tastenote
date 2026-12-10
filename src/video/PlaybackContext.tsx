import { createContext, useCallback, useMemo, useRef, useState } from "react";
import type { VideoInfo } from "./mp4";
import { frameOf, scrubFrame, timeOf } from "./playback";

export type Playback = {
  /** The one card playing now. */
  playingId: string | null;
  /** Cards played, stepped or scrubbed this session: they keep their video (and its frozen frame) after deselecting. */
  touched: Set<string>;
  /** Play or pause; playing one card pauses any other first. */
  toggle(id: string): void;
  /** Pause whatever plays, keeping the frame on screen. */
  stop(): void;
  /** One frame back or forward (pauses first). */
  step(id: string, dir: 1 | -1): void;
  /** Seek to `ratio` (0..1) of the length: by frame when the frame count is known, else by time. */
  scrub(id: string, ratio: number): void;
  register(id: string, el: HTMLVideoElement | null): void;
};

const noop = () => {};
export const PlaybackContext = createContext<Playback>({
  playingId: null,
  touched: new Set(),
  toggle: noop,
  stop: noop,
  step: noop,
  scrub: noop,
  register: noop,
});

/** mediaTime of the frame each video last put on screen (requestVideoFrameCallback). */
export const shownTime = new WeakMap<HTMLVideoElement, number>();

/** A seek asked for while the video is still seeking waits for `seeked`; only the latest one runs. */
const queued = new WeakMap<HTMLVideoElement, number>();
function seekTo(el: HTMLVideoElement, t: number) {
  if (el.seeking) queued.set(el, t);
  else el.currentTime = t;
}

/** The Board's playback state; `info` gives a card's frame count and fps when known. */
export function usePlayback(info: (id: string) => VideoInfo | undefined): Playback {
  const els = useRef(new Map<string, HTMLVideoElement>());
  // The frame a paused card is on (or seeking to). Steps count from here, so quick key presses
  // never read a frame the video has not shown yet.
  const at = useRef(new Map<string, number>());
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playing = useRef<string | null>(null);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const infoRef = useRef(info);
  infoRef.current = info;

  const touch = useCallback((id: string) => {
    setTouched((s) => (s.has(id) ? s : new Set(s).add(id)));
  }, []);
  const setPlaying = useCallback((id: string | null) => {
    playing.current = id;
    setPlayingId(id);
  }, []);

  const frameNow = (id: string, el: HTMLVideoElement): number | null => {
    const v = infoRef.current(id);
    if (!v) return null;
    return at.current.get(id) ?? frameOf(shownTime.get(el) ?? el.currentTime, v.fps, v.frames);
  };

  const pause = useCallback((id: string) => {
    const el = els.current.get(id);
    if (!el) return;
    el.pause();
    const v = infoRef.current(id);
    if (v) at.current.set(id, frameOf(shownTime.get(el) ?? el.currentTime, v.fps, v.frames));
    if (playing.current === id) setPlaying(null);
  }, [setPlaying]);

  const stop = useCallback(() => {
    if (playing.current) pause(playing.current);
  }, [pause]);

  const toggle = useCallback((id: string) => {
    if (playing.current === id) {
      pause(id);
      return;
    }
    stop();
    const el = els.current.get(id);
    if (!el) return;
    queued.delete(el);
    at.current.delete(id);
    if (el.ended || (el.duration > 0 && el.currentTime >= el.duration)) el.currentTime = 0;
    touch(id);
    setPlaying(id);
    void el.play().catch(() => {
      if (playing.current === id) setPlaying(null);
    });
  }, [pause, stop, touch, setPlaying]);

  const step = useCallback((id: string, dir: 1 | -1) => {
    const el = els.current.get(id);
    const v = infoRef.current(id);
    if (!el || !v) return;
    if (playing.current === id) pause(id);
    const from = frameNow(id, el) ?? 0;
    const to = Math.min(v.frames - 1, Math.max(0, from + dir));
    at.current.set(id, to);
    touch(id);
    seekTo(el, timeOf(to, v.fps));
  }, [pause, touch]);

  const scrub = useCallback((id: string, ratio: number) => {
    const el = els.current.get(id);
    if (!el) return;
    if (playing.current === id) pause(id);
    touch(id);
    const r = Math.min(1, Math.max(0, ratio));
    const v = infoRef.current(id);
    if (v) {
      const to = scrubFrame(r, 1, v.frames);
      at.current.set(id, to);
      seekTo(el, timeOf(to, v.fps));
    } else if (el.duration > 0) {
      seekTo(el, r * el.duration);
    }
  }, [pause, touch]);

  const register = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (!el) {
      els.current.delete(id);
      at.current.delete(id);
      if (playing.current === id) setPlaying(null);
      return;
    }
    els.current.set(id, el);
    el.onseeked = () => {
      const t = queued.get(el);
      if (t === undefined) return;
      queued.delete(el);
      el.currentTime = t;
    };
    el.onended = () => {
      if (playing.current === id) pause(id);
    };
  }, [pause, setPlaying]);

  return useMemo(
    () => ({ playingId, touched, toggle, stop, step, scrub, register }),
    [playingId, touched, toggle, stop, step, scrub, register],
  );
}
