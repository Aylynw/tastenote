export type VideoInfo = { frames: number; fps: number; duration: number; variable: boolean };
type Read = (offset: number, length: number) => Promise<Uint8Array>;
type Box = { type: string; start: number; end: number; body: number };

const MAX_MOOV = 64 * 1024 * 1024;
const fourcc = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/** Boxes between `from` and `to` in an in-memory buffer; stops at the first malformed header. */
function children(b: Uint8Array, from: number, to: number): Box[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    let size = dv.getUint32(o);
    let body = o + 8;
    if (size === 1) {
      if (o + 16 > to) break;
      size = Number(dv.getBigUint64(o + 8));
      body = o + 16;
    } else if (size === 0) size = to - o;
    if (size < body - o || o + size > to) break;
    out.push({ type: fourcc(b, o + 4), start: o, end: o + size, body });
    o += size;
  }
  return out;
}

const find = (b: Uint8Array, parent: Box, type: string) => children(b, parent.body, parent.end).find((c) => c.type === type);

/** Frame count, fps and duration of an MP4/MOV, reading only box headers and `moov`. null if anything is off. */
export async function readVideoInfo(read: Read, size: number): Promise<VideoInfo | null> {
  try {
    let moov: Uint8Array | null = null;
    for (let o = 0; o + 8 <= size; ) {
      const h = await read(o, 8);
      if (h.length < 8) return null;
      const dv = new DataView(h.buffer, h.byteOffset, 8);
      let len = dv.getUint32(0);
      let head = 8;
      if (len === 1) {
        const ext = await read(o + 8, 8);
        if (ext.length < 8) return null;
        len = Number(new DataView(ext.buffer, ext.byteOffset, 8).getBigUint64(0));
        head = 16;
      } else if (len === 0) len = size - o;
      if (len < head || o + len > size) return null;
      if (fourcc(h, 4) === "moov") {
        if (len > MAX_MOOV) return null;
        moov = await read(o, len);
        if (moov.length !== len) return null;
        break;
      }
      o += len;
    }
    if (!moov) return null;
    return parseMoov(moov);
  } catch {
    return null;
  }
}

function parseMoov(b: Uint8Array): VideoInfo | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const root = children(b, 0, b.length)[0];
  if (!root || root.type !== "moov") return null;
  for (const trak of children(b, root.body, root.end).filter((c) => c.type === "trak")) {
    const mdia = find(b, trak, "mdia");
    const hdlr = mdia && find(b, mdia, "hdlr");
    if (!mdia || !hdlr || hdlr.body + 12 > hdlr.end || fourcc(b, hdlr.body + 8) !== "vide") continue;
    const mdhd = find(b, mdia, "mdhd");
    const minf = find(b, mdia, "minf");
    const stbl = minf && find(b, minf, "stbl");
    const stts = stbl && find(b, stbl, "stts");
    if (!mdhd || !stts) return null;

    const v1 = b[mdhd.body] === 1;
    if (mdhd.body + (v1 ? 32 : 20) > mdhd.end) return null;
    const timescale = dv.getUint32(mdhd.body + (v1 ? 20 : 12));
    const dur = v1 ? Number(dv.getBigUint64(mdhd.body + 24)) : dv.getUint32(mdhd.body + 16);
    if (!timescale || !dur) return null;

    const n = dv.getUint32(stts.body + 4);
    if (stts.body + 8 + n * 8 > stts.end) return null;
    let frames = 0;
    const deltas = new Set<number>();
    for (let i = 0; i < n; i++) {
      const count = dv.getUint32(stts.body + 8 + i * 8);
      frames += count;
      // A lone odd last frame is how encoders pad the end; it does not make the rate variable.
      if (i < n - 1 || count > 1) deltas.add(dv.getUint32(stts.body + 12 + i * 8));
    }
    if (!frames) return null;
    const duration = dur / timescale;
    return { frames, fps: frames / duration, duration, variable: deltas.size > 1 };
  }
  return null;
}
