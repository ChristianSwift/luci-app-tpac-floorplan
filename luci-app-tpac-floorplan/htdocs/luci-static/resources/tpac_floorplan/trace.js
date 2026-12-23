import { check, uid, round, clamp, length } from './project.js';

import { diagonals } from './diagonal.js';

// All vector and raster detections are uncommitted until explicitly accepted.
export function trace(data, w, h, options = {}) {
  check(
    Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w * h <= 4000000 && data.length === 4 * w * h
  );
  const scale = Math.max(w, h),
    min = Math.max(10, Math.round(scale * (options.minLength || 0.055)));
  const join = Math.max(1, Math.round(scale * 0.0035)),
    gap = Math.max(2, Math.round(scale * 0.014));
  const dark = new Uint8Array(w * h),
    limit = clamp(options.threshold ?? 145, 5, 250);
  const color = options.color;
  for (let i = 0; i < dark.length; i++) {
    const k = i * 4,
      a = data[k + 3] / 255;
    const brightness = (data[k] * 0.299 + data[k + 1] * 0.587 + data[k + 2] * 0.114) * a + 255 * (1 - a);
    dark[i] = color
      ? +(a > 0.5 && Math.hypot(data[k] - color[0], data[k + 1] - color[1], data[k + 2] - color[2]) < 45)
      : +(options.invert ? brightness >= 255 - limit : brightness <= limit);
  }
  function runs(vertical) {
    const rows = vertical ? w : h,
      cols = vertical ? h : w,
      segments = [];
    let open = [];
    for (let y = 0; y < rows; y++) {
      open = open.filter((s) => s.end + gap >= y);
      let first = -1,
        last = -1,
        solid = 0;
      for (let x = 0; x <= cols; x++) {
        if (x < cols && dark[vertical ? x * w + y : y * w + x]) {
          if (first === -1) first = x;
          last = x;
          solid++;
          continue;
        }
        if (first === -1 || (x < cols && x - last <= join)) continue;
        const size = last - first + 1;
        if (size >= min && solid / size > 0.7) {
          const row = open.find(
            (s) =>
              s.end < y &&
              s.start + gap * 2 >= y &&
              Math.min(last, s.b) - Math.max(first, s.a) > 0.72 * Math.max(size, s.b - s.a)
          );
          if (row) {
            row.end = y;
            row.weight++;
            row.a += (first - row.a) / row.weight;
            row.b += (last - row.b) / row.weight;
          } else if (segments.length < 4000) {
            const line = { a: first, b: last, start: y, end: y, weight: 1 };
            open.push(line);
            segments.push(line);
          }
        }
        first = last = -1;
        solid = 0;
      }
    }
    return segments
      .filter((s) => s.b - s.a >= min * 0.97)
      .map((s) => {
        const mid = (s.start + s.end) / 2;
        return {
          a: vertical ? [mid, s.a] : [s.a, mid],
          b: vertical ? [mid, s.b] : [s.b, mid],
          confidence: round(
            clamp(0.28 + Math.sqrt((s.b - s.a) / scale) * 0.66 + Math.min(0.25, (s.weight - 1) * 0.07), 0.05, 0.98),
            2
          )
        };
      });
  }
  const vectors = (color ? [] : options.lines || [])
    .slice(0, 6000)
    .filter(
      (s) => length(s.a, s.b) >= min && [s.a, s.b].every((q) => q[0] >= 0 && q[1] >= 0 && q[0] <= w && q[1] <= h)
    );
  const slopes = options.diagonal === false ? [] : diagonals(dark, w, h, min, gap);
  const proposed = [...vectors.map((s) => ({ ...s, confidence: 0.93 })), ...runs(false), ...runs(true), ...slopes];
  const compact = [];
  for (const line of proposed.sort((a, b) => b.confidence - a.confidence)) {
    if (compact.length >= 2000) break;
    const match = compact.find(
      (s) =>
        (length(s.a, line.a) <= gap && length(s.b, line.b) <= gap) ||
        (length(s.a, line.b) <= gap && length(s.b, line.a) <= gap)
    );
    if (!match) compact.push(line);
    else if (match.confidence >= 0.9 && line.confidence >= 0.9) {
      const [a, b] = length(match.a, line.a) <= gap ? [line.a, line.b] : [line.b, line.a];
      match.a = match.a.map((v, i) => (v + a[i]) / 2);
      match.b = match.b.map((v, i) => (v + b[i]) / 2);
    }
  }
  const toWorld = (pt) => [(pt[0] * options.width) / w, (pt[1] * options.depth) / h];
  return compact.map((s) => ({
    id: uid(),
    a: toWorld(s.a),
    b: toWorld(s.b),
    material: color && Number.isInteger(options.material) ? options.material : 11,
    source: color ? 'legend' : 'draft',
    confidence: s.confidence
  }));
}

export async function traceImage(blob, f, options) {
  if (typeof OffscreenCanvas === 'undefined') throw Error('This browser does not support wall tracing');
  const bitmap = await createImageBitmap(blob);
  try {
    const factor = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * factor)),
      h = Math.max(1, Math.round(bitmap.height * factor));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    const scale = (q) => [(q[0] * w) / bitmap.width, (q[1] * h) / bitmap.height];
    const lines = options.lines?.map((v) => ({ a: scale(v.a), b: scale(v.b) }));
    return trace(ctx.getImageData(0, 0, w, h).data, w, h, { ...options, width: f.width, depth: f.depth, lines });
  } finally {
    bitmap.close();
  }
}
