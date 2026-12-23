// TPAC's local pattern reader and estimates. See docs/antenna.md for conventions.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Local polar axis points down for ceiling APs and out of the face for wall APs.
const profiles = {
  ceiling: [
    [-1.5, 0.5, 1.5, 0.2, -1.3, -2.1, -2.6],
    [-6.2, -1.5, 0.3, -1.8, -4.8, -7.9, -6.8]
  ],
  wall: [
    [-3.5, -2.8, -0.5, 1.4, 0.9, -1.1, -0.8],
    [0, -0.5, -2, -4, -7, -10, -12]
  ]
};
const rad = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
export function validateTable(t) {
  const valid = (v, min, max) =>
    Array.isArray(v) &&
    v.length >= 2 &&
    v.length <= 361 &&
    v.every((x, i) => Number.isFinite(x) && x >= min && x <= max && (!i || x > v[i - 1]));
  if (
    !t ||
    !Number.isFinite(t.mhz) ||
    !((t.mhz >= 2400 && t.mhz <= 2500) || (t.mhz >= 5000 && t.mhz <= 6000)) ||
    !valid(t.az, -180, 180) ||
    !valid(t.polar, 0, 180) ||
    t.az[0] !== -180 ||
    t.az.at(-1) !== 180 ||
    t.polar[0] !== 0 ||
    t.polar.at(-1) !== 180 ||
    !Array.isArray(t.db) ||
    t.db.length !== t.az.length ||
    !t.db.every(
      (row) =>
        Array.isArray(row) &&
        row.length === t.polar.length &&
        row.every((x) => Number.isFinite(x) && x >= -100 && x <= 50)
    )
  )
    throw Error('Invalid frequency, angle range or gain matrix');
  // The two azimuth endpoints describe the same direction.
  for (let j = 0; j < t.polar.length; j++) {
    const mid = (t.db[0][j] + t.db.at(-1)[j]) / 2;
    t.db[0][j] = t.db.at(-1)[j] = mid;
  }
  return t;
}
function interval(arr, x) {
  let lo = 0,
    hi = arr.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (arr[mid] < x) lo = mid;
    else hi = mid;
  }
  return lo;
}
export function interpolate(t, az, polar) {
  const i = interval(t.az, az),
    j = interval(t.polar, polar);
  const v = (polar - t.polar[j]) / (t.polar[j + 1] - t.polar[j]);
  return lerp(
    lerp(t.db[i][j], t.db[i][j + 1], v),
    lerp(t.db[i + 1][j], t.db[i + 1][j + 1], v),
    (az - t.az[i]) / (t.az[i + 1] - t.az[i])
  );
}
// Restricted reader for the planner's 512-byte-sector BIFF8 string workbooks.
function readAnt(bytes) {
  const fail = () => {
    throw Error('Unsupported antenna workbook');
  };
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
  const h = view(bytes),
    u = (v, i) => v.getUint32(i, true),
    w = (v, i) => v.getUint16(i, true);
  if (u(h, 0) !== 0xe011cfd0 || u(h, 4) !== 0xe11ab1a1 || w(h, 30) !== 9 || u(h, 44) > 109) fail();
  const fat = [];
  function sector(i) {
    if (i >= bytes.length / 512 - 1) fail();
    return bytes.subarray((i + 1) * 512, (i + 2) * 512);
  }
  for (let i = 0; i < u(h, 44); i++) {
    let s = view(sector(u(h, 76 + i * 4)));
    for (let j = 0; j < 512; j += 4) fat.push(u(s, j));
  }
  const chain = (start) => {
    let seen = new Set(),
      out = new Uint8Array(bytes.length),
      n = 0;
    for (let i = start; i !== 0xfffffffe; i = fat[i]) {
      if (!Number.isInteger(i) || seen.has(i) || i >= fat.length) fail();
      seen.add(i);
      out.set(sector(i), n);
      n += 512;
    }
    return out.subarray(0, n);
  };
  const directory = chain(u(h, 48)),
    dir = view(directory);
  let book;
  for (let i = 0; i < directory.length; i += 128) {
    if (new TextDecoder('utf-16le').decode(directory.subarray(i, i + 16)) === 'Workbook') {
      book = chain(u(dir, i + 116)).subarray(0, u(dir, i + 120));
      break;
    }
  }
  if (!book) fail();
  const b = view(book),
    parts = [],
    rows = [];
  let collecting = false;
  for (let k = 0; k + 4 <= book.length;) {
    let id = w(b, k),
      n = w(b, k + 2);
    k += 4;
    if (k + n > book.length) fail();
    collecting = id === 252 || (collecting && id === 60);
    if (collecting) parts.push(book.subarray(k, k + n));
    if (id === 253 && n === 10) {
      let r = w(b, k),
        c = w(b, k + 2);
      if (r >= 587 || c >= 16) fail();
      (rows[r] ??= [])[c] = u(b, k + 6);
    }
    k += n;
  }
  if (!parts.length || rows.length !== 587) fail();
  let part = 0,
    pos = 8;
  function byte() {
    if (pos === parts[part].length) {
      pos = 0;
      if (++part >= parts.length) fail();
    }
    return parts[part][pos++];
  }
  const strings = [],
    total = u(view(parts[0]), 4);
  if (total > 10000) fail();
  for (let i = 0; i < total; i++) {
    let len = byte() + 256 * byte(),
      wide = byte(),
      str = '';
    if (wide > 1 || len > 512) fail();
    for (let j = 0; j < len; j++) {
      if (pos === parts[part].length) wide = byte();
      str += String.fromCharCode(byte() + (wide ? 256 * byte() : 0));
    }
    strings.push(str);
  }
  function cell(r, c) {
    let s = strings[rows[r]?.[c]];
    if (!s?.trim()) fail();
    return Number(s);
  }
  const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  // Signed sweep rows become polar angles; the other half is rotated by 180°.
  return seq(21, (k) => {
    let r = k * 28;
    for (let i = 0; i < 25; i++) if (cell(r + 2 + i, 1) !== i * 15 - 180) fail();
    for (let j = 0; j < 13; j++) if (cell(r, j + 2) !== j * 15) fail();
    return {
      mhz: cell(r, 0),
      az: seq(25, (i) => 15 * i - 180),
      polar: seq(13, (j) => 15 * j),
      db: seq(25, (i) => seq(13, (j) => cell(r + 14 + (i < 12 ? -j : j), 2 + (i === 24 ? 12 : i % 12))))
    };
  });
}
export function parsePatterns(bytes) {
  if (bytes.length > 2097152) throw Error('Antenna file exceeds 2 MiB');
  let data = bytes[0] === 208 ? readAnt(bytes) : JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(data)) data = [data];
  if (!data.length || data.length > 64) throw Error('Expected 1 to 64 antenna tables');
  data.forEach(validateTable);
  if (new Set(data.map((t) => t.mhz)).size !== data.length) throw Error('Duplicate frequency');
  return data.sort((a, b) => a.mhz - b.mhz);
}
export function correction(a, band, dx, dy, dz) {
  if (!a.mount || a.mode === 'off') return 0;
  const d = Math.hypot(dx, dy, dz);
  if (!d) return 0;
  const yaw = a.yaw * rad,
    along = dx * Math.sin(yaw) - dy * Math.cos(yaw),
    right = dx * Math.cos(yaw) + dy * Math.sin(yaw);
  const wall = a.mount === 'wall',
    polar = Math.acos(clamp((wall ? along : -dz) / d, -1, 1)) / rad;
  const table = a.mode === 'auto' && a.tables?.[band];
  if (table) return interpolate(table, Math.atan2(right, wall ? dz : along) / rad, polar);
  const q = polar / 30,
    i = Math.min(5, Math.floor(q)),
    values = profiles[a.mount][band];
  return lerp(values[i], values[i + 1], q - i);
}

export function modelKey(model) {
  return String(model || '')
    .trim()
    .toUpperCase()
    .replace(/\s+V\d+(?:\.\d+)*$/, '');
}

export function frequency(b, ch) {
  return b ? 5000 + 5 * ch : ch === 14 ? 2484 : 2407 + 5 * ch;
}

export function nearest(tables, band, channel) {
  const target = frequency(band, channel);
  let best = null;
  for (const table of tables || []) {
    if (table.mhz > 4000 !== !!band) continue;
    const diff = Math.abs(table.mhz - target);
    if (
      !best ||
      diff < Math.abs(best.mhz - target) ||
      (diff === Math.abs(best.mhz - target) && table.mhz < best.mhz)
    )
      best = table;
  }
  return best;
}
