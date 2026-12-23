import './runtime.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  project,
  validate,
  example,
  uid,
  apAt
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/project.js';
import { trace } from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/trace.js';
import {
  archive,
  inspectImage,
  migrate,
  importProject,
  exportProject
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/files.js';
import {
  recommend,
  calibrate,
  offsets
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/analysis.js';
import { prepare } from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/model.js';
const zip = (mode) => new Uint8Array(execFileSync('python3', ['tests/fixtures.py', mode]));
test('signed paths, unexpected entries, duplicate IDs and bad CRC never import', async () => {
  for (const mode of ['path', 'external', 'duplicate'])
    await assert.rejects(async () => migrate(await archive(zip(mode))));
  const z = zip('stored');
  z[50] ^= 4;
  await assert.rejects(archive(z));
  assert.throws(() => inspectImage(new Uint8Array(25)));
  const png = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 32, 0, 0, 0, 32, 0
  ]);
  assert.throws(() => inspectImage(png), /16 mega/);
});
test('compressed and stored multi-page projects, no implicit adoption', async () => {
  for (const mode of ['stored', 'good']) {
    const { p, warnings } = await migrate(await archive(zip(mode)));
    assert.equal(p.name, '测试住宅');
    assert.equal(p.floors.length, 2);
    const [f, g] = p.floors;
    assert.equal(g.scale, null);
    assert.equal(f.environment, 1);
    assert.equal(f.width, 10);
    assert.equal(f.walls.length, 2);
    assert.deepEqual(f.walls[0].loss, [4, 7]);
    assert.equal(f.walls[0].material, 1);
    assert.equal(f.aps[0].z, 2.25);
    assert.equal(f.aps[0].x, 5);
    assert.equal(f.aps[0].identity, null);
    assert.equal(f.aps[0].radios[1].channel, 44);
    assert.ok(warnings.includes('Missing background image'));
  }
  const { p } = await migrate(await archive(zip('empty')));
  assert.equal(p.floors.length, 1);
});
test('plan export privacy, stale ID protection and schema limits', async () => {
  const p = example();
  const f = p.floors[0],
    a = f.aps[0];
  a.identity = '00:01:02:03:04:05';
  a.name = 'Private AP';
  f.name = 'Private Level';
  a.id = 'PrivateAP';
  f.samples.push({
    id: 'PrivateSample',
    x: 2,
    y: 3,
    band: 0,
    rssi: -59,
    ap: a.id,
    bssid: '00:01:02:03:04:05',
    terminal: 'Private',
    at: 1201,
    uplink: false,
    holdout: true,
    power: 20,
    channel: 1,
    bias: 0
  });
  p.revision = 5;
  const blob = await exportProject(p);
  assert.doesNotMatch(await blob.text(), /00:01|Private/);
  const clean = (await importProject(blob)).p;
  assert.notEqual(clean.id, p.id);
  assert.equal(clean.floors[0].aps[0].identity, null);
  assert.equal(clean.revision, 0);
  assert.equal(clean.floors[0].width, f.width);
  assert.notEqual(clean.floors[0].id, f.id);
  assert.equal(clean.floors[0].samples[0].ap, clean.floors[0].aps[0].id);
  assert.equal(clean.floors[0].samples[0].at, 0);
  assert.throws(() => validate({ ...p, id: '__proto__' }));
  assert.throws(() => validate({ ...p, id: 'constructor' }));
  assert.equal((await importProject(new Blob([JSON.stringify(p)]))).p.floors[0].aps[0].identity, null);
  f.aps[1].identity = a.identity;
  assert.throws(() => validate(p));
  f.aps[1].identity = null;
  assert.throws(() => validate({ ...p, schema: 2 }));
  assert.throws(() => validate({ ...p, script: '' }));
  f.aps[0].x = NaN;
  assert.throws(() => validate(p));
});
test('wall extraction merges strokes, preserves a door gap, keeps oblique vector and no furniture', () => {
  const w = 400,
    h = 220,
    pixels = new Uint8Array(w * h * 4).fill(255);
  for (const y of [39, 40, 43])
    for (let x = 20; x < 370; x++) if (x < 173 || x > 196) pixels.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (let i = 0; i < 9; i++) pixels.fill(0, (190 * w + 12 + i) * 4, (190 * w + 12 + i) * 4 + 3);
  const result = trace(pixels, w, h, { width: 20, depth: 11, lines: [{ a: [50, 50], b: [220, 140] }] });
  assert.equal(result.length, 3);
  assert.ok(result.some((s) => s.a[1] !== s.b[1]));
  assert.ok(result.every((s) => s.material === 11));
});
test('recommendations use only wired, eligible points, keep real APs and enforce budget', () => {
  const p = project(),
    f = p.floors[0];
  p.goal[1] = -42;
  for (const x of [1, 7, 14]) f.candidates.push({ x, y: 5, id: uid() });
  f.zones = [{ id: uid(), name: '', a: [0, 0], b: [4, 10], kind: 'block' }];
  const before = JSON.stringify(p),
    r = recommend(p, 1, 1);
  assert.equal(r.denied.length, 1);
  assert.equal(r.coverage.sites.length, 1);
  assert.ok(r.coverage.sites[0].ap.x >= 4);
  assert.ok(r.coverage.good > 0);
  assert.equal(JSON.stringify(p), before);
  assert.throws(() => recommend(p, 1, 99));
});
test('independent validation, per-terminal bias and uplink exclusion', () => {
  const p = project(),
    f = p.floors[0],
    a = apAt(0, 1);
  f.aps.push(a);
  const ctx = prepare(p, f, 0);
  for (let i = 1; i <= 9; i++) {
    const v = ctx.signal(ctx.txs[0], i, 1);
    f.samples.push({
      id: uid(),
      ap: a.id,
      x: i,
      y: 1,
      band: 0,
      rssi: v - 5,
      at: 123,
      terminal: 'a',
      bssid: '',
      channel: 1,
      power: 18,
      bias: 0,
      holdout: i > 6,
      uplink: false
    });
  }
  f.samples.push({ ...f.samples[0], id: uid(), rssi: -90, uplink: true });
  const fit = calibrate(validate(p), 0);
  assert.equal(fit.cal.points, 6);
  assert.equal(fit.validation, true);
  assert.equal(fit.cal.offset, -5);
  assert.equal(fit.before.p90, 5);
  assert.equal(fit.after.p90, 0);
  f.samples.push({ ...f.samples[0], id: uid(), terminal: 'b', rssi: f.samples[0].rssi + 3 });
  assert.equal(offsets(p, 0, 'a').length, 0);
  f.samples[0].bssid = '02:00:00:00:00:aa';
  f.samples.at(-1).bssid = '02:00:00:00:00:AA';
  assert.equal(offsets(p, 0, 'a')[0].bias, -3);
  f.samples.at(-1).at += 31;
  assert.equal(offsets(p, 0, 'a').length, 0);
  f.samples.at(-1).at -= 31;
  f.samples.push({ ...f.samples[0], id: uid(), x: 1.12, holdout: true });
  assert.equal(offsets(p, 0, 'a').length, 0);
  assert.equal(calibrate(p, 0).cal.points, 5);
  p.calibration[0].offset = -4;
  assert.equal(calibrate(p, 0).before.p90, 1);
  f.samples = Array.from({ length: 6 }, (_, i) => ({ ...f.samples[0], id: uid(), x: 1 + i * 0.01 }));
  assert.equal(calibrate(p, 0).count, 1);
});
test('raster oblique walls, doorway preservation and opt-in material from a color key', () => {
  const w = 560,
    h = 400,
    pixels = new Uint8Array(w * h * 4).fill(255);
  const blue = (x, y) => pixels.set([19, 60, 152, 255], 4 * (y * w + x));
  for (let x = 20; x < 360; x++)
    if (x < 160 || x >= 201) for (let j = -2; j <= 2; j++) blue(x, Math.round(x * 0.66) + 52 + j);
  for (let y = 26; y < 328; y++) for (let j = -3; j <= 3; j++) blue(520 - Math.floor(y * 0.35) + j, y);
  const options = { width: 28, depth: 20, color: [19, 60, 152], material: 4 };
  const result = trace(pixels, w, h, options);
  assert.equal(result.length, 3);
  assert(result.every((s) => s.material === 4 && s.source === 'legend' && s.confidence < 0.9));
  assert(result.every((s) => s.b[0] < 8.4 || s.a[0] >= 9.95));
  assert.equal(trace(pixels, w, h, { ...options, diagonal: false }).length, 0);
  assert.equal(trace(pixels, w, h, { ...options, color: [100, 0, 0] }).length, 0);
});
