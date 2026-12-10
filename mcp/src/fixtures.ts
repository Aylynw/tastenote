import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A temp References root for tests: board A (rich), board B (broken board.json), hidden and symlink traps. */
export async function makeRoot(): Promise<string> {
  const root = await fs.mkdtemp(join(tmpdir(), "tastenote-mcp-"));
  const a = join(root, "A");
  const b = join(root, "B");
  await fs.mkdir(a);
  await fs.mkdir(b);
  await fs.mkdir(join(root, ".hidden"));
  await fs.writeFile(join(root, ".hidden", "x.png"), "");
  await fs.writeFile(join(root, "notes.txt"), "not a board");
  const media = (id: string, file: string, extra: object = {}) => ({
    id, type: "media", file, position: { x: 0, y: 0 }, tw: 200, ar: 1, ...extra,
  });
  const board = {
    version: 1,
    nodes: [
      { id: "frame-1", type: "frame", position: { x: 0, y: 0 }, data: { title: "Warm" } },
      media("media-1", "sunset.png", { parentId: "frame-1" }),
      media("media-2", "loop.mp4"),
      media("media-3", "plain.jpg"),
      { id: "memo-1", type: "memo", position: { x: 0, y: 0 }, parentId: "frame-1", data: { text: "keep grain", author: "me" } },
      { id: "memo-2", type: "memo", position: { x: 0, y: 0 }, data: { text: "loose idea", author: "me" } },
    ],
    edges: [{ id: "e1", source: "media-1", target: "media-2", sourceHandle: null, targetHandle: null }],
  };
  await fs.writeFile(join(a, "board.json"), JSON.stringify(board));
  for (const f of ["sunset.png", "loop.mp4", "plain.jpg"]) await fs.writeFile(join(a, f), "bytes");
  await fs.writeFile(
    join(a, "sunset.png.md"),
    '---\nkind: "Image"\nverdict: "like"\nsource: "https://example.com/Sunset"\nadded: "2026-12-01"\ntags: [warm]\nreason: |\n  Soft light\n  and grain\n---\nOrange haze note\n',
  );
  await fs.writeFile(join(a, "loop.mp4.md"), '---\nkind: "Video"\nverdict: "dislike"\n---\n');
  await fs.mkdir(join(a, ".thumbs"));
  await fs.writeFile(join(a, ".thumbs", "loop.mp4.png"), "thumb");
  await fs.symlink("/etc/hosts", join(a, "evil.png"));

  await fs.writeFile(join(b, "board.json"), "{ not json");
  await fs.writeFile(join(b, "one.png"), "bytes");
  await fs.writeFile(join(b, "one.png.md"), '---\nverdict: "like"\nreason: "crisp"\n---\n');
  await fs.writeFile(join(b, "link.md"), '---\nkind: "Link"\nsource: "https://x.test"\n---\nA saved link\n');
  return root;
}
