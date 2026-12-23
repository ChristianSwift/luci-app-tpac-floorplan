// Offline what-if calculations. The controller never sees virtual radios.
import { allAPs, check, fitted, inside, num } from './project.js';
import { block, grid, intersects, prepare } from './model.js';
import { modelKey } from './antenna.js';

export const channelSets = [
  [1, 6, 11],
  [36, 40, 44, 48, 149, 153, 157, 161]
];
export const powerSet = [12, 14, 16, 17, 18, 20];
export const profileModel = 'TL-AP1308GI-PoE';
// Verified controller options, not the full set of possible physical limits.
// Plan by model across hardware revisions. AP-specific guards remain in TPAC.
export function candidateProfile(model, band, inventory = []) {
  const key = modelKey(model);
  const generic = { channel: channelSets[band], power: powerSet };
  const builtIn =
    key === modelKey(profileModel) ? { channel: band ? [36, 40, 44, 48] : [1, 6, 11], power: [17, 20] } : null;
  const known = inventory
    .filter((d) => d.model && key === modelKey(d.model))
    .map((d) => d.radios?.find((r) => r.number === band + 1)?.candidates)
    .filter(Boolean);
  if (!known.length) return builtIn;
  const common = (k) => generic[k].filter((n) => known.every((r) => r[k]?.includes(n)));
  return { channel: common('channel'), power: common('power') };
}
const unique = (values) => [...new Set(values)];
const available = (band, radio, channels) => {
  // An 80 MHz channel with a different primary still occupies the same spectrum.
  // Do not infer a secondary channel for HT40 or a 160 MHz channel plan.
  if (radio.width === 160 || (!band && radio.width > 20)) return [radio.channel];
  const bases = new Set();
  return unique([radio.channel, ...channels]).filter((ch) => {
    const base = block(band, { channel: ch, width: radio.width })[0];
    if (bases.has(base)) return false;
    bases.add(base);
    return true;
  });
};

function samples(p) {
  const points = [],
    levels = [];
  const calibrated = p.floors.filter(fitted);
  for (const f of calibrated) {
    const begin = points.length;
    const [nx, ny] = grid(f, Math.max(60, Math.floor(1800 / calibrated.length)));
    const ignore = f.zones.filter((z) => z.kind === 'exclude' || z.kind === 'void');
    const priority = f.zones.filter((z) => z.kind === 'target');
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = (f.width * (i + 0.5)) / nx,
          y = (f.depth * (j + 0.5)) / ny;
        if (ignore.some((z) => inside(z, x, y))) continue;
        const weight = ((f.width * f.depth) / nx / ny) * (priority.some((z) => inside(z, x, y)) ? 3 : 1);
        points.push({ x, y, weight });
      }
    levels.push({ f, begin, end: points.length });
  }
  check(points.length, 'No calibrated coverage area');
  return { points, levels };
}

// Cache path loss at 0 dBm per transmitter, distinct frequency and receiver
// position. Re-evaluate the frequency-specific antenna pattern for each block.
function variants(p, band, stations, points, levels) {
  const lookup = new Map(stations.map((s) => [s.id, s]));
  const count = Math.max(...stations.map((s) => s.choices.length));
  for (let i = 0; i < count; i++) {
    const changes = {};
    for (const s of stations)
      if (s.choices[i]) {
        const variant = s.choices[i];
        variant.levels = new Float32Array(points.length).fill(-Infinity);
        changes[s.id] = { [band]: { channel: variant.channel, power: 0 } };
      }
    for (const { f, begin, end } of levels) {
      const ctx = prepare(p, f, band, { changes });
      for (const a of ctx.txs) {
        const variant = lookup.get(a.id)?.choices[i];
        if (!variant) continue;
        for (let j = begin; j < end; j++) {
          const { x, y } = points[j];
          variant.levels[j] = ctx.signal(a, x, y);
        }
      }
    }
  }
}

