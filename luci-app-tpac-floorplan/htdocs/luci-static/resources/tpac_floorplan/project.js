import { modelKey, validateTable } from './antenna.js';

export const MAX_FILE = 20 * 1024 * 1024;
export const LIMIT = { floors: 16, walls: 2000, zones: 128, aps: 64, samples: 512, candidates: 48, drafts: 2000 };
export const environments = [
  [2.2, 0, 5.75, 16.05],
  [2.5, 6, 8.51, 12.26],
  [3, 6, 8.51, 12.26],
  [1.8, 0, -0.82, 5.05]
];
export const materials = [
  ['Light partition', 20, 2, 3, '#12a788'],
  ['Brick', 120, 4, 7, '#518ee6'],
  ['Concrete', 240, 25, 30, '#df8333'],
  ['Window', 50, 4, 7, '#b38fe9'],
  ['Brick', 240, 15, 25, '#cc6185'],
  ['Wooden door', 40, 3, 4, '#a38062'],
  ['Tinted glass', 80, 8, 10, '#29b4bd'],
  ['Security glass', 120, 25, 30, '#ee8086'],
  ['Metal', 8, 30, 35, '#8993a9'],
  ['Asbestos', 8, 3, 4, '#96ad48'],
  ['Opening', 0, 0, 0, '#479989'],
  ['Unknown material', 0, 8, 12, '#93959a'],
  ['Custom loss', 0, 5, 8, '#3874ea']
];
export const slabLoss = [
  [15, 20],
  [25, 30],
  [8, 11]
];
export const zones = ['room', 'target', 'exclude', 'block', 'void'];
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const round = (x, d = 3) => +x.toFixed(d);
export const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const inside = (z, x, y) => x >= z.a[0] && x <= z.b[0] && y >= z.a[1] && y <= z.b[1];
export const uid = () =>
  'p' + Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join('');
export const copy = (v) => structuredClone(v);
export const allAPs = (p) => p.floors.flatMap((f) => f.aps);
export const materialLoss = (w) => w.loss || materials[w.material].slice(2, 4);
export const fitted = (f) => Number.isFinite(f.scale) && f.scale > 0;

