// SI coordinates, local AP azimuth clockwise from drawing north. See docs/antenna.md.
import {
  aligned,
  fitted,
  frame,
  environments,
  materialLoss,
  inside,
  clamp,
  length,
  projectPoint,
  round
} from './project.js';
import { correction, frequency, modelKey, nearest } from './antenna.js';

const EPS = 1e-7;
export const baseSignal = (scene, band, freq, d, power, calibration = {}) => {
  const [n, penalty, ...factor] = environments[scene];
  return (
    power +
    2 +
    factor[band] +
    27.56 -
    penalty -
    20 * Math.log10(freq) -
    10 * (calibration.exponent ?? n) * Math.log10(Math.max(1, d)) +
    (calibration.offset || 0)
  );
};

// Include the full occupied spectrum. An unknown secondary on 2.4 GHz
// uses a conservative possible interval. No load is inferred from geometry.
export function block(b, r) {
  if (!b) {
    const centre = frequency(b, r.channel),
      half = r.width === 20 ? 11 : 31;
    return [centre - half, centre + half];
  }
  const base = r.channel >= 149 ? 149 : 36;
  const start = base + Math.floor((r.channel - base) / (r.width / 5)) * (r.width / 5);
  const low = frequency(1, start) - 10;
  return [low, low + r.width];
}
export const intersects = (a, b) => a[0] < b[1] && a[1] > b[0];

// Static index rebuilt only for a new floor geometry. Crossed cells deduplicate
// candidates with a generation counter, without one Set allocation per ray.
function index(walls, f) {
  const n = clamp(Math.ceil(Math.sqrt(walls.length / 2)), 2, 32),
    sx = n / f.width,
    sy = n / f.depth;
  const cells = Array.from({ length: n * n }, () => []);
  const cx = (x) => clamp(Math.floor(x * sx), 0, n - 1),
    cy = (y) => clamp(Math.floor(y * sy), 0, n - 1);
  for (const w of walls) {
    const [x, y] = w.a,
      [u, v] = w.b;
    for (let i = cx(Math.min(x, u) - EPS); i <= cx(Math.max(x, u) + EPS); i++)
      for (let j = cy(Math.min(y, v) - EPS); j <= cy(Math.max(y, v) + EPS); j++) cells[j * n + i].push(w);
  }
  if (walls.length < 24) return () => walls;
  let stamp = 0;
  return (x, y, u, v) => {
    const list = [],
      x0 = cx(x),
      y0 = cy(y),
      x1 = cx(u),
      y1 = cy(v);
    stamp++;
    // Inclusive bounding rectangle also handles cross-floor rays starting outside a drawing.
    for (let i = Math.min(x0, x1); i <= Math.max(x0, x1); i++)
      for (let j = Math.min(y0, y1); j <= Math.max(y0, y1); j++)
        for (const w of cells[j * n + i])
          if (w.seen !== stamp) {
            w.seen = stamp;
            list.push(w);
          }
    return list;
  };
}
function wallGrid(f, band, calibration, edges) {
  const walls = f.walls
    .filter((w) => w.material !== 10)
    .map((w) => {
      const loss = clamp(materialLoss(w)[band] + (calibration.adjust[w.material] || 0), 0, 80);
      return {
        ...w,
        loss,
        ends: [],
        uncertain: w.material === 11 && !w.loss,
        dx: w.b[0] - w.a[0],
        dy: w.b[1] - w.a[1]
      };
    });
  const nearby = index(walls, f);
  if (edges)
    for (const w of walls)
      for (const e of [w.a, w.b]) {
        if (e[0] < EPS || e[1] < EPS || e[0] > f.width - EPS || e[1] > f.depth - EPS) continue;
        if (!nearby(...e, ...e).some((v) => v !== w && length(e, projectPoint(e, v)) < 0.00001)) w.ends.push(e);
      }
  return (x, y, u, v, min = 0, max = 1, ignore = null) => {
    const dx = u - x,
      dy = v - y,
      hits = [];
    for (const w of nearby(x, y, u, v)) {
      if (w === ignore) continue;
      const k = dx * w.dy - dy * w.dx;
      if (Math.abs(k) < 1e-11) continue;
      const i = w.a[0] - x,
        j = w.a[1] - y;
      const t = (i * w.dy - j * w.dx) / k;
      if (t <= min + EPS || t >= max - EPS) continue;
      const along = (i * dy - j * dx) / k;
      if (along < -EPS || along > 1 + EPS) continue;
      // At a vertex, count the surface only if the ray actually crosses
      // it. A tangent to a shared corner, or a free tip, costs no wall.
      const sides = along < EPS ? (k > 0 ? 1 : 2) : along > 1 - EPS ? (k > 0 ? 2 : 1) : 3;
      const prev = hits.find((h) => Math.abs(h.t - t) < EPS);
      if (prev) {
        prev.sides |= sides;
        if (prev.wall.loss < w.loss) prev.wall = w;
      } else hits.push({ t, wall: w, sides });
    }
    let loss = 0,
      low = 0,
      high = 0,
      count = 0;
    for (const h of hits)
      if (h.sides === 3) {
        count++;
        loss += h.wall.loss;
        low += h.wall.uncertain ? 1 : h.wall.loss;
        high += h.wall.uncertain ? (band ? 35 : 30) : h.wall.loss;
      }
    return { hits, loss, low, high, count };
  };
}

