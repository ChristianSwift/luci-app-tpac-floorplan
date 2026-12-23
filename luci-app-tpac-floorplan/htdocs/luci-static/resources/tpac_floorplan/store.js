import { copy, validate, materialLoss, fitted, allAPs, check } from './project.js';

// A transaction owns both the geometry and the matching image blobs.
// No IndexedDB database is opened until a user explicitly saves or loads.
export async function local(user, action, id, p, images) {
  check(user, 'Local storage needs a signed-in LuCI user');
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('tpac-floorplans-v1-' + encodeURIComponent(user), 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('projects');
      open.result.createObjectStore('titles');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    const writing = ['save', 'delete'].includes(action);
    return await new Promise((resolve, reject) => {
      const tr = db.transaction(['projects', 'titles'], writing ? 'readwrite' : 'readonly');
      const projects = tr.objectStore('projects'),
        titles = tr.objectStore('titles');
      let request;
      if (action === 'list') request = titles.getAll();
      else if (action === 'load') request = projects.get(id);
      else if (action === 'delete') {
        projects.delete(id);
        titles.delete(id);
      } else if (action === 'save') {
        const assets = new Map();
        for (const f of validate(p).floors)
          if (f.image) {
            check(images.get(f.image)?.blob, 'Missing background image');
            assets.set(f.image, images.get(f.image));
          }
        projects.put({ p, images: assets }, id);
        titles.put({ name: p.name, id, updated: Date.now(), floors: p.floors.length }, id);
      }
      tr.oncomplete = () => resolve(request?.result);
      tr.onabort = () => reject(tr.error);
      tr.onerror = () => reject(tr.error);
    });
  } finally {
    db.close();
  }
}

// Undo snapshots do not duplicate image pixels or immutable antenna tables.
export function snapshot(p) {
  return { ...copy({ ...p, patterns: {} }), patterns: { ...p.patterns } };
}
export class Journal {
  constructor(p, images = new Map()) {
    this.p = p;
    this.images = images;
    this.back = [];
    this.forward = [];
  }
  commit(before) {
    try {
      validate(this.p);
    } catch (e) {
      this.p = before;
      throw e;
    }
    this.back.push(before);
    this.forward = [];
    if (this.back.length > 32) this.back.shift();
    this.gc();
  }
  step(undo) {
    const [from, to] = undo ? [this.back, this.forward] : [this.forward, this.back];
    if (!from.length) return false;
    to.push(snapshot(this.p));
    const { id, revision, origin } = this.p;
    this.p = Object.assign(from.pop(), { id, revision, origin });
    return true;
  }
  gc() {
    const keep = new Set([...this.back, this.p, ...this.forward].flatMap((p) => p.floors.map((f) => f.image)));
    for (const id of this.images.keys()) if (!keep.has(id)) this.images.delete(id);
  }
}

export function payload(p, matrix, name, geometry, scheduled = false) {
  check(p.floors.every(fitted), 'Calibrate the drawing first');
  const refs = new Set(matrix.map((row) => row.identity));
  check(matrix.length && refs.size <= 32, 'Place between 1 and 32 managed APs');
  const out = {
    schema: 1,
    name,
    scheduled,
    matrix,
    calibration: p.calibration.map(({ points, offset, exponent }) => ({ points, offset, exponent }))
  };
  if (geometry)
    out.geometry = p.floors.map((f) => ({
      width: f.width,
      depth: f.depth,
      height: f.height,
      scale: f.scale,
      slab: f.slab,
      anchors: f.anchors,
      environment: f.environment,
      walls: f.walls.map((w) => [...w.a, ...w.b, w.material, ...materialLoss(w)]),
      zones: f.zones.map((z) => [z.kind, ...z.a, ...z.b]),
      aps: f.aps
        .filter((a) => refs.has(a.identity))
        .map((a) => [a.identity, a.x, a.y, Math.min(a.z, f.height), a.mount, a.yaw])
    }));
  return out;
}
export function applyPreview(p, rows) {
  const next = snapshot(p);
  for (const a of allAPs(next)) {
    if (!a.identity) continue;
    const row = rows.find((r) => r.identity === a.identity);
    if (!row || !['ready', 'unchanged'].includes(row.state)) continue;
    for (const s of row.suggestions || []) {
      if (!s.deferred && s.proposal) Object.assign(a.radios[s.number - 1], s.proposal);
    }
  }
  return next;
}

export function compute(op, data, timeout = 30000) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const id = ++compute.seq;
  let stop;
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject, Error('Calculation timed out. Reduce the drawing size')), timeout);
    function done(fn, v) {
      clearTimeout(timer);
      worker.terminate();
      fn(v);
    }
    stop = () => done(resolve, null);
    worker.onmessage = (event) => {
      if (event.data.id !== id) return;
      if (event.data.error) done(reject, Error(event.data.error));
      else done(resolve, event.data.result);
    };
    worker.onerror = () => done(reject, Error('Cannot start the planning worker'));
    worker.postMessage({ id, op, ...data });
  });
  return { stop, promise };
}
compute.seq = 0;
