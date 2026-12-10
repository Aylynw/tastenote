import { useContext, useState } from "react";
import { type NodeProps, useReactFlow } from "@xyflow/react";
import { thumbSize } from "../geometry";
import { captionMeta, linkTitle, showsOriginal } from "../inspector";
import { fitAspect } from "../../ingest/place";
import { Icon } from "../icons";
import type { MediaData } from "../types";
import type { Node } from "@xyflow/react";
import { type Corner, resizeMediaFrom } from "../model/edit";
import type { BoardNode } from "../types";
import { Handles, useShowHandles } from "./Handles";
import { PlaybackContext } from "../../video/PlaybackContext";
import { Scrub, VideoLayer } from "../../video/VideoLayer";
import { badgeText, frameOf } from "../../video/playback";

const CORNERS: Corner[] = ["tl", "tr", "bl", "br"];

export function MediaNode({ id, data, selected }: NodeProps<Node<MediaData, "media">>) {
  const [failed, setFailed] = useState(false);
  const { w, h } = thumbSize(data);
  const isLink = data.kind === "Link";
  const copying = !!data.copying;
  // A link without a picture is only its footer line: no grey box above it.
  const bare = isLink && !data.src && !copying;
  const hasScrub = !!selected && !!data.play && !data.missing && !copying;
  const cls = ["card", `kind-${data.kind.toLowerCase()}`, isLink ? "card-link" : "", bare ? "is-bare" : "", copying ? "is-copying" : "", selected ? "is-selected" : "", hasScrub ? "has-scrub" : ""]
    .filter(Boolean)
    .join(" ");
  const showHandles = useShowHandles(selected);
  const { setNodes, getNode, getZoom } = useReactFlow<BoardNode>();
  // Playback: the original video sits over the picture once the card is selected or was played.
  const { playingId, touched, toggle } = useContext(PlaybackContext);
  const [shown, setShown] = useState({ t: 0, duration: 0 });
  const isPlaying = playingId === id;
  const withVideo = !!data.play && !data.missing && !copying && (selected || touched.has(id));
  const frame = data.video ? frameOf(shown.t, data.video.fps, data.video.frames) : 0;
  const progress = data.video ? frame / data.video.frames : shown.duration > 0 ? shown.t / shown.duration : 0;
  const startResize = (e: React.PointerEvent<HTMLSpanElement>, corner: Corner) => {
    const node = getNode(id);
    if (!node || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = { x: node.position.x, y: node.position.y, tw: data.tw };
    const [x0, y0, zoom] = [e.clientX, e.clientY, getZoom()];
    const move = (ev: PointerEvent) => {
      const r = resizeMediaFrom(corner, start, data, { dx: (ev.clientX - x0) / zoom, dy: (ev.clientY - y0) / zoom }, bare);
      // A card resized by hand keeps its shape: it no longer waits to take its media's aspect.
      setNodes((ns) => ns.map((n) => {
        if (n.id !== id || n.type !== "media") return n;
        const { fit: _f, ...d } = n.data;
        return { ...n, position: r.position, data: { ...d, tw: r.tw } };
      }));
    };
    const el = e.currentTarget;
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  // On the first load a new card takes the picture's aspect (fitAspect). The picture's pixel size is
  // the source's only when it is the original; a Video/PSD/AI preview's size is not (useSourcePixels).
  // `px` lives in node data only: toFiles never writes it, so a save sees no change.
  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (!w || !h) return;
    const own = showsOriginal(data);
    if (!data.fit && (!own || (data.px?.w === w && data.px?.h === h))) return;
    setNodes((ns) => ns.map((n) => {
      if (n.id !== id || n.type !== "media") return n;
      const fitted = fitAspect(n, w, h) as typeof n;
      return own ? { ...fitted, data: { ...fitted.data, px: { w, h } } } : fitted;
    }));
  };
  return (
    <div className={cls}>
      <div className="card-body" style={bare ? { width: w } : undefined}>
        {!bare && <div className={data.missing ? "thumb is-missing" : "thumb"} style={{ width: w, height: h, background: failed ? "#2A2A2A" : undefined }}>
          {copying ? <span className="copying-label">Copying</span> : data.missing ? <span className="missing-label">Missing</span> : !failed && <img src={data.src} alt="" draggable={false} onLoad={onLoad} onError={() => setFailed(true)} />}
          {withVideo && data.play && <VideoLayer id={id} play={data.play} poster={data.src} onTime={(t, duration) => setShown({ t, duration })} />}
          {data.video && (
            // The badge is the play button: it shows what a press does (pause while playing), like any player.
            <button
              type="button"
              className={isPlaying ? "fno is-playing nodrag nopan" : "fno nodrag nopan"}
              aria-label={isPlaying ? "Pause" : "Play"}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              disabled={!data.play || !!data.missing || copying}
              onClick={(e) => { e.stopPropagation(); toggle(id); }}
            >
              <i className={isPlaying ? "pause" : "play"} />
              {badgeText(frame, data.video.frames)}
            </button>
          )}
          {!data.video && data.frame && (
            <span className={data.playing ? "fno is-playing" : "fno"}>
              <i className={data.playing ? "pause" : "play"} />
              {data.frame}
            </span>
          )}
        </div>}
        {hasScrub && <Scrub id={id} progress={progress} />}
        <div className="cap" style={isLink ? undefined : { width: w }}>
          <span className="cap-name">{isLink ? linkTitle(data) : data.name}</span>
          <span className="cap-meta">{captionMeta(data)}</span>
        </div>
      </div>
      {/* Own corner handles on the image box: React Flow's node box would include the link footer. */}
      {selected && !copying && (
        <div className={bare ? "resize-box is-bare" : "resize-box"} style={bare ? undefined : { width: w, height: h }}>
          {CORNERS.map((c) => (
            <span key={c} className={`h h-${c} nodrag nopan`} onPointerDown={(e) => startResize(e, c)} />
          ))}
        </div>
      )}
      <Handles show={showHandles} />
      {data.verdict && (
        <span className={`mark mark-${data.verdict}`} title={`${data.verdict === "like" ? "Liked" : "Disliked"}${data.reason?.trim() ? `: ${data.reason.trim()}` : " · no reason yet"}`}>
          <Icon name={data.verdict} />
        </span>
      )}
    </div>
  );
}
