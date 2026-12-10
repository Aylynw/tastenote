import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const MAX_BYTES = 300 * 1024;
const QUALITIES = [70, 55, 40, 28, 18, 10];

/**
 * Downscale an image to a JPEG with a long side of at most 768px and at most 300KB (macOS `sips`).
 * Returns null when sips cannot read the file or no quality fits. `absPath` must already be validated.
 * Temp files live in a private os.tmpdir() folder that is always removed.
 */
export async function previewJpeg(absPath: string): Promise<Buffer | null> {
  const dir = await fs.mkdtemp(join(tmpdir(), "tastenote-mcp-img-"));
  try {
    const out = join(dir, "out.jpg");
    let last: Buffer | null = null;
    for (const q of QUALITIES) {
      try {
        await run("sips", ["-Z", "768", "-s", "format", "jpeg", "-s", "formatOptions", String(q), absPath, "--out", out], { timeout: 20_000 });
      } catch {
        return null;
      }
      try {
        last = await fs.readFile(out); // sips can exit 0 without writing (empty or malformed input)
      } catch {
        return null;
      }
      if (last.length <= MAX_BYTES) return last;
    }
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
