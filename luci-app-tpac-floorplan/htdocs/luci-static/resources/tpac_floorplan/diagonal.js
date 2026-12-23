// Two bounded slope/intercept accumulators, using the centre of narrow
// ink runs instead of counting both edges of a thick stroke as separate walls.
// Fit each continuous part independently so a doorway can interrupt a line.
export function diagonals(ink, w, h, min, gap) {
  const scale = Math.max(w, h),
    bin = Math.max(2, scale / 500);
  const tolerance = bin * 0.85;
  const result = [];
  function scan(vertical) {
    const cols = vertical ? h : w,
      rows = vertical ? w : h;
    const points = [];
    for (let x = 0; x < cols; x++) {
      let start = -1;
      for (let y = 0; y <= rows; y++) {
        if (y < rows && ink[vertical ? x * w + y : y * w + x]) {
          if (start < 0) start = y;
        } else if (start >= 0) {
          if (y - start <= Math.max(6, gap * 1.6)) points.push([x, (y + start - 1) / 2]);
          start = -1;
          // A stippled or textured image is not a reliable line drawing.
          if (points.length > 40000) return;
        }
      }
    }
    if (points.length < min * 0.7) return;
    const bins = new Uint16Array(Math.ceil((4 * scale) / bin) + 8);
    const candidates = [];
    // Across one minimum-length segment, quantization contributes at most
    // half a bin. The cap bounds CPU and memory for high-resolution scans.
    const steps = Math.max(70, Math.min(240, Math.ceil(scale / (bin * 2))));
    for (let i = -steps; i <= steps; i++) {
      const slope = i / steps;
      if (Math.abs(slope) < 0.11) continue;
      bins.fill(0);
      for (const [x, y] of points) bins[Math.round((y - slope * x + 2 * scale) / bin)]++;
      for (let k = 1; k < bins.length - 1; k++)
        if (bins[k] >= min * 0.38 && bins[k] >= bins[k - 1] && bins[k] > bins[k + 1]) {
          candidates.push({ slope, offset: bin * k - 2 * scale, votes: bins[k] });
        }
    }
    const fitted = [];
    for (const { slope, offset } of candidates.sort((a, b) => b.votes - a.votes).slice(0, 140)) {
      const group = [];
      function finish() {
        if (group.length < min * 0.58) return;
        const x0 = group[0][0],
          x1 = group.at(-1)[0],
          length = x1 - x0;
        if (length < min * 0.68 || group.length < 0.79 * length) return;
        let xx = 0,
          xy = 0,
          sx = 0,
          sy = 0;
        for (const [x, y] of group) {
          sx += x;
          sy += y;
          xx += x * x;
          xy += x * y;
        }
        const n = group.length,
          m = (n * xy - sx * sy) / (n * xx - sx * sx);
        const c = (sy - m * sx) / n;
        if (!(Math.abs(m) >= 0.1 && Math.abs(m) < 1.025 && length * Math.hypot(1, m) >= min)) return;
        const err = Math.sqrt(group.reduce((s, [x, y]) => s + (y - m * x - c) ** 2, 0) / n);
        if (err > Math.max(0.68, bin * 0.34)) return;
        fitted.push({ x0, x1, m, c, err });
      }
      for (const [x, y] of points) {
        const delta = Math.abs(y - slope * x - offset);
        if (delta > tolerance) continue;
        const last = group.at(-1);
        if (last && x === last[0]) {
          if (delta < Math.abs(last[1] - slope * x - offset)) group[group.length - 1] = [x, y];
          continue;
        }
        if (last && x - last[0] > Math.max(2, Math.round(gap * 0.32))) {
          finish();
          group.length = 0;
        }
        group.push([x, y]);
      }
      finish();
    }
    const keep = [];
    for (const s of fitted.sort((a, b) => b.x1 - b.x0 - a.x1 + a.x0)) {
      if (keep.length === 200) break;
      const duplicate = keep.some((v) => {
        const left = Math.max(s.x0, v.x0),
          right = Math.min(s.x1, v.x1);
        return (
          right - left > (s.x1 - s.x0) * 0.55 &&
          [left, right].every((x) => Math.abs((s.m - v.m) * x + s.c - v.c) < gap * 0.75)
        );
      });
      if (duplicate) continue;
      keep.push(s);
      const xy = (x) => {
        const y = Math.max(0, Math.min(rows - 1, s.m * x + s.c));
        return vertical ? [y, x] : [x, y];
      };
      result.push({
        a: xy(s.x0),
        b: xy(s.x1),
        confidence: +Math.min(0.86, 0.48 + (0.64 * (s.x1 - s.x0)) / scale - 0.08 * s.err).toFixed(2)
      });
    }
  }
  scan(false);
  scan(true);
  return result;
}
