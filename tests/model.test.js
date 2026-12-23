import './runtime.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  project,
  floor,
  example,
  validate,
  apAt,
  aligned,
  split,
  rescale,
  uid
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/project.js';
import {
  modelKey,
  nearest,
  parsePatterns,
  correction
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/antenna.js';
import {
  coverage,
  prepare,
  inspect,
  matrix,
  block,
  intersects
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/model.js';
import { readFileSync } from 'node:fs';
function basic() {
  const p = project(),
    f = p.floors[0],
    a = apAt(2, 5);
  f.aps = [a];
  f.environment = 1;
  a.mode = 'off';
  a.z = 1;
  a.radios[0].power = 20;
  return { p, f, a };
}
const close = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) < t, a + ' ≠ ' + b);
function wall(f, a = [6, 0], b = [6, 10], material = 1) {
  const w = { id: uid(), a, b, material };
  f.walls.push(w);
  return w;
}
test('10 m reference and 120 mm brick at 2.4 and 5 GHz', () => {
  const { p, f } = basic();
  p.diffract = false;
  function measure(b) {
    return inspect(prepare(validate(p), f, b), 12, 5).best.value;
  }
  close(measure(0), -40.58);
  close(measure(1), -43.47);
  wall(f);
  close(measure(0), -44.58);
  close(measure(1), -50.47);
});
test('wall vertices, double lines, grazing and doors', () => {
  const { p, f } = basic();
  p.diffract = false;
  const at = () => inspect(prepare(p, f, 0), 12, 5).best;
  wall(f, [4, 3], [6, 5]);
  wall(f, [6, 5], [7, 3]);
  close(at().loss, 0);
  wall(f, [6, 5], [6, 7]);
  wall(f, [6, 2], [6, 7]);
  close(at().loss, 4);
  f.walls = [];
  const w = wall(f);
  f.walls = split(w, [6, 5], 1, 5);
  close(at().loss, 3);
  f.walls[1].material = 10;
  close(at().loss, 0);
  f.walls[1].material = 11;
  assert.ok(at().low < at().value && at().high > at().value);
});
test('diffraction can improve a shadow but must use a free tip', () => {
  const { p, f } = basic();
  const w = wall(f, [6, 0], [6, 5.04], 2);
  const probe = () => inspect(prepare(p, f, 1), 12, 5).best;
  assert.ok(probe().edge && probe().value > probe().straight);
  wall(f, w.b, [6, 10], 2);
  assert.equal(probe().edge, null);
});
test('indoor AP movement, clipping, coverage and display floor are independent', () => {
  const p = validate(example()),
    f = p.floors[0];
  const a = coverage(p, f.id, 1);
  p.cut[1] = -15;
  const b = coverage(p, f.id, 1);
  assert.equal(a.good, b.good);
  assert.deepEqual(a.heat, b.heat);
  f.zones.push({ id: uid(), name: '', kind: 'exclude', a: [0, 0], b: [8, 9] });
  close(coverage(p, f.id, 1, 10000).area, 72, 1);
  assert.ok(intersects(block(1, { channel: 36, width: 80 }), block(1, { channel: 48, width: 80 })));
  assert.ok(!intersects(block(1, { channel: 36, width: 20 }), block(1, { channel: 40, width: 20 })));
});
test('aligned rotated floors, slab penalty once and void', () => {
  const { p, f } = basic(),
    upper = floor('2F', 10, 18);
  p.floors.push(upper);
  const probe = () => inspect(prepare(p, upper, 0), 5, 2).best;
  assert.equal(probe(), undefined);
  f.anchors = [
    [0, 0],
    [5, 0]
  ];
  upper.anchors = [
    [10, 0],
    [10, 5]
  ];
  assert.ok(aligned(f, upper));
  close(probe().slabs, 15);
  close(probe().d, 3);
  upper.zones.push({ id: uid(), name: '', kind: 'void', a: [4, 1], b: [6, 3] });
  close(probe().slabs, 0);
  upper.anchors[1][1] = 4;
  assert.ok(!aligned(f, upper));
  assert.equal(probe(), undefined);
});
test('matrix omits virtual APs, unscaled floors and excludes ignored areas', () => {
  const { p, f, a } = basic();
  assert.deepEqual(matrix(p), []);
  a.identity = '00:00:00:00:00:01';
  f.aps.push(apAt(5, 8));
  const m = matrix(p);
  assert.equal(m.length, 2);
  assert.deepEqual(m[0].neighbors, []);
  assert.ok(m[0].points);
  f.scale = null;
  assert.deepEqual(matrix(p), []);
  assert.throws(() => prepare(p, f, 0));
  rescale(f, [0, 0], [1, 0], 2);
  close(a.x, 4);
  close(f.depth, 20);
});
test('same model, different hardware, nearest tables and turn continuity', () => {
  assert.equal(modelKey('tl-ap1308gi-poe V2.1'), modelKey('TL-AP1308GI-PoE V1'));
  const data = parsePatterns(readFileSync('prototype/example.json'));
  const a = apAt(1, 1, 'TL-AP1308GI-PoE');
  a.tables = [nearest(data, 0, 1), nearest(data, 1, 36)];
  assert.ok(a.tables[0] && a.tables[1]);
  close(correction(a, 0, -0.00001, 1, -1), correction(a, 0, 0.00001, 1, -1));
  assert.throws(() => parsePatterns(new Uint8Array([208])));
});