export function floor(name = '1F', width = 18, depth = 10) {
  return {
    id: uid(),
    name,
    width,
    depth,
    height: 3,
    slab: [15, 20],
    environment: 2,
    anchors: [],
    scale: 1,
    source: 'metric',
    image: null,
    version: 1,
    walls: [],
    aps: [],
    zones: [],
    samples: [],
    candidates: [],
    drafts: []
  };
}
export function defaults() {
  return { offset: 0, exponent: null, adjust: {}, points: 0 };
}
export function project(name = '') {
  return {
    schema: 1,
    units: 'm',
    id: uid(),
    revision: 0,
    name,
    floors: [floor()],
    rx: 1,
    cut: [-75, -75],
    goal: [-67, -67],
    diffract: true,
    patterns: {},
    calibration: [defaults(), defaults()],
    origin: null
  };
}
export function apAt(x, y, model = 'AP', mount = null) {
  mount ||= /GI|HI|PANEL|IW$/i.test(modelKey(model)) ? 'wall' : 'ceiling';
  return {
    id: uid(),
    x,
    y,
    name: '',
    identity: null,
    model,
    z: mount === 'wall' ? 1.2 : 2.7,
    mount,
    yaw: 0,
    mode: 'auto',
    radios: [
      { enabled: true, channel: 1, width: 20, power: 18 },
      { enabled: true, channel: 36, width: 80, power: 20 }
    ]
  };
}
export function bind(ap, device) {
  if (!device) {
    ap.identity = null;
    return;
  }
  ap.identity = device.identity;
  ap.name = device.name || '';
  ap.model = device.model || 'AP';
  ap.radios = ap.radios.map((current, i) => {
    const radio = device.radios.find((r) => r.number === i + 1);
    return radio
      ? { enabled: radio.enabled !== false, channel: radio.channel, width: radio.width, power: radio.power }
      : { ...current, enabled: false };
  });
}
export function example(t = (x) => x) {
  const p = project(t('Sample apartment')),
    f = p.floors[0];
  f.width = 16;
  f.depth = 9;
  f.sketch = 'apartment';
  const a = apAt(4.1, 4.1),
    b = apAt(12.9, 2.4, 'AP-Wall', 'wall');
  a.name = 'AP 01';
  b.name = 'AP 02';
  b.yaw = 225;
  b.radios[0].channel = 11;
  b.radios[1].channel = 48;
  b.radios[1].power = 18;
  f.aps = [a, b];
  f.walls = [
    [5.6, 0, 5.6, 2.5, 1],
    [5.6, 2.5, 5.6, 3.4, 5],
    [5.6, 3.4, 5.6, 7.4, 4],
    [5.6, 8.3, 5.6, 9, 1],
    [5.6, 3.25, 9, 3.25, 0],
    [10, 3.25, 11.75, 3.25, 0],
    [12.65, 3.25, 16, 3.25, 0],
    [10.5, 0, 10.5, 3.25, 2],
    [5.6, 5.35, 7.1, 5.35, 1],
    [8.1, 5.35, 11.6, 5.35, 1],
    [12.5, 5.35, 16, 5.35, 4],
    [10.5, 5.35, 10.5, 9, 1],
    [0, 7, 2, 7, 3],
    [3.2, 7, 5.6, 7, 3]
  ].map(([x, y, u, v, material]) => ({ id: uid(), a: [x, y], b: [u, v], material }));
  f.zones = [
    [0, 0, 5.6, 7, t('Living room')],
    [5.6, 0, 10.5, 3.25, t('Study')],
    [10.5, 0, 16, 3.25, t('Bedroom')],
    [0, 7, 5.6, 9, t('Balcony')],
    [5.6, 5.35, 10.5, 9, t('Dining room')],
    [10.5, 5.35, 16, 9, t('Guest room')]
  ].map(([x, y, u, v, name]) => ({ id: uid(), kind: 'room', name, a: [x, y], b: [u, v] }));
  return p;
}