export function prepare(p, f, band, options = {}) {
  const cal = p.calibration[band],
    levels = [],
    receiving = p.floors.indexOf(f);
  if (receiving < 0 || !fitted(f)) throw Error('Calibrate the drawing first');
  let base = 0;
  for (const [i, l] of p.floors.entries()) {
    const ok =
      aligned(f, l) &&
      p.floors.slice(Math.min(i, receiving), Math.max(i, receiving) + 1).every((v) => aligned(f, v));
    levels.push({
      i,
      f: l,
      base,
      frame: frame(l),
      ok,
      cast: ok ? wallGrid(l, band, cal, p.diffract && i === receiving) : null,
      holes: l.zones.filter((z) => z.kind === 'void')
    });
    base += l.height;
  }
  const dest = levels[receiving],
    zs = f.zones.filter((z) => z.kind === 'room' || z.kind === 'target');
  const forbidden = f.zones.filter((z) => z.kind === 'exclude' || z.kind === 'void');
  const txs = [];
  for (const lev of levels) {
    if (!lev.ok) continue;
    for (const a of lev.f.aps) {
      if (options.boundOnly && !a.identity) continue;
      const r = { ...a.radios[band], ...options.changes?.[a.id]?.[band] };
      if (!r.enabled) continue;
      const table = nearest(p.patterns[modelKey(a.model)], band, r.channel);
      const [wx, wy] = lev.frame.world(a.x, a.y),
        [x, y] = dest.frame.local(wx, wy);
      const transformed = levels.map((v) => v.frame.local(wx, wy));
      const tables = [];
      tables[band] = table;
      txs.push({
        ...a,
        lev,
        tables,
        wx,
        wy,
        x,
        y,
        z: lev.base + clamp(a.z, EPS, lev.f.height - EPS),
        transformed,
        yaw: a.yaw + ((dest.frame.angle - lev.frame.angle) * 180) / Math.PI,
        r,
        freq: frequency(band, r.channel),
        spectrum: block(band, r)
      });
    }
  }
  function signal(a, x, y, h = p.rx, detail = false) {
    const tx = a.x,
      ty = a.y,
      dx = x - tx,
      dy = y - ty,
      dz = dest.base + clamp(h, EPS, f.height - EPS) - a.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const free = baseSignal(f.environment, band, a.freq, d, a.r.power, cal);
    const directGain = correction(a, band, dx, dy, dz);
    let paths,
      slabs = 0;
    if (a.lev === dest) paths = dest.cast(tx, ty, x, y);
    else {
      const [endX, endY] = dest.frame.world(x, y);
      paths = { loss: 0, low: 0, high: 0, count: 0, hits: [] };
      const first = Math.min(a.lev.i, receiving),
        last = Math.max(a.lev.i, receiving);
      for (let i = first; i <= last; i++) {
        const lev = levels[i],
          [ax, ay] = a.transformed[i],
          [bx, by] = lev.frame.local(endX, endY);
        const t = (lev.base - a.z) / dz,
          v = (lev.base + lev.f.height - a.z) / dz;
        if (i > first && !lev.holes.some((z) => inside(z, ax + (bx - ax) * t, ay + (by - ay) * t)))
          slabs += lev.f.slab[band];
        const part = lev.cast(ax, ay, bx, by, Math.max(0, Math.min(t, v)), Math.min(1, Math.max(t, v)));
        for (const k of ['loss', 'count', 'low', 'high']) paths[k] += part[k];
        if (detail) paths.hits.push(...part.hits);
      }
    }
    const straight = free + directGain - paths.loss - slabs;
    let value = straight,
      gain = directGain,
      edge = null,
      knife = 0;
    if (p.diffract && a.lev === dest && paths.loss > 6 && dx * dx + dy * dy > EPS) {
      for (const item of paths.hits)
        if (item.sides === 3)
          for (const [ex, ey] of item.wall.ends) {
            const px = ex - tx,
              py = ey - ty;
            const t = (px * dx + py * dy) / (dx * dx + dy * dy);
            if (t <= 0 || t >= 1) continue;
            const delta = Math.hypot(px - t * dx, py - t * dy);
            const nu = delta * Math.sqrt((2 * a.freq) / (299.792458 * d * t * (1 - t)));
            const j = 6.9 + (20 * Math.asinh(nu - 0.1)) / Math.LN10;
            const g = correction(a, band, px, py, t * dz);
            if (free + g - j <= value) continue;
            const candidate =
              free +
              g -
              j -
              dest.cast(tx, ty, ex, ey, 0, 1, item.wall).loss -
              dest.cast(ex, ey, x, y, 0, 1, item.wall).loss;
            if (candidate > value) {
              value = candidate;
              edge = [ex, ey];
              gain = g;
              knife = j;
            }
          }
    }
    return detail
      ? {
          value,
          d,
          straight,
          edge,
          knife,
          gain,
          slabs,
          ap: a.id,
          level: a.lev.i,
          tx,
          ty,
          count: paths.count,
          loss: paths.loss,
          low: Math.min(value, straight + paths.loss - paths.high),
          high: Math.max(value, straight + paths.loss - paths.low),
          materials: paths.hits.filter((hit) => hit.sides === 3).map((hit) => hit.wall.material)
        }
      : value;
  }
  return {
    p,
    f,
    band,
    txs,
    signal,
    zs,
    forbidden,
    levels,
    skipped: levels.filter((l) => !l.ok && l.f.aps.length).length
  };
}

