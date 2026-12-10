#!/bin/sh
# Copies the reference images used by the demo board into public/demo/ (gitignored).
# Missing files are skipped; the board falls back to gray boxes.
set -u
root="$(cd "$(dirname "$0")/.." && pwd)"
src="$root/design/m1/assets"
dst="$root/public/demo"
mkdir -p "$dst"
for f in vid-vertical.jpg vid-horizontal.jpg image.jpg psd.png link.jpg inbox.jpg t-firework.jpg t-focus.jpg; do
  if [ -f "$src/$f" ]; then cp "$src/$f" "$dst/$f"; else echo "skipped (not found): $f"; fi
done
echo "demo assets: $(ls "$dst" | wc -l | tr -d ' ') files in public/demo"