// The drawing stays in metres. When unscaled the world rectangle is a provisional
// aspect-preserving frame and never used to compute a prediction or a matrix.
export function rescale(f, a, b, metres) {
  const distance = length(a, b);
  check(distance > 0.001 && num(metres, 0.01, 10000));
  const factor = metres / distance;
  check(num(f.width * factor, 0.15, 5000) && num(f.depth * factor, 0.15, 5000));
  const convert = (q) => [q[0] * factor, q[1] * factor];
  for (const w of [...f.walls, ...f.drafts, ...f.zones]) {
    w.a = convert(w.a);
    w.b = convert(w.b);
  }
  f.anchors = f.anchors.map(convert);
  for (const a of [...f.aps, ...f.samples, ...f.candidates]) {
    a.x *= factor;
    a.y *= factor;
  }
  f.scale = (f.width * factor) / (f.pixels?.[0] || f.width / (f.scale || 1));
  f.width *= factor;
  f.depth *= factor;
  f.source = 'calibrated';
  f.ruler = [convert(a), convert(b)];
}
export function alignable(f) {
  return fitted(f) && f.anchors.length === 2 && length(...f.anchors) > 0.01;
}
export function aligned(a, b) {
  if (a === b) return fitted(a);
  return alignable(a) && alignable(b) && Math.abs(length(...a.anchors) / length(...b.anchors) - 1) <= 0.03;
}
export function frame(f) {
  const [[x, y], [u, v]] = alignable(f)
    ? f.anchors
    : [
        [0, 0],
        [1, 0]
      ];
  const angle = Math.atan2(v - y, u - x);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    angle,
    world: (X, Y) => [c * (X - x) + s * (Y - y), -s * (X - x) + c * (Y - y)],
    local: (X, Y) => [c * X - s * Y + x, s * X + c * Y + y]
  };
}
export function projectPoint(pt, w) {
  const dx = w.b[0] - w.a[0],
    dy = w.b[1] - w.a[1];
  const t = clamp(((pt[0] - w.a[0]) * dx + (pt[1] - w.a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return [w.a[0] + t * dx, w.a[1] + t * dy];
}
export function split(w, pt, width = 0, material = 10) {
  const len = length(w.a, w.b),
    offset = length(projectPoint(pt, w), w.a);
  check(len > 0.001 && width >= 0 && width <= len && offset > 0 && offset < len);
  const u = clamp(offset - width / 2, 0, len - width),
    v = u + width;
  const at = (n) => w.a.map((x, i) => x + ((w.b[i] - x) * n) / len);
  return [
    { ...w, id: uid(), b: at(u) },
    { id: uid(), a: at(u), b: at(v), material },
    { ...w, id: uid(), a: at(v) }
  ].filter((s) => length(s.a, s.b) > 0.0001);
}

export function check(value, reason = 'Invalid floor plan') {
  if (!value) throw new Error(reason);
}
export const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const integer = (x, lo, hi) => Number.isInteger(x) && num(x, lo, hi);
const text = (s, max = 80) => typeof s === 'string' && s.length <= max && !/[\u0000-\u001f]/.test(s);
const pair = (v, lo, hi) => Array.isArray(v) && v.length === 2 && v.every((n) => num(n, lo, hi));
export const mac = (s) => typeof s === 'string' && /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(s);
const validId = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s) && !(s in Object.prototype);
function only(obj, keys) {
  check(
    obj &&
      Object.getPrototypeOf(obj) === Object.prototype &&
      Object.keys(obj).every((k) => keys.split(' ').includes(k))
  );
}
export function validate(p) {
  check(p && p.schema === 1 && p.units === 'm', 'Unsupported project version');
  only(p, 'schema units id revision name floors rx cut goal diffract patterns calibration origin');
  check(
    validId(p.id) &&
      integer(p.revision, 0, 2147483647) &&
      text(p.name) &&
      Array.isArray(p.floors) &&
      p.floors.length > 0 &&
      p.floors.length <= LIMIT.floors &&
      num(p.rx, 0, 5) &&
      pair(p.cut, -120, -10) &&
      pair(p.goal, -120, -10) &&
      typeof p.diffract === 'boolean' &&
      (p.origin == null || text(p.origin, 200))
  );
  check(Array.isArray(p.calibration) && p.calibration.length === 2);
  for (const c of p.calibration) {
    only(c, 'offset exponent adjust points');
    check(num(c.offset, -30, 30) && (c.exponent === null || num(c.exponent, 1, 6)) && integer(c.points, 0, 8192));
    check(c.adjust && typeof c.adjust === 'object' && !Array.isArray(c.adjust));
    for (const [k, v] of Object.entries(c.adjust)) check(/^(?:[0-9]|1[012])$/.test(k) && num(v, -40, 40));
  }
  check(
    p.patterns && Object.getPrototypeOf(p.patterns) === Object.prototype && Object.keys(p.patterns).length <= 64
  );
  for (const [key, value] of Object.entries(p.patterns)) {
    check(text(key) && key === modelKey(key) && key !== '' && Array.isArray(value) && value.length <= 64);
    for (const table of value) {
      only(table, 'mhz az polar db');
      validateTable(table);
    }
    check(new Set(value.map((t) => t.mhz)).size === value.length);
  }
  const seen = new Set(),
    bound = new Set();
  function id(s) {
    check(validId(s) && !seen.has(s), 'Duplicate or invalid project ID');
    seen.add(s);
  }
  for (const f of p.floors) {
    only(
      f,
      'id name width depth height slab environment anchors scale source image pixels version walls aps zones samples candidates drafts ruler sketch'
    );
    check(f.sketch === undefined || f.sketch === 'apartment');
    id(f.id);
    check(
      text(f.name) &&
        num(f.width, 0.15, 5000) &&
        num(f.depth, 0.15, 5000) &&
        num(f.height, 0.3, 60) &&
        pair(f.slab, 0, 80) &&
        integer(f.environment, 0, 3) &&
        (f.scale === null || num(f.scale, 1e-7, 50000)) &&
        ['metric', 'image', 'calibrated', 'imported'].includes(f.source) &&
        (f.image === null || validId(f.image)) &&
        integer(f.version, 1, 2147483647)
    );
    if (f.pixels) check(pair(f.pixels, 1, 32768) && f.pixels[0] * f.pixels[1] <= 16000000);
    const point = (q) => pair(q, -0.00001, 5000.0001) && q[0] <= f.width + 0.00001 && q[1] <= f.depth + 0.00001;
    check(Array.isArray(f.anchors) && f.anchors.length <= 2 && f.anchors.every(point));
    if (f.ruler) check(Array.isArray(f.ruler) && f.ruler.length === 2 && f.ruler.every(point));
    for (const kind of Object.keys(LIMIT))
      if (kind !== 'floors') {
        check(Array.isArray(f[kind]) && f[kind].length <= LIMIT[kind], 'Too many objects on this floor');
        for (const o of f[kind]) id(o.id);
      }
    for (const w of [...f.walls, ...f.drafts]) {
      only(w, 'id a b material loss confidence source');
      check(
        point(w.a) &&
          point(w.b) &&
          length(w.a, w.b) > 0.00001 &&
          integer(w.material, 0, materials.length - 1) &&
          (!w.loss || pair(w.loss, 0, 80)) &&
          (!('confidence' in w) || num(w.confidence, 0, 1)) &&
          (w.source === undefined || ['imported', 'draft', 'legend', 'accepted'].includes(w.source))
      );
    }
    for (const z of f.zones) {
      only(z, 'id a b kind name');
      check(
        point(z.a) && point(z.b) && z.a[0] < z.b[0] && z.a[1] < z.b[1] && zones.includes(z.kind) && text(z.name)
      );
    }
    for (const a of f.aps) {
      only(a, 'id x y name model identity z mount yaw mode radios');
      check(
        point([a.x, a.y]) &&
          text(a.name) &&
          text(a.model) &&
          a.model.trim() &&
          num(a.z, 0, 60) &&
          ['ceiling', 'wall'].includes(a.mount) &&
          num(a.yaw, 0, 360) &&
          ['auto', 'estimate', 'off'].includes(a.mode)
      );
      if (a.identity !== null) {
        check(mac(a.identity) && !bound.has(a.identity.toLowerCase()), 'An AP can only be placed once');
        bound.add(a.identity.toLowerCase());
      }
      check(Array.isArray(a.radios) && a.radios.length === 2);
      a.radios.forEach((r, b) => {
        only(r, 'enabled power channel width');
        check(
          typeof r.enabled === 'boolean' &&
            num(r.power, -10, 40) &&
            integer(r.channel, b ? 32 : 1, b ? 177 : 14) &&
            (b ? [20, 40, 80, 160] : [20, 40]).includes(r.width)
        );
      });
    }
    for (const a of f.candidates) {
      only(a, 'id x y');
      check(point([a.x, a.y]));
    }
    for (const s of f.samples) {
      only(s, 'id x y band rssi ap bssid terminal at uplink holdout power channel bias');
      check(
        point([s.x, s.y]) &&
          [0, 1].includes(s.band) &&
          num(s.rssi, -130, -1) &&
          (s.ap === null || validId(s.ap)) &&
          (s.bssid === '' || mac(s.bssid)) &&
          text(s.terminal, 40) &&
          integer(s.at, 0, 2 ** 42) &&
          typeof s.uplink === 'boolean' &&
          typeof s.holdout === 'boolean' &&
          num(s.power, -10, 40) &&
          integer(s.channel, 1, 177) &&
          num(s.bias, -30, 30)
      );
    }
  }
  const ids = new Set(allAPs(p).map((a) => a.id));
  for (const f of p.floors) for (const s of f.samples) check(s.ap === null || ids.has(s.ap));
  return p;
}