export function grid(f, size) {
  const ratio = f.width / f.depth;
  const nx = clamp(Math.round(Math.sqrt(size * ratio)), 1, Math.min(size, 2048));
  return [nx, clamp(Math.round(size / nx), 1, 2048)];
}

export function inspect(ctx, x, y) {
  const { p, band, txs, signal } = ctx;
  const list = txs.map((a, i) => ({ ...signal(a, x, y, p.rx, true), i })).sort((a, b) => b.value - a.value);
  const strong = list.filter((s) => s.value >= p.goal[band]);
  const conflict = strong.some((a, i) =>
    strong.slice(i + 1).some((b) => intersects(txs[a.i].spectrum, txs[b.i].spectrum))
  );
  return { best: list[0], list, count: strong.length, conflict };
}

export function coverage(p, id, band, size = 11000, options = {}) {
  const f = p.floors.find((v) => v.id === id);
  const { txs, signal, zs, forbidden, skipped } = prepare(p, f, band, options);
  const [nx, ny] = grid(f, size),
    total = nx * ny,
    step = (f.width * f.depth) / total;
  const heat = new Float32Array(total).fill(NaN),
    owner = new Int16Array(total).fill(-1);
  const counts = new Uint8Array(total),
    conflict = new Uint8Array(total);
  const zoneTotals = zs.map((z) => ({ id: z.id, area: 0, good: 0 }));
  const strong = [];
  let area = 0,
    good = 0,
    overlap = 0,
    risk = 0,
    priority = 0,
    reached = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = ((i + 0.5) / nx) * f.width,
        y = ((j + 0.5) / ny) * f.depth,
        k = j * nx + i;
      if (forbidden.some((z) => inside(z, x, y))) continue;
      area++;
      strong.length = 0;
      let highest = -Infinity,
        winner = -1;
      for (let t = 0; t < txs.length; t++) {
        const v = signal(txs[t], x, y);
        if (v > highest) {
          highest = v;
          winner = t;
        }
        if (v >= p.goal[band]) {
          if (!conflict[k] && strong.some((block) => intersects(block, txs[t].spectrum))) conflict[k] = 1;
          strong.push(txs[t].spectrum);
        }
      }
      owner[k] = winner;
      heat[k] = highest;
      counts[k] = strong.length;
      if (counts[k]) good++;
      if (counts[k] > 1) overlap++;
      risk += conflict[k];
      let important = false;
      for (let a = 0; a < zs.length; a++)
        if (inside(zs[a], x, y)) {
          zoneTotals[a].area += step;
          if (counts[k]) zoneTotals[a].good += step;
          if (zs[a].kind === 'target') important = true;
        }
      if (important) {
        priority++;
        if (counts[k]) reached++;
      }
    }
  return {
    nx,
    ny,
    heat,
    owner,
    counts,
    conflict,
    skipped,
    ids: txs.map((a) => a.id),
    areas: zoneTotals,
    area: round(area * step),
    good: area ? round((100 * good) / area, 1) : null,
    overlap: area ? round((100 * overlap) / area, 1) : null,
    conflictRate: area ? round((100 * risk) / area, 1) : null,
    priority: priority ? round((100 * reached) / priority, 1) : null,
    blind: round((area - good) * step, 1)
  };
}

