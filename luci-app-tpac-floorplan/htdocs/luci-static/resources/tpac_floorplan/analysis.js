import { prepare, grid } from './model.js';
import {
  apAt,
  copy,
  clamp,
  defaults,
  inside,
  fitted,
  round,
  environments,
  materials,
  length,
  num
} from './project.js';

function quantile(values, q) {
  const a = values.slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const n = q * (a.length - 1),
    lo = Math.floor(n);
  return a[lo] + (a[Math.ceil(n)] - a[lo]) * (n - lo);
}
const median = (values) => quantile(values, 0.5);

function near(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y) <= 0.25;
}
function reserved(f, b) {
  const points = f.samples.filter((s) => s.band === b && s.holdout && !s.uplink && s.ap);
  return (s) => points.some((p) => near(s, p));
}

// Compare receivers only where the same transmitter, signal path and time window
// are represented. Never use a holdout or an AP-side uplink to learn a bias.
export function offsets(p, b, reference) {
  const differences = new Map();
  for (const f of p.floors) {
    const held = reserved(f, b);
    const suitable = f.samples.filter(
      (s) => s.band === b && !s.uplink && !held(s) && s.ap && s.terminal && s.bssid && s.at
    );
    const refs = suitable.filter((s) => s.terminal === reference);
    for (const s of suitable) {
      if (s.terminal === reference) continue;
      const match = refs.filter(
        (r) =>
          r.ap === s.ap &&
          r.channel === s.channel &&
          r.power === s.power &&
          r.bssid.toLowerCase() === s.bssid.toLowerCase() &&
          Math.abs(s.at - r.at) <= 30 &&
          near(s, r)
      );
      if (!match.length) continue;
      if (!differences.has(s.terminal)) differences.set(s.terminal, []);
      differences.get(s.terminal).push(median(match.map((r) => r.rssi)) - s.rssi);
    }
  }
  return Array.from(differences, ([terminal, v]) => ({
    terminal,
    count: v.length,
    bias: round(clamp(median(v), -30, 30), 1)
  }));
}
export function residuals(p, b) {
  const records = [];
  for (const f of p.floors) {
    if (!fitted(f)) continue;
    const ctx = prepare(p, f, b),
      held = reserved(f, b);
    for (const s of f.samples) {
      if (s.band !== b || s.uplink || !s.ap) continue;
      const tx = ctx.txs.find((a) => a.id === s.ap);
      if (!tx || tx.r.channel !== s.channel) continue;
      const probe = ctx.signal(tx, s.x, s.y, p.rx, true);
      const error = s.rssi + s.bias - (probe.value + s.power - tx.r.power);
      const room = f.zones.find((z) => z.kind === 'room' && inside(z, s.x, s.y));
      records.push({
        id: s.id,
        x: s.x,
        y: s.y,
        floor: f.id,
        room: room?.id,
        holdout: s.holdout,
        reserved: held(s),
        err: error,
        scene: f.environment,
        d: Math.max(1, probe.d),
        walls: probe.materials,
        diffracted: !!probe.edge,
        slabs: probe.slabs
      });
    }
  }
  return records;
}
function errors(list) {
  if (!list.length) return { n: 0, median: null, p90: null, worst: null };
  const absolute = list.map((t) => Math.abs(t.err));
  const worst = list[absolute.indexOf(Math.max(...absolute))];
  return {
    n: list.length,
    median: round(median(absolute), 1),
    p90: round(quantile(absolute, 0.9), 1),
    worst: worst.id,
    floor: worst.floor,
    room: worst.room
  };
}
export function calibrate(p, b) {
  const base = copy(p),
    cal = (base.calibration[b] = defaults());
  const rows = residuals(base, b),
    training = [];
  // Repeating a reading in one spot must not satisfy the minimum point count.
  for (const r of rows) {
    if (!r.reserved && !r.diffracted && !r.slabs && !training.some((t) => t.floor === r.floor && near(t, r)))
      training.push(r);
  }
  const direct = training.filter((t) => !t.walls.length);
  const validation = rows.filter((t) => t.holdout);
  if (direct.length < 3)
    return { reason: 'Record at least three unobstructed downlink points', count: direct.length };
  // Theil–Sen from well-separated pairs. An exponent is shared only for
  // a single environment, otherwise use each floor's original slope.
  const obs = direct.slice(0, 128),
    slopes = [];
  if (
    direct.length >= 6 &&
    new Set(direct.map((t) => t.scene)).size === 1 &&
    new Set(base.floors.map((f) => f.environment)).size === 1
  ) {
    for (let i = 0; i < obs.length; i++)
      for (let j = 0; j < i; j++) {
        const ratio = Math.log10(obs[i].d / obs[j].d);
        if (Math.abs(ratio) >= 0.3) slopes.push((obs[i].err - obs[j].err) / ratio);
      }
    if (slopes.length >= 5) cal.exponent = round(clamp(environments[obs[0].scene][0] - median(slopes) / 10, 1, 6));
  }
  const delta = (t) =>
    t.err + 10 * ((cal.exponent ?? environments[t.scene][0]) - environments[t.scene][0]) * Math.log10(t.d);
  cal.offset = round(clamp(median(direct.map(delta)), -30, 30), 2);
  cal.points = direct.length;
  for (let m = 0; m < 10; m++) {
    const single = training.filter((t) => t.walls.length === 1 && t.walls[0] === m);
    if (single.length < 4) continue;
    cal.adjust[m] = round(clamp(cal.offset - median(single.map(delta)), -materials[m][2 + b], 30), 2);
    cal.points += single.length;
  }
  const after = residuals(base, b),
    before = residuals(p, b);
  const check = validation.length > 0;
  return {
    cal,
    validation: check,
    before: errors(before.filter((t) => t.holdout === check)),
    after: errors(after.filter((t) => t.holdout === check))
  };
}

