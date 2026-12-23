import { length, materials, clamp, fitted } from './project.js';
import { t, fmt, themes, box, el } from './ui.js';
import { apartment } from './apartment.js';

export const layers = () => [
  ['coverage', t('Signal strength')],
  ['owner', t('Strongest AP')],
  ['overlap', t('Overlap')],
  ['risk', t('Channel conflict')],
  ['blind', t('Blind spots')],
  ['deviation', t('Measurement error')],
  ['lines', t('Drawing only')]
];
const ramp = ['#b55187', '#815cbc', '#537cde', '#259cc7', '#22bfab', '#95d378', '#d1ee56'];
const zones = { target: '#27c897', exclude: '#8894a1', block: '#ee725a', room: '#91979e', void: '#879ab9' };
function swatch(color, name) {
  const dot = el('i', 'dot');
  dot.style.background = color;
  return box('hrow', dot, name);
}
export function legend(layer, p, b, aps) {
  const low = p.cut[b];
  if (layer === 'coverage') {
    const bar = el('i', 'gradient');
    bar.style.background = 'linear-gradient(to right,' + ramp.join(',') + ')';
    return box('legend', low + '', bar, '−35 dBm');
  }
  if (layer === 'owner')
    return box(
      'legend',
      aps.slice(0, 8).map((a, i) => swatch(themes[i % themes.length], a.name || a.model))
    );
  if (layer === 'overlap')
    return box(
      'legend',
      ...['1 AP', '2 AP', '3+ AP'].map((v, i) => swatch(['#1ca891', '#5783d4', '#b171df'][i], v))
    );
  if (layer === 'blind' || layer === 'risk')
    return box(
      'legend',
      swatch('#e57263', layer === 'blind' ? t('Below target') : t('Shared frequency block')),
      swatch('#219d8d', t('Other areas'))
    );
  if (layer === 'deviation')
    return box(
      'legend',
      swatch('#ed8068', t('Weaker than predicted')),
      swatch('#56adea', t('Stronger than predicted'))
    );
  return box('legend', t('Drawing only'));
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const gradient = ramp.map(rgb);
export function bitmap(grid, layer, low) {
  const { nx, ny, heat, counts, conflict, owner } = grid;
  const canvas = el('canvas', { width: nx, height: ny }),
    ctx = canvas.getContext('2d');
  const data = ctx.createImageData(nx, ny);
  for (let k = 0; k < heat.length; k++) {
    const heatValue = heat[k],
      covered = counts[k];
    if (Number.isNaN(heatValue)) continue;
    let color = null,
      opacity = 160;
    if (layer === 'coverage' && heatValue >= low) {
      const pct = clamp((heatValue - low) / (Math.max(low + 1, -35) - low), 0, 0.999999);
      const n = pct * (gradient.length - 1),
        j = Math.floor(n);
      color = gradient[j].map((v, i) => v + (n - j) * (gradient[j + 1][i] - v));
      opacity = 120 + pct * 90;
    }
    if (layer === 'owner' && owner[k] >= 0) color = rgb(themes[owner[k] % themes.length]);
    if (layer === 'overlap' && covered) color = rgb(['#1ca891', '#5783d4', '#b171df'][Math.min(covered, 3) - 1]);
    if (layer === 'blind' || layer === 'risk') {
      const bad = layer === 'risk' ? conflict[k] : !covered;
      color = rgb(bad ? '#e57263' : '#219d8d');
      opacity = bad ? ((Math.floor(k / nx) + (k % nx)) % 6 < 2 ? 230 : 150) : 78;
    }
    if (color) data.data.set([...color, opacity], 4 * k);
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export function viewport(f, width, height, zoom) {
  const margin = Math.max(14, Math.min(width, height) * 0.07);
  const k = Math.min((width - margin * 2) / f.width, (height - margin * 2) / f.depth) * zoom.k;
  const x = (width - f.width * k) / 2 + zoom.x * width,
    y = (height - f.depth * k) / 2 + zoom.y * height;
  return {
    k,
    x,
    y,
    width,
    height,
    X: (u) => x + u * k,
    Y: (v) => y + v * k,
    point: (u, v) => [clamp((u - x) / k, 0, f.width), clamp((v - y) / k, 0, f.depth)]
  };
}
export function draw(canvas, width, height, state) {
  const {
    f,
    band,
    selected = [],
    hover,
    detail,
    anchor,
    tool,
    zoom,
    image,
    map,
    grid,
    samples,
    layer,
    report = false,
    dark
  } = state;
  const ratio = report ? 1 : Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext('2d');
  g.scale(ratio, ratio);
  const view = viewport(f, width, height, zoom),
    { x, y, k, X, Y } = view,
    W = f.width * k,
    H = f.depth * k;
  const main = dark ? '#f4f6fa' : '#132235',
    dim = dark ? '#929dac' : '#616b78',
    bg = dark ? '#15191c' : '#f5f7fa';
  const accent = dark ? '#c6ec3b' : '#557805',
    contrast = dark ? '#192124' : '#fff';
  g.fillStyle = bg;
  g.fillRect(0, 0, width, height);
  g.fillStyle = dark ? '#293034' : '#d9dfe3';
  for (let a = 10; a < width; a += 19) for (let b = 10; b < height; b += 19) g.fillRect(a, b, 1.25, 1.25);
  g.save();
  g.beginPath();
  g.rect(x, y, W, H);
  g.clip();
  g.fillStyle = dark ? '#232a2e' : '#fafbfc';
  g.fillRect(x, y, W, H);
  if (image) {
    g.globalAlpha = layer === 'lines' ? 1 : 0.8;
    g.drawImage(image, x, y, W, H);
    g.globalAlpha = 1;
  } else {
    const step = k < 12 ? 5 : k < 25 ? 2 : 1;
    g.fillStyle = dark ? '#323b40' : '#e3e7ec';
    for (let a = 0; a < f.width; a += step) g.fillRect(X(a), y, 0.7, H);
    for (let b = 0; b < f.depth; b += step) g.fillRect(x, Y(b), W, 0.7);
  }
  if (map) {
    g.imageSmoothingEnabled = layer === 'coverage';
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = image ? 0.72 : 0.95;
    g.drawImage(map, x, y, W, H);
    g.globalAlpha = 1;
  }
  if (f.sketch === 'apartment' && !image) apartment(g, x, y, W, H, dark, !map);
  const line = (a, b, color, width = 1, dash = []) => {
    g.beginPath();
    g.moveTo(X(a[0]), Y(a[1]));
    g.lineTo(X(b[0]), Y(b[1]));
    g.strokeStyle = color;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
  };
  const dot = (a, r, fill, stroke) => {
    g.beginPath();
    g.arc(X(a[0]), Y(a[1]), r, 0, 2 * Math.PI);
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = 1.6;
      g.stroke();
    }
  };
  const tag = (a, text, dy, fill = bg, color = main, size = 11) => {
    if (!text) return;
    g.font = '550 ' + size + 'px system-ui, sans-serif';
    const max = Math.max(48, Math.min(150, width - 20)),
      tw = Math.min(g.measureText(text).width, max) + 13;
    const cx = clamp(X(a[0]), tw / 2 + 3, width - tw / 2 - 3),
      cy = clamp(Y(a[1]) + dy, 12, height - 12);
    g.beginPath();
    g.roundRect(cx - tw / 2, cy - 10, tw, 20, 5);
    g.fillStyle = fill;
    g.fill();
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, cx, cy, max);
  };
  function rectangle(a, b, color, on) {
    g.strokeStyle = color;
    g.lineWidth = on ? 2.5 : 1.3;
    g.setLineDash([6, 4]);
    g.strokeRect(X(a[0]), Y(a[1]), (b[0] - a[0]) * k, (b[1] - a[1]) * k);
    g.setLineDash([]);
    g.fillStyle = color + '23';
    g.fillRect(X(a[0]), Y(a[1]), (b[0] - a[0]) * k, (b[1] - a[1]) * k);
  }
  for (const z of f.zones) {
    const chosen = selected.includes(z.id);
    if (z.kind !== 'room' || chosen) rectangle(z.a, z.b, chosen ? accent : zones[z.kind], chosen);
    if (!report && z.name && (chosen || ((z.b[0] - z.a[0]) * k > 60 && (z.b[1] - z.a[1]) * k > 36)))
      tag(
        [(z.a[0] + z.b[0]) / 2, z.a[1]],
        z.name,
        16,
        dark ? '#10161ac9' : '#ffffffd9',
        main,
        width < 400 ? 10 : 11
      );
  }
  g.lineCap = 'round';
  for (const w of [...f.walls, ...(report ? [] : f.drafts)]) {
    const item = materials[w.material],
      chosen = selected.includes(w.id),
      draft = w.confidence != null && w.source !== 'accepted';
    if (draft && w.confidence < (state.minConfidence || 0)) continue;
    const size = clamp((k * item[1]) / 1000, 3, 10);
    if (!draft && w.material !== 10) line(w.a, w.b, chosen ? accent : '#162735', size + (chosen ? 5 : 2));
    const ink =
      layer === 'lines' || chosen || w.material === 5 || w.material === 3 ? item[4] : dark ? '#d2d9dc' : '#334253';
    line(
      w.a,
      w.b,
      draft ? (chosen ? accent : '#f9a833') : ink,
      draft || w.material === 10 ? 2 : size,
      draft || w.material === 10 ? [6, 5] : []
    );
    if (chosen) {
      dot(w.a, 5, contrast, accent);
      dot(w.b, 5, contrast, accent);
    }
  }
  if (!report) {
    for (const c of f.candidates) {
      dot([c.x, c.y], 7, contrast, '#c58928');
      tag([c.x, c.y], '+', 0, selected.includes(c.id) ? accent : '#a66c0d', '#fff', 13);
    }
    for (const s of f.samples)
      if (s.band === band) {
        const a = [s.x, s.y],
          error = samples?.find((v) => v.id === s.id);
        const active = selected.includes(s.id),
          v = layer === 'deviation' ? error?.err : s.rssi;
        dot(
          a,
          active ? 7 : 5,
          s.uplink ? '#858d96' : error && error.err < 0 ? '#ec775a' : '#4faef0',
          active ? accent : contrast
        );
        if (active || layer === 'deviation') tag(a, v != null ? (v > 0 ? '+' : '') + fmt(v, 1) : '—', -16);
      }
    if (tool === 'anchor' || tool === 'scale')
      (tool === 'anchor' ? f.anchors : f.ruler || []).forEach((q, i) => {
        dot(q, 6, accent, contrast);
        tag(q, String.fromCharCode(65 + i), -16);
      });
    if (hover && detail?.best) {
      const a = detail.best;
      const from = [a.tx, a.ty],
        via = a.edge || from;
      if (a.edge) line(from, via, '#e28a2b', 2);
      line(via, hover, a.edge ? '#e28a2b' : '#116f66', 2, [5, 3]);
      dot(hover, 4, 'white', '#0a7c72');
    }
    if (anchor) {
      dot(anchor, 4, accent, contrast);
      if (hover) {
        if (['zone', 'box'].includes(tool)) rectangle(anchor, hover, accent, false);
        else line(anchor, hover, accent, 2, [4, 3]);
        if (fitted(f)) tag(hover, fmt(length(anchor, hover), 2) + ' m', -16);
      }
    }
  }
  g.restore();
  g.lineWidth = 2;
  g.strokeStyle = dark ? '#9dabb3' : '#75818b';
  g.strokeRect(x, y, W, H);
  for (const [i, a] of f.aps.entries()) {
    const q = [a.x, a.y],
      active = selected.includes(a.id);
    const color = active
      ? accent
      : layer === 'owner'
        ? themes[Math.max(0, grid?.ids.indexOf(a.id) ?? i) % themes.length]
        : a.identity
          ? '#11b3a0'
          : '#4287e1';
    const r = active ? 17 : width < 400 && !a.identity ? 10 : 14;
    g.save();
    g.shadowColor = '#11192942';
    g.shadowBlur = 7;
    g.shadowOffsetY = 2;
    dot(q, r, contrast, a.radios[band].enabled ? color : dim);
    g.restore();
    if (a.mount === 'wall') {
      const rad = (a.yaw * Math.PI) / 180;
      line(
        [a.x + (Math.sin(rad) * 16) / k, a.y - (Math.cos(rad) * 16) / k],
        [a.x + (Math.sin(rad) * 22) / k, a.y - (Math.cos(rad) * 22) / k],
        color,
        3
      );
    }
    if (report || !a.identity || !state.productPins) {
      g.save();
      g.translate(X(a.x), Y(a.y) + r * 0.27);
      g.scale(r / 14, r / 14);
      g.fillStyle = g.strokeStyle = a.radios[band].enabled ? color : dim;
      g.lineWidth = 1.75;
      g.lineCap = 'round';
      if (a.radios[band].enabled) {
        for (const radius of [5, 9]) {
          g.beginPath();
          g.arc(0, 0, radius, -2.39, -0.75);
          g.stroke();
        }
        g.beginPath();
        g.arc(0, 0.2, 1.6, 0, Math.PI * 2);
        g.fill();
      } else {
        g.beginPath();
        g.moveTo(-5, -9);
        g.lineTo(5, 1);
        g.stroke();
      }
      g.restore();
    }
    const name = report ? 'AP ' + (i + 1) : a.name || a.model;
    if (width > 430 || active || report)
      tag(q, name, Y(a.y) > height - 44 ? -30 : 30, active ? accent : bg, active ? contrast : main);
  }
  if (fitted(f)) {
    const meters =
      [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05].find((n) => n * k <= width * 0.14) || 0.01;
    const len = meters * k;
    g.fillStyle = bg;
    g.fillRect(8, height - 29, len + 58, 21);
    g.fillStyle = dim;
    g.fillRect(14, height - 18, len, 1.4);
    g.fillRect(14, height - 22, 1.4, 6);
    g.fillRect(14 + len, height - 22, 1.4, 6);
    g.textAlign = 'left';
    g.font = '11px ui-monospace,monospace';
    g.textBaseline = 'middle';
    g.fillText(meters + ' m', 20 + len, height - 18);
  }
  return view;
}
