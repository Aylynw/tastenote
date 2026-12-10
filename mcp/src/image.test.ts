import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { previewJpeg } from "./image.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(join(tmpdir(), "tastenote-img-test-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const leftovers = () => fs.readdirSync(tmpdir()).filter((n) => n.startsWith("tastenote-mcp-img-"));

/** 4000x3000 noisy PNG: a raw RGB buffer of random bytes converted via a PPM-free route (sips reads BMP). */
function bigNoisyPng(path: string) {
  const w = 4000, h = 3000;
  const row = w * 3;
  const header = Buffer.alloc(54);
  header.write("BM");
  header.writeUInt32LE(54 + row * h, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(w, 18);
  header.writeInt32LE(h, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(row * h, 34);
  const pix = Buffer.alloc(row * h);
  let x = 123456789;
  for (let i = 0; i < pix.length; i++) {
    x = (x * 1664525 + 1013904223) >>> 0;
    pix[i] = x >>> 24;
  }
  const bmp = join(dir, "big.bmp");
  fs.writeFileSync(bmp, Buffer.concat([header, pix]));
  execFileSync("sips", ["-s", "format", "png", bmp, "--out", path], { stdio: "ignore" });
}

describe.skipIf(process.platform !== "darwin")("previewJpeg (needs macOS sips)", () => {
  it("shrinks a 4000x3000 PNG to a JPEG <= 768px and <= 300KB without leftovers", async () => {
    const src = join(dir, "big.png");
    bigNoisyPng(src);
    const before = leftovers().length;
    const buf = await previewJpeg(src);
    expect(buf).not.toBeNull();
    expect(buf!.length).toBeLessThanOrEqual(300 * 1024);
    expect([...buf!.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const out = join(dir, "check.jpg");
    fs.writeFileSync(out, buf!);
    const info = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", out]).toString();
    const w = Number(/pixelWidth: (\d+)/.exec(info)![1]);
    const h = Number(/pixelHeight: (\d+)/.exec(info)![1]);
    expect(Math.max(w, h)).toBeLessThanOrEqual(768);
    expect(leftovers().length).toBe(before);
    console.log(`image: ${w}x${h}, ${buf!.length} bytes`);
  });

  it("returns null for a 0-byte png (sips exits 0 without output) and cleans up", async () => {
    const empty = join(dir, "empty.png");
    fs.writeFileSync(empty, "");
    const before = leftovers().length;
    expect(await previewJpeg(empty)).toBeNull();
    expect(leftovers().length).toBe(before);
  });

  it("returns null for a file sips cannot read and still cleans up", async () => {
    const bad = join(dir, "bad.png");
    fs.writeFileSync(bad, "not an image");
    const before = leftovers().length;
    expect(await previewJpeg(bad)).toBeNull();
    expect(leftovers().length).toBe(before);
  });
});
