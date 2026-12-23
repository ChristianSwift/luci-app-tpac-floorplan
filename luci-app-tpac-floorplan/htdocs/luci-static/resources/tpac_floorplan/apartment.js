// Original example underlay. Coordinates are tied to the sample, in metres.
// No furniture is used to infer walls, losses, room boundaries, or AP settings.
export function apartment(g, x, y, w, h, dark, plain) {
  g.save();
  g.translate(x, y);
  g.scale(w / 16, h / 9);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.lineWidth = Math.max(0.012, 14 / w);
  g.strokeStyle = plain && dark ? '#c5d8e06e' : '#142d4270';
  g.fillStyle = plain && dark ? '#bfd3e40f' : '#fafcfc21';
  function box(x, y, a, b, r = 0.035, fill = true) {
    g.beginPath();
    g.roundRect(x, y, a, b, r);
    if (fill) g.fill();
    g.stroke();
  }
  function line(x, y, u, v) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.stroke();
  }
  function circle(x, y, r) {
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fill();
    g.stroke();
  }
  function door(x, y, r, direction) {
    g.save();
    g.translate(x, y);
    g.scale(1, direction);
    line(0, 0, 0, r);
    g.setLineDash([0.055, 0.07]);
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI / 2);
    g.stroke();
    g.restore();
  }
  function bed(x, y, a, b) {
    box(x, y, a, b, 0.05);
    box(x + 0.03, y + 0.03, a - 0.06, b - 0.09, 0.08);
    for (let i = 0; i < 2; i++) box(x + 0.12 + (i * a) / 2, y + 0.14, a / 2 - 0.24, 0.4, 0.07);
    box(x, y + 0.63, a, b - 0.63, 0.06);
    line(x, y + 0.8, x + a, y + 0.8);
    for (const u of [x - 0.6, x + a + 0.08]) {
      box(u, y, 0.52, 0.5);
      circle(u + 0.26, y + 0.24, 0.13);
    }
  }
  function plant(x, y) {
    g.save();
    g.translate(x, y);
    circle(0, 0, 0.19);
    for (let j = 0; j < 7; j++) {
      g.rotate((2 * Math.PI) / 7);
      g.beginPath();
      g.ellipse(0.14, 0, 0.18, 0.061, 0, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
    }
    g.restore();
  }
  // Sofa, armchair, media console and balcony.
  box(0.28, 1.65, 1.13, 3.25, 0.12);
  for (let j = 0; j < 3; j++) box(0.53, 1.85 + j * 0.96, 0.84, 0.95, 0.065);
  box(1.69, 2.72, 1.14, 1.33, 0.24);
  circle(2.21, 3.24, 0.19);
  box(4.96, 1.41, 0.47, 2.45);
  box(5.13, 1.7, 0.09, 1.85);
  box(1.29, 5.35, 1.35, 0.96, 0.12);
  box(1.48, 5.43, 0.95, 0.68, 0.08);
  plant(0.61, 0.64);
  plant(4.98, 6.35);
  plant(0.54, 8.37);
  plant(4.93, 7.55);
  box(0.99, 8.32, 1.5, 0.5, 0.04);
  circle(3.96, 8.11, 0.39);
  for (const u of [3.26, 4.66]) box(u - 0.21, 7.87, 0.42, 0.48, 0.09);
  line(0.14, 8.81, 5.45, 8.81);
  // Study, master bedroom, guest room.
  box(5.8, 0.09, 2.84, 0.72);
  box(5.81, 0.83, 0.73, 1.54);
  box(6.91, 0.21, 1.02, 0.12);
  box(7.04, 0.52, 0.75, 0.24);
  box(7.1, 0.88, 0.6, 0.6, 0.16);
  box(9.72, 0.12, 0.58, 1.86);
  for (let j = 0; j < 4; j++) line(9.72, 0.45 + j * 0.43, 10.3, 0.45 + j * 0.43);
  box(15.27, 0.15, 0.55, 2.8);
  line(15.27, 1.58, 15.82, 1.58);
  bed(12.03, 0.075, 1.81, 2.03);
  bed(13.03, 5.7, 1.67, 2.1);
  box(10.67, 6.64, 0.62, 2.15);
  line(10.67, 7.7, 11.29, 7.7);
  plant(15.45, 8.42);
  // Dining table and kitchen bench.
  box(5.75, 5.61, 0.56, 3.21);
  box(6.31, 8.26, 3.98, 0.56);
  box(6.79, 8.33, 1, 0.43, 0.085);
  circle(8.85, 8.54, 0.17);
  circle(9.3, 8.54, 0.17);
  box(7.61, 6.39, 1.92, 0.95, 0.13);
  for (let i = 0; i < 3; i++) for (const v of [6, 7.29]) box(7.73 + i * 0.6, v, 0.5, 0.43, 0.08);
  for (const a of [
    [9, 3.25, 1, -1],
    [11.75, 3.25, 0.9, -1],
    [7.1, 5.35, 1, 1],
    [11.6, 5.35, 0.9, 1]
  ])
    door(...a);
  g.restore();
}
