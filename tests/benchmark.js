// Reproducible fixture, 2 aligned floors, 8 APs, 100 segments per floor.
import {
  project,
  apAt,
  floor,
  uid,
  validate
} from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/project.js';
import { coverage, matrix } from '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan/model.js';
export function fixture() {
  const p = project();
  p.floors = [floor('1F', 25, 20), floor('2F', 25, 20)];
  for (const [k, f] of p.floors.entries()) {
    f.anchors = [
      [0, 0],
      [18, 0]
    ];
    for (let a = 0; a < 4; a++) {
      const ap = apAt(4 + (a % 2) * 16, 4 + Math.floor(a / 2) * 12);
      ap.identity = '00:01:02:03:04:0' + (k * 4 + a);
      f.aps.push(ap);
    }
    for (let i = 0; i < 100; i++) {
      const x = Math.floor(i / 10) * 2.5 + 0.3,
        y = (i % 10) * 2 + 0.2;
      f.walls.push({ id: uid(), material: i % 3, a: [x, y], b: i % 2 ? [x + 1.8, y] : [x, y + 1.5] });
    }
  }
  return validate(p);
}
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('benchmark.js')) {
  const p = fixture();
  for (const n of [500, 12000]) {
    const start = performance.now(),
      r = coverage(p, p.floors[0].id, 1, n);
    console.log(n, Math.round(performance.now() - start), 'ms', r.good + '%');
  }
  const start = performance.now(),
    table = matrix(p);
  console.log(table.length, 'radios', Math.round(performance.now() - start), 'ms');
}