function placementPoints(p, b) {
  const points = [],
    available = [],
    denied = [];
  for (const f of p.floors) {
    if (!fitted(f)) continue;
    const blocked = f.zones.filter((z) => ['block', 'exclude', 'void'].includes(z.kind));
    for (const h of f.candidates) {
      if (blocked.some((z) => inside(z, h.x, h.y)) || f.aps.some((a) => length([h.x, h.y], [a.x, a.y]) < 0.25)) {
        denied.push(h.id);
        continue;
      }
      const ap = apAt(h.x, h.y);
      ap.z = Math.min(f.height, 2.7);
      available.push({ floor: f.id, point: h.id, ap });
    }
    const [nx, ny] = grid(f, Math.max(70, Math.floor(900 / p.floors.length)));
    const ctx = prepare(p, f, b),
      goal = p.goal[b];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = (f.width * (i + 0.5)) / nx,
          y = (f.depth * (j + 0.5)) / ny;
        if (ctx.forbidden.some((z) => inside(z, x, y))) continue;
        const room = ctx.zs.find((z) => z.kind === 'room' && inside(z, x, y))?.id;
        const weight = ctx.zs.some((z) => z.kind === 'target' && inside(z, x, y)) ? 3 : 1;
        const count = ctx.txs.reduce((n, t) => n + Number(ctx.signal(t, x, y) >= goal), 0);
        points.push({
          floor: f.id,
          x,
          y,
          room,
          count,
          weight: (weight * f.width * f.depth) / nx / ny,
          area: (f.width * f.depth) / nx / ny
        });
      }
  }
  return { points, available, denied };
}

// Only the explicitly marked, wired candidate sites can become new APs.
// Greedy set cover is followed by one bounded exchange pass per budget.
export function recommend(p, b, budget) {
  if (!Number.isInteger(budget) || !num(budget, 1, 16)) throw Error('Invalid AP budget');
  const { points, available, denied } = placementPoints(p, b);
  if (!points.length) throw Error('No calibrated coverage area');
  if (available.length > 64) throw Error('Select at most 64 available positions');
  const shadow = {
    ...p,
    floors: p.floors.map((f) => ({ ...f, aps: available.filter((v) => v.floor === f.id).map((v) => v.ap) }))
  };
  const matrix = available.map(() => new Uint8Array(points.length));
  for (const f of shadow.floors) {
    if (!fitted(f)) continue;
    const ctx = prepare(shadow, f, b);
    for (const tx of ctx.txs) {
      const row = matrix[available.findIndex((v) => v.ap.id === tx.id)];
      points.forEach((v, j) => {
        if (v.floor === f.id) row[j] = Number(ctx.signal(tx, v.x, v.y) >= p.goal[b]);
      });
    }
  }
  function score(indices) {
    let served = 0,
      risk = 0,
      missed = 0,
      area = 0;
    const rooms = new Set(),
      floors = {};
    points.forEach((v, j) => {
      let count = v.count;
      for (const i of indices) count += matrix[i][j];
      area += v.area;
      if (count) {
        served += v.weight;
        risk += v.area * (count - 1);
      } else {
        missed += v.area;
        if (v.room) rooms.add(v.room);
        floors[v.floor] = (floors[v.floor] || 0) + v.area;
      }
    });
    return {
      served,
      risk,
      area,
      blind: round(missed, 1),
      good: round(100 * (1 - missed / area), 1),
      rooms: [...rooms],
      floors,
      sites: indices.map((i) => available[i])
    };
  }
  const initial = score([]),
    total = points.reduce((n, v) => n + v.weight, 0);
  function optimize(cost) {
    let selected = [],
      best = initial;
    const utility = (e) => e.served - cost * e.risk;
    for (let i = 0; i < budget; i++) {
      let pick = null,
        value = utility(best);
      for (let k = 0; k < matrix.length; k++)
        if (!selected.includes(k)) {
          const alt = score([...selected, k]),
            gain = utility(alt);
          if (gain > value + 1e-8 && alt.served > best.served + total * (cost > 0.1 ? 0.02 : 0.001)) {
            pick = k;
            value = gain;
          }
        }
      if (pick === null) break;
      selected.push(pick);
      best = score(selected);
    }
    for (let j = 0; j < selected.length; j++)
      for (let k = 0; k < matrix.length; k++)
        if (!selected.includes(k)) {
          const variant = selected.slice();
          variant[j] = k;
          const alt = score(variant);
          if (utility(alt) > utility(best) + 1e-6 && alt.served >= best.served - 1e-6) {
            selected = variant;
            best = alt;
          }
        }
    return best;
  }
  return { initial, compact: optimize(0.13), coverage: optimize(0.005), denied, available: available.length };
}
