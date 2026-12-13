// Page geometry shared by engines (to draw) and the UI (to preview). Visual space: the page
// as displayed, origin bottom-left, y up, in points.

/** 3×3 position grid: "tl" … "br". Returns the visual centre point for an item w×h. */
export function gridPoint(pos: string, vw: number, vh: number, w: number, h: number, margin: number) {
  const col = pos[1] === 'l' ? 0 : pos[1] === 'r' ? 2 : 1;
  const row = pos[0] === 't' ? 0 : pos[0] === 'b' ? 2 : 1;
  const cx = col === 0 ? margin + w / 2 : col === 2 ? vw - margin - w / 2 : vw / 2;
  const cy = row === 0 ? vh - margin - h / 2 : row === 2 ? margin + h / 2 : vh / 2;
  return { cx, cy };
}

/** Centres for a tiled watermark: staggered rows covering the whole page. */
export function tileCentres(w: number, h: number, vw: number, vh: number) {
  const stepX = Math.max(w, h) * 1.6;
  const stepY = Math.max(w, h) * 1.1;
  const out: { cx: number; cy: number }[] = [];
  for (let y = stepY / 2, row = 0; y < vh + stepY; y += stepY, row++)
    for (let x = (row % 2 ? stepX / 2 : 0) + stepX / 4; x < vw + stepX; x += stepX) out.push({ cx: x, cy: y });
  return out;
}
