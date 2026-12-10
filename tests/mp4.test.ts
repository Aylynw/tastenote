import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readVideoInfo } from "../src/video/mp4";

type Read = (offset: number, length: number) => Promise<Uint8Array>;
const bytes = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/video/${name}`, import.meta.url))));
const readOf = (b: Uint8Array): Read => async (o, l) => b.slice(o, o + l);
const infoOf = (b: Uint8Array) => readVideoInfo(readOf(b), b.length);
const info = (name: string) => infoOf(bytes(name));

describe("readVideoInfo", () => {
  it("30fps, moov at end", async () => {
    const v = await info("30fps.mp4");
    expect(v).toMatchObject({ frames: 30, fps: 30, variable: false });
    expect(v!.duration).toBeCloseTo(1, 2);
  });
  it("60fps mov", async () => expect(await info("60fps.mov")).toMatchObject({ frames: 60, fps: 60, variable: false }));
  it("faststart", async () => expect((await info("faststart.mp4"))?.frames).toBe(30));
  it("variable frame rate is flagged, fps is the average", async () => {
    const v = await info("vfr.mp4");
    expect(v?.frames).toBe(45);
    expect(v?.variable).toBe(true);
    expect(v!.fps).toBeCloseTo(v!.frames / v!.duration, 5);
  });
  it("unknown container → null", async () =>
    expect(await readVideoInfo(readOf(new TextEncoder().encode("\x1aE\xdf\xa3webm")), 9)).toBeNull());
  it("truncated → null", async () => expect(await infoOf(bytes("30fps.mp4").slice(0, 200))).toBeNull());
  it("reads only box headers and moov, never the mdat payload", async () => {
    const b = bytes("30fps.mp4");
    const dv = new DataView(b.buffer);
    let mdat: [number, number] | null = null;
    for (let o = 0; o < b.length; ) {
      const size = dv.getUint32(o);
      if (String.fromCharCode(...b.slice(o + 4, o + 8)) === "mdat") mdat = [o + 8, o + size];
      o += size;
    }
    expect(mdat).not.toBeNull();
    const calls: [number, number][] = [];
    const read: Read = async (o, l) => {
      calls.push([o, l]);
      return b.slice(o, o + l);
    };
    expect(await readVideoInfo(read, b.length)).not.toBeNull();
    for (const [o, l] of calls) expect(o + l <= mdat![0] || o >= mdat![1]).toBe(true);
  });

  it("truncated moov → null", async () => {
    const b = bytes("faststart.mp4");
    expect(await readVideoInfo(readOf(b.slice(0, 500)), 500)).toBeNull();
  });

  describe("synthetic stts", () => {
    const u32 = (...v: number[]) => v.flatMap((x) => [x >>> 24, (x >> 16) & 255, (x >> 8) & 255, x & 255]);
    const box = (t: string, ...body: number[][]) => {
      const d = body.flat();
      return [...u32(d.length + 8), ...[...t].map((c) => c.charCodeAt(0)), ...d];
    };
    const movie = (entries: [number, number][]) => {
      const total = entries.reduce((n, [c, d]) => n + c * d, 0);
      const mdhd = box("mdhd", u32(0, 0, 0, 1000, total), u32(0));
      const hdlr = box("hdlr", u32(0, 0), [..."vide"].map((c) => c.charCodeAt(0)), u32(0, 0, 0), [0]);
      const stts = box("stts", u32(0, entries.length), ...entries.map(([c, d]) => u32(c, d)));
      const mp4 = new Uint8Array([
        ...box("ftyp", [..."isom"].map((c) => c.charCodeAt(0)), u32(0)),
        ...box("moov", box("trak", box("mdia", mdhd, hdlr, box("minf", box("stbl", stts))))),
      ]);
      return infoOf(mp4);
    };
    it("two long segments with different deltas are variable", async () =>
      expect(await movie([[30, 33], [15, 66]])).toMatchObject({ frames: 45, variable: true }));
    it("a lone different last frame stays fixed", async () =>
      expect(await movie([[30, 33], [1, 66]])).toMatchObject({ frames: 31, variable: false }));
  });
});
