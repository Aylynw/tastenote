(() => {
  const sels = ['.titlebar', 'aside.left', 'aside.right', '.toolbar', '.zoom', '.ctx', '.board-name',
    '.tb[aria-label="Left panel"]', '.tb[aria-label="Right panel"]', '.tb.lbl', '.tool', '.insp-thumb', '.verdict', '.canvas'];
  const out = {};
  for (const s of sels) {
    const el = document.querySelector(s);
    if (!el) { out[s] = null; continue; }
    const r = el.getBoundingClientRect();
    const f = (n) => Math.round(n * 10) / 10;
    out[s] = { x: f(r.x), y: f(r.y), w: f(r.width), h: f(r.height) };
  }
  return JSON.stringify(out);
})()
