import {
  MAX_FILE,
  check,
  validate,
  copy,
  allAPs,
  num,
  uid,
  project,
  floor,
  apAt,
  materials,
  LIMIT,
  length
} from './project.js';

export const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
const pixels = (w, h) => {
  check(num(w, 1, 32768) && num(h, 1, 32768) && w * h <= 16000000, 'Image exceeds 16 megapixels');
  return [w, h];
};
export function inspectImage(bytes) {
  check(bytes.length <= MAX_FILE && bytes.length >= 24, 'Expected PNG or JPEG up to 20 MiB');
  const read = view(bytes);
  if (
    read.getUint32(0) === 0x89504e47 &&
    read.getUint32(4) === 0x0d0a1a0a &&
    read.getUint32(8) === 13 &&
    read.getUint32(12) === 0x49484452
  ) {
    return { type: 'image/png', size: pixels(read.getUint32(16), read.getUint32(20)) };
  }
  if (read.getUint16(0) === 0xffd8) {
    let k = 2;
    while (k + 9 < bytes.length && bytes[k] === 255) {
      if (bytes[k + 1] === 255) {
        k++;
        continue;
      }
      const mark = bytes[k + 1],
        size = read.getUint16(k + 2);
      if (size < 2 || k + 2 + size > bytes.length || mark === 218) break;
      if ([192, 193, 194].includes(mark) && size >= 8) {
        return { type: 'image/jpeg', size: pixels(read.getUint16(k + 7), read.getUint16(k + 5)) };
      }
      k += size + 2;
    }
  }
  throw Error('Expected PNG or JPEG up to 20 MiB');
}
export async function decodeImage(bytes) {
  const { type } = inspectImage(bytes);
  const blob = new Blob([bytes], { type });
  const image = await createImageBitmap(blob);
  try {
    return { blob, pixels: pixels(image.width, image.height) };
  } finally {
    image.close();
  }
}

