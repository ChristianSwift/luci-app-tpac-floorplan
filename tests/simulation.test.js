import './runtime.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apAt,
  example,
  project,
  floor,
  validate,
  uid
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/project.js';
import {
  prepare,
  coverage,
  matrix
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/model.js';
import {
  simulate,
  applySimulation,
  candidateProfile
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/simulate.js';

test('virtual radios respect shared model profiles and controller limits', () => {
  const p = example(),
    [a, b] = p.floors[0].aps;
  a.model = 'TL-AP1308GI-PoE V1';
  b.model = 'tl-ap1308gi-poe V2.0';
  assert.deepEqual(candidateProfile(a.model, 1), { channel: [36, 40, 44, 48], power: [17, 20] });
  assert.deepEqual(candidateProfile(b.model, 1), candidateProfile(a.model, 1));
  const inventory = [{ model: b.model, radios: [{ number: 2, candidates: { channel: [36, 40], power: [17] } }] }];
  assert.deepEqual(candidateProfile(a.model, 1, inventory), { channel: [36, 40], power: [17] });
  assert.deepEqual(simulate(p, 1, { channels: [149, 157], powers: [19], inventory }), []);
  assert.ok(simulate(p, 1).every((row) => row.from.channel === row.to.channel));
});

test('5 GHz same block, another allowed block and no implicit writes', () => {
  const p = example(),
    f = p.floors[0];
  const base = structuredClone(p),
    initial = coverage(p, f.id, 1);
  assert(initial.conflictRate > 0);
  assert.deepEqual(simulate(p, 1, { channels: [36, 40, 44, 48], powers: [] }), []);
  const changes = simulate(p, 1);
  assert.deepEqual(simulate(p, 1), changes);
  assert.deepEqual(base, p);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].to.channel, 149);
  applySimulation(p, 1, changes);
  const after = coverage(p, f.id, 1);
  assert.equal(after.conflictRate, 0);
  assert(after.good >= initial.good);
  assert.deepEqual(matrix(p), []);
  assert.throws(() => applySimulation(p, 1, changes));
});

test('Bound APs, disabled radios and other bands cannot receive drawing changes', () => {
  const p = example(),
    f = p.floors[0];
  const [a, b] = f.aps;
  a.identity = '00:01:02:03:04:05';
  const orig = structuredClone(p),
    data = matrix(p);
  const changes = simulate(p, 1);
  assert(changes.length);
  assert.throws(() => applySimulation(p, 1, [...changes, { ...changes[0], id: a.id }]));
  assert.deepEqual(orig, p);
  applySimulation(p, 1, changes);
  assert.deepEqual(orig.floors[0].aps[0], a);
  assert.deepEqual(orig.floors[0].aps[1].radios[0], b.radios[0]);
  assert.deepEqual(matrix(p), data);
  b.radios[1].enabled = false;
  assert.throws(() => simulate(p, 1), /virtual AP/);
  assert.throws(() => simulate(p, 0, { channels: [149] }));
});

test('Do not infer a secondary channel. Current power and width can be held fixed', () => {
  const p = example();
  const [a, b] = p.floors[0].aps;
  a.radios[0].width = b.radios[0].width = 40;
  assert.deepEqual(simulate(p, 0, { powers: [] }), []);
  a.radios[0].width = b.radios[0].width = 20;
  b.radios[0].channel = 1;
  const change = simulate(p, 0, { channels: [1, 6, 11], powers: [] });
  for (const row of change) {
    assert.equal(row.from.power, row.to.power);
    assert.equal(row.to.width, 20);
  }
  assert.equal(change.length, 1);
  const result = simulate(p, 0, { channels: [] });
  assert(result.length);
  assert(result.every((row) => row.from.channel === row.to.channel));
});

test('Boundary heights keep the slab loss finite, including on a rotated level', () => {
  const p = project(),
    f = p.floors[0],
    other = floor('Loft');
  p.floors.push(other);
  p.rx = 0;
  f.anchors = [
    [0, 0],
    [5, 0]
  ];
  other.anchors = [
    [0, 0],
    [0, 5]
  ];
  const a = apAt(5, 0);
  a.z = f.height;
  f.aps.push(a);
  const ctx = prepare(validate(p), other, 1);
  const s = ctx.signal(ctx.txs[0], 0, 5, 0, true);
  assert(Number.isFinite(s.value));
  assert.equal(s.slabs, 20);
  other.zones.push({ kind: 'void', name: 'Void', id: uid(), a: [0, 4], b: [1, 6] });
  const holed = prepare(p, other, 1);
  assert.equal(holed.signal(holed.txs[0], 0, 5, 0, true).slabs, 0);
});