function choose(station, stations, points, minimum) {
  const current = station.chosen,
    power = station.power;
  const refs = points.map((point, i) => {
    let best = -Infinity;
    const peers = [];
    for (const s of stations)
      if (s !== station) {
        const rssi = s.chosen.levels[i] + s.power;
        best = Math.max(best, rssi);
        if (rssi >= minimum) peers.push(s.chosen.block);
      }
    const before = current.levels[i] + power;
    return { best, peers, before, reach: Math.max(before, best), weight: point.weight };
  });
  for (const variant of station.choices)
    variant.busy = refs.map((r) => r.peers.some((block) => intersects(variant.block, block)));
  // Preserve every already-covered sample, plus up to 3 dB of headroom.
  // Reward closing blind spots, then fewer co-channel cells, then less
  // excessive overlap. Avoid changing a primary just for frequency path loss.
  function evaluate(v, level) {
    let covered = 0,
      risk = 0,
      excess = 0;
    for (let i = 0; i < refs.length; i++) {
      const r = refs[i],
        next = v.levels[i] + level;
      const reach = Math.max(r.best, next);
      if (reach + 1e-5 < Math.min(r.reach, minimum + 3) && r.reach >= minimum) return null;
      if (reach >= minimum) covered += r.weight;
      if (next >= minimum && v.busy[i]) risk += r.weight;
      if (next >= minimum + 6 && r.best >= minimum + 6) excess += r.weight;
    }
    return { covered, risk, excess };
  }
  const initial = evaluate(current, power);
  let best = 0,
    change;
  const weight = points.reduce((n, v) => n + v.weight, 0);
  for (const v of station.choices)
    for (const level of station.powers) {
      const result = evaluate(v, level);
      if (!result) continue;
      const saved = initial.risk - result.risk;
      const gain = result.covered - initial.covered;
      if (v !== current && saved <= weight * 0.002) continue;
      if (level > power && gain < weight * 0.002) continue;
      const utility =
        (gain * 5 + saved + 0.18 * (initial.excess - result.excess)) / weight -
        0.0002 * Math.abs(level - power) -
        (v !== current ? 0.002 : 0);
      if (utility > best + 0.00001) {
        best = utility;
        change = { chosen: v, power: level };
      }
    }
  if (change) Object.assign(station, change);
}

// Limit the work to a bounded, deterministic local search. Each managed radio
// participates as a fixed source of coverage and interference, never a target.
export function simulate(p, band, { channels = channelSets[band], powers = powerSet, inventory = [] } = {}) {
  check(
    [0, 1].includes(band) &&
      Array.isArray(channels) &&
      channels.every((n) => channelSets[band].includes(n)) &&
      channels.length <= 8 &&
      Array.isArray(powers) &&
      powers.length <= 16 &&
      powers.every((v) => num(v, -10, 40))
  );
  const aps = p.floors
    .filter(fitted)
    .flatMap((f) => f.aps)
    .filter((a) => a.radios[band].enabled);
  check(aps.length <= 64, 'Select at most 64 active APs');
  const stations = aps.map((a) => {
    const r = a.radios[band];
    const limit = candidateProfile(a.model, band, inventory);
    const list = a.identity
      ? [r.channel]
      : available(
          band,
          r,
          channels.filter((v) => !limit || limit.channel.includes(v))
        );
    const choices = list.map((channel) => ({ channel, block: block(band, { ...r, channel }) }));
    const levels = a.identity
      ? [r.power]
      : unique([r.power, ...powers.filter((v) => !limit || limit.power.includes(v))]).sort(
          (x, y) => Math.abs(x - r.power) - Math.abs(y - r.power)
        );
    return {
      id: a.id,
      radio: r,
      locked: !!a.identity,
      choices,
      powers: levels,
      chosen: choices[0],
      power: r.power
    };
  });
  check(
    stations.some((s) => !s.locked),
    'Add a virtual AP on this band first'
  );
  const { points, levels } = samples(p);
  variants(p, band, stations, points, levels);
  for (let i = 0; i < 2; i++) for (const s of stations) if (!s.locked) choose(s, stations, points, p.goal[band]);
  return stations
    .filter((s) => !s.locked && (s.radio.channel !== s.chosen.channel || s.radio.power !== s.power))
    .map((s) => ({
      id: s.id,
      from: { ...s.radio },
      to: { ...s.radio, channel: s.chosen.channel, power: s.power }
    }));
}

export function applySimulation(p, band, changes) {
  const aps = allAPs(p);
  for (const row of changes) {
    const a = aps.find((v) => v.id === row.id);
    check(
      a &&
        !a.identity &&
        a.radios[band].enabled &&
        ['power', 'channel', 'width'].every((k) => a.radios[band][k] === row.from[k]),
      'The project has changed. Try again'
    );
  }
  for (const { id, to } of changes) {
    const r = aps.find((a) => a.id === id).radios[band];
    r.channel = to.channel;
    r.power = to.power;
  }
}