// PDF.js is served by LuCI with the package. Render page pixels only. Neither
// document actions, embedded files, links, forms nor a viewer are instantiated.
function vectorLines(pdf, ops, viewport) {
  const lines = [],
    stack = [];
  let matrix = viewport.transform;
  for (let i = 0; i < ops.fnArray.length && lines.length < 6000; i++) {
    const op = ops.fnArray[i],
      args = ops.argsArray[i];
    if (op === pdf.OPS.save) stack.push(matrix);
    if (op === pdf.OPS.restore) matrix = stack.pop() || viewport.transform;
    if (op === pdf.OPS.transform) matrix = pdf.Util.transform(matrix, args);
    if (op !== pdf.OPS.constructPath) continue;
    const data = args[1]?.[0];
    if (!data?.length) continue;
    const point = (x, y) => [x * matrix[0] + y * matrix[2] + matrix[4], x * matrix[1] + y * matrix[3] + matrix[5]];
    let start = null,
      last = null;
    for (let n = 0; n < data.length && lines.length < 6000;) {
      const kind = data[n++];
      if (kind === 0) {
        start = last = point(data[n++], data[n++]);
        continue;
      }
      if (kind === 2 || kind === 3) {
        n += kind === 2 ? 4 : 2;
        last = point(data[n++], data[n++]);
        continue;
      }
      if (kind !== 1 && kind !== 4) break;
      const next = kind === 4 ? start : point(data[n++], data[n++]);
      if (last && next && length(next, last) > 10) lines.push({ a: last, b: next });
      last = next;
    }
  }
  return lines;
}
export async function pdfPage(bytes, select) {
  check(bytes.length <= MAX_FILE && utf8(bytes.slice(0, 5)) === '%PDF-', 'Invalid PDF');
  const pdf = await import('./vendor/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js', import.meta.url).href;
  const job = pdf.getDocument({
    data: bytes,
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
    isEvalSupported: false,
    disableFontFace: true,
    enableHWA: false,
    disableWorkerRendering: true,
    maxImageSize: 16000000,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    stopAtErrors: true
  });
  try {
    const doc = await job.promise;
    check(doc.numPages <= 50, 'PDF exceeds 50 pages');
    const n = doc.numPages > 1 ? await select(doc.numPages) : 1;
    if (!n) return null;
    check(Number.isInteger(n) && num(n, 1, doc.numPages));
    const page = await doc.getPage(n),
      orig = page.getViewport({ scale: 1 });
    const factor = Math.min(3, 3600 / Math.max(orig.width, orig.height));
    const viewport = page.getViewport({ scale: factor });
    const [w, h] = pixels(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const options = { annotationMode: pdf.AnnotationMode.DISABLE };
    const lines = vectorLines(pdf, await page.getOperatorList(options), viewport);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, ...options }).promise;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    check(blob && blob.size <= MAX_FILE, 'Image exceeds 20 MiB');
    return { blob, pixels: [w, h], lines };
  } finally {
    await job.destroy();
  }
}
export async function drawing(file, select) {
  check(file.size <= MAX_FILE, 'Drawing exceeds 20 MiB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return bytes[0] === 37 ? pdfPage(bytes, select) : decodeImage(bytes);
}

const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function crc32(data) {
  let n = -1;
  for (const byte of data) n = (n >>> 8) ^ table[(n ^ byte) & 255];
  return (n ^ -1) >>> 0;
}
async function expand(data, size) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader(),
    out = new Uint8Array(size);
  let pos = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      check(value.length <= size - pos, 'Archive expanded beyond its declared size');
      out.set(value, pos);
      pos += value.length;
    }
    check(pos === size);
    return out;
  } finally {
    await reader.cancel();
  }
}
// Narrow reader for the three JSON records and embedded PNG/JPEG artwork.
// No entry is written to a pathname. Do not follow local or remote references.
export async function archive(bytes) {
  const fail = 'Invalid or unsupported planning archive';
  check(bytes.length >= 22 && bytes.length <= MAX_FILE, fail);
  const v = view(bytes),
    u = (k) => v.getUint32(k, true),
    w = (k) => v.getUint16(k, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u(end) !== 0x06054b50) end--;
  check(end >= 0 && u(end) === 0x06054b50 && end + 22 + w(end + 20) === bytes.length && u(end + 4) === 0, fail);
  const count = w(end + 10),
    start = u(end + 16);
  check(count >= 3 && count <= 96 && w(end + 8) === count && u(end + 12) + start === end, fail);
  const records = new Map(),
    spans = [];
  let pos = start,
    total = 0;
  for (let i = 0; i < count; i++) {
    check(pos + 46 <= end && u(pos) === 0x02014b50, fail);
    const flags = w(pos + 8),
      method = w(pos + 10),
      crc = u(pos + 16),
      packed = u(pos + 20),
      size = u(pos + 24);
    const len = w(pos + 28),
      offset = u(pos + 42),
      name = utf8(bytes.subarray(pos + 46, pos + 46 + len));
    check(
      (flags & ~0x80e) === 0 &&
        [0, 8].includes(method) &&
        !records.has(name) &&
        /^(?:project(?:structure|data)?\.json|images\/(?:[a-zA-Z0-9_-]{1,120}(?:\.(?:png|jpe?g))?)?)$/.test(name) &&
        u(pos + 38) >>> 28 !== 10 &&
        w(pos + 34) === 0,
      fail
    );
    total += size;
    check(size <= (name.startsWith('images/') ? MAX_FILE : 4 * 1024 * 1024) && total <= 48 * 1024 * 1024, fail);
    check(
      offset + 30 <= start &&
        u(offset) === 0x04034b50 &&
        w(offset + 6) === flags &&
        w(offset + 8) === method &&
        w(offset + 26) === len &&
        utf8(bytes.subarray(offset + 30, offset + 30 + len)) === name,
      fail
    );
    const k = offset + 30 + len + w(offset + 28);
    check(k + packed <= start && !spans.some(([s, e]) => s < k + packed && e > offset), fail);
    spans.push([offset, k + packed]);
    let data = bytes.subarray(k, k + packed);
    if (method === 8) data = await expand(data, size);
    check(data.length === size && crc32(data) === crc, fail);
    if (name !== 'images/' && name.startsWith('images/')) inspectImage(data);
    records.set(name, data);
    pos += 46 + len + w(pos + 30) + w(pos + 32);
  }
  check(pos === end, fail);
  return records;
}

function pageIndex(tree) {
  const order = [],
    todo = [tree];
  let n = 0;
  while (todo.length) {
    const obj = todo.shift();
    check(++n <= 4096 && obj && typeof obj === 'object');
    if (obj.pageId) {
      check(typeof obj.pageId === 'string' && !order.includes(obj.pageId), 'Duplicate or invalid project ID');
      order.push(obj.pageId);
    }
    for (const key of ['subPages', 'subNodes'])
      if (obj[key] != null) {
        check(Array.isArray(obj[key]) && obj[key].length <= 4096);
        todo.push(...obj[key]);
      }
  }
  return order;
}
const label = (value, fallback = '') =>
  String(value || fallback)
    .trim()
    .replace(/[\x00-\x1f]/g, ' ')
    .slice(0, 80);