// The minimum is computed only across cells served by this transmitter,
// preferring priority areas if the transmitter serves any. Return p10,
// not the worst cell of the entire floor. Never include simulated APs.
export function matrix(p, size = 1400) {
  const rows = new Map();
  for (let band = 0; band < 2; band++)
    for (const f of p.floors) {
      if (!fitted(f)) continue;
      const { txs, signal, zs, forbidden } = prepare(p, f, band, { boundOnly: true });
      const get = (a) => {
        const key = a.identity + '/' + band;
        if (!rows.has(key))
          rows.set(key, {
            identity: a.identity,
            number: band + 1,
            power: a.r.power,
            channel: a.r.channel,
            width: a.r.width,
            minimum: p.goal[band],
            neighbors: [],
            pool: [],
            priority: []
          });
        return rows.get(key);
      };
      for (const a of txs)
        if (a.lev.f === f) {
          const row = get(a);
          for (const n of txs)
            if (n !== a)
              row.neighbors.push({
                identity: n.identity,
                rssi: clamp(round(signal(n, a.x, a.y, a.z - a.lev.base), 1), -130, -1)
              });
        }
      const [nx, ny] = grid(f, size);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const x = ((i + 0.5) / nx) * f.width,
            y = ((j + 0.5) / ny) * f.depth;
          if (forbidden.some((z) => inside(z, x, y))) continue;
          let best = -Infinity,
            winner;
          for (const a of txs) {
            const rssi = signal(a, x, y);
            if (rssi > best) {
              best = rssi;
              winner = a;
            }
          }
          if (!winner) continue;
          const row = get(winner);
          row.pool.push(best);
          if (zs.some((z) => z.kind === 'target' && inside(z, x, y))) row.priority.push(best);
        }
    }
  return Array.from(rows.values(), ({ pool, priority, ...row }) => {
    const values = (priority.length ? priority : pool).sort((a, b) => a - b);
    return {
      ...row,
      points: values.length,
      edge: values.length ? clamp(round(values[Math.floor(0.1 * (values.length - 1))], 1), -130, -1) : null,
      priority: !!priority.length
    };
  });
}