export async function migrate(records) {
  function read(path, empty) {
    check(records.has(path), 'Invalid or unsupported planning archive');
    const text = utf8(records.get(path)).trim();
    return text ? JSON.parse(text) : empty;
  }
  const meta = read('project.json'),
    order = pageIndex(read('projectstructure.json', {}));
  const pages = read('projectdata.json', []);
  check(meta && typeof meta === 'object' && Array.isArray(pages) && pages.length <= LIMIT.floors);
  const p = project(label(meta.projectName)),
    images = new Map(),
    warnings = new Set(),
    seen = new Set();
  const warn = (msg) => warnings.add(msg);
  if (!pages.length) warn('Empty project');
  else p.floors = [];
  pages.sort((a, b) => order.indexOf(a.pageId) - order.indexOf(b.pageId));
  let totalPixels = 0;
  for (const page of pages) {
    check(
      typeof page.pageId === 'string' && page.pageId && !seen.has(page.pageId),
      'Duplicate or invalid project ID'
    );
    seen.add(page.pageId);
    const f = floor(label(page.pageName, seen.size + 'F'));
    p.floors.push(f);
    check([0, 1, 2, 3].includes(page.envType ?? 0), 'Outdoor scenes are not supported');
    f.environment = [1, 0, 2, 3][page.envType ?? 0];
    const walls = page.obstacledata || [],
      aps = page.apdata || [];
    check(Array.isArray(walls) && walls.length <= LIMIT.walls && Array.isArray(aps) && aps.length <= LIMIT.aps);
    let w = 0,
      h = 0;
    if (page.imageId) {
      check(typeof page.imageId === 'string' && /^[\w-]{1,120}(?:\.(?:png|jpe?g))?$/.test(page.imageId));
      const paths = ['', '.png', '.jpg', '.jpeg']
        .map((s) => 'images/' + page.imageId + s)
        .filter((path) => records.has(path));
      check(paths.length <= 1);
      if (paths.length) {
        const image = records.get(paths[0]),
          info = inspectImage(image);
        totalPixels += info.size[0] * info.size[1];
        check(totalPixels <= 64000000, 'Combined images exceed 64 megapixels');
        const result = await decodeImage(image);
        f.image = uid();
        f.pixels = result.pixels;
        [w, h] = f.pixels;
        images.set(f.image, result);
      } else warn('Missing background image');
    }
    const record = (x, y) => {
      check(num(x, 0, 100000) && num(y, 0, 100000));
      if (f.pixels) check(x <= w && y <= h, 'Objects outside the drawing');
      w = Math.max(x, w);
      h = Math.max(y, h);
    };
    let count = 0;
    for (const o of walls) {
      const q = o.points;
      check(Array.isArray(q) && q.length >= 4 && !(q.length % 2));
      count += q.length / 2 - 1;
      check(count <= LIMIT.walls);
      for (let i = 0; i < q.length; i += 2) record(q[i], q[i + 1]);
    }
    for (const a of aps) record(a.x, a.y);
    const calibrated = num(page.scale, 1e-7, 10);
    if (!calibrated) warn('Check the scale before predicting coverage');
    const factor = calibrated ? page.scale : 18 / Math.max(w, h, 1);
    f.width = w ? w * factor : 18;
    f.depth = h ? h * factor : 10;
    f.scale = calibrated ? page.scale : null;
    f.source = 'imported';
    for (const o of walls) {
      const q = o.points,
        defined = num(o.twoWeaken, 0, 80) && num(o.fiveWeaken, 0, 80);
      const idx = materials.findIndex((m) => m[2] === o.twoWeaken && m[3] === o.fiveWeaken && m[1] === o.thickness);
      for (let i = 2; i < q.length; i += 2) {
        const a = [q[i - 2] * factor, q[i - 1] * factor],
          b = [q[i] * factor, q[i + 1] * factor];
        if (length(a, b) <= 0.00001) continue;
        const wall = { id: uid(), a, b, source: 'imported', material: defined ? (idx === -1 ? 12 : idx) : 11 };
        if (defined) wall.loss = [o.twoWeaken, o.fiveWeaken];
        else warn('Missing wall attenuation');
        f.walls.push(wall);
      }
    }
    for (const src of aps) {
      const mount = [2, 4].includes(src.currentInstallType)
        ? 'wall'
        : src.currentInstallType === 1
          ? 'ceiling'
          : null;
      if (!mount) warn('Check the AP mounting type');
      const a = apAt(src.x * factor, src.y * factor, label(src.model, 'AP'), mount);
      a.name = label(src.name);
      if (num(src.height, 0, 60)) a.z = src.height;
      f.height = Math.max(f.height, a.z);
      if (Number.isFinite(src.theta)) a.yaw = ((src.theta % 360) + 360) % 360;
      for (const [i, tag] of ['2', '5'].entries()) {
        const r = a.radios[i],
          channel = Number(src['channel' + tag]),
          power = src['power' + tag];
        if (i && src.support5 === false) {
          r.enabled = false;
          continue;
        }
        if (Number.isInteger(channel) && num(channel, i ? 32 : 1, i ? 177 : 14)) r.channel = channel;
        else warn('Check missing channel or power values');
        if (num(power, -10, 40)) r.power = power;
        else warn('Check missing channel or power values');
      }
      f.aps.push(a);
    }
    if (page.areadata?.length) warn('Redraw custom coverage regions');
    if (seen.size === 1)
      for (const [b, v] of [page.minDbm2, page.minDbm5].entries()) if (num(v, -120, -10)) p.cut[b] = v;
  }
  if (order.some((id) => !seen.has(id))) warn('Missing page reference');
  if (p.floors.length > 1) warn('Check floor order and alignment');
  return { p: validate(p), images, warnings: [...warnings] };
}

export function portable(p, privateData = false, includeImages = false) {
  const out = copy(p);
  out.id = uid();
  out.revision = 0;
  out.origin = null;
  const aliases = new Map(allAPs(out).map((a) => [a.id, uid()]));
  if (!privateData) out.name = '';
  for (const [i, f] of out.floors.entries()) {
    if (!includeImages) f.image = null;
    if (!privateData) {
      f.name = i + 1 + 'F';
      f.id = uid();
      f.version = 1;
      if (f.image) f.image = uid();
      for (const obj of [...f.walls, ...f.drafts, ...f.zones, ...f.candidates, ...f.samples]) obj.id = uid();
      for (const a of f.aps) {
        a.name = '';
        a.id = aliases.get(a.id);
      }
      for (const z of f.zones) z.name = '';
      for (const s of f.samples) {
        s.terminal = '';
        s.bssid = '';
        s.at = 0;
        if (s.ap) s.ap = aliases.get(s.ap);
      }
    }
    for (const a of f.aps) a.identity = null;
  }
  return validate(out);
}

export async function exportProject(p, images, privateData = false, includeImages = false) {
  const clean = portable(p, privateData, includeImages);
  if (!includeImages) {
    const blob = new Blob([JSON.stringify(clean)], { type: 'application/json' });
    check(blob.size <= MAX_FILE, 'Project exceeds 20 MiB');
    return blob;
  }
  const assets = Object.create(null);
  let size = 0;
  for (const [i, f] of clean.floors.entries())
    if (f.image) {
      const blob = images.get(p.floors[i].image)?.blob;
      check(blob, 'Missing background image');
      size += blob.size;
      check(size <= MAX_FILE * 0.75, 'Project exceeds 20 MiB');
      assets[f.image] = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
  const blob = new Blob([JSON.stringify({ project: clean, assets })], { type: 'application/json' });
  check(blob.size <= MAX_FILE, 'Project exceeds 20 MiB');
  return blob;
}

export async function importProject(file) {
  check(file.size <= MAX_FILE, 'Project exceeds 20 MiB');
  const raw = new Uint8Array(await file.arrayBuffer());
  if (raw[0] === 80 && raw[1] === 75) return migrate(await archive(raw));
  const source = JSON.parse(utf8(raw));
  const p = validate(source.project || source),
    images = new Map();
  let total = 0;
  // Native imports also start detached. A file cannot opt in to existing
  // identities, IndexedDB namespaces or a revision on the controller.
  p.id = uid();
  p.origin = null;
  p.revision = 0;
  for (const a of allAPs(p)) a.identity = null;
  for (const f of p.floors)
    if (f.image) {
      const encoded = source.assets?.[f.image];
      check(typeof encoded === 'string', 'Missing background image');
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const result = await decodeImage(bytes);
      total += result.pixels[0] * result.pixels[1];
      check(total <= 64000000, 'Combined images exceed 64 megapixels');
      check(result.pixels[0] === f.pixels?.[0] && result.pixels[1] === f.pixels?.[1]);
      f.image = uid();
      images.set(f.image, result);
    }
  return { p, images, warnings: [] };
}
