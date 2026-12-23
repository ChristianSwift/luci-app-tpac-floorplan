import { el, box, label, t, tool, number, select, text, checkLine, checkbox, ask, fmt, note } from './ui.js';
import {
  apAt,
  allAPs,
  bind,
  check,
  clamp,
  fitted,
  inside,
  length,
  materials,
  projectPoint,
  rescale,
  round,
  split,
  uid
} from './project.js';
import { snapshot } from './store.js';

export const materialChoices = () =>
  materials.map(([name, mm], i) => [i, t(name) + (mm ? ' · ' + mm + ' mm' : '')]);
export const zones = () => [
  ['target', t('Priority area')],
  ['room', t('Room')],
  ['exclude', t('Ignore area')],
  ['block', t('No AP placement')],
  ['void', t('Slab opening')]
];
const captions = () => [
  ['pointer', t('Select or move')],
  ['pan', t('Pan')],
  ['scale', t('Scale and measure')],
  ['wall', t('Draw walls')],
  ['door', t('Door or window')],
  ['ap', t('Place AP')],
  ['zone', t('Mark area')],
  ['sample', t('Record measurement')],
  ['candidate', t('Wired position')],
  ['trace', t('Trace walls')],
  ['box', t('Box select walls')],
  ['anchor', t('Align floors')]
];
export function tools(app) {
  return captions().map(([name, hint]) => {
    const b = tool(
      name === 'box' ? 'fit' : name,
      hint,
      () => {
        if (name === 'trace') {
          app.run(() => trace(app));
          return;
        }
        app.chooseTool(name === app.tool ? 'pointer' : name);
      },
      app.tool === name
    );
    b.dataset.tool = name;
    b.disabled =
      (name === 'trace' && !app.img) || (!fitted(app.f) && ['candidate', 'anchor', 'sample'].includes(name));
    return b;
  });
}
export function edit(app) {
  const caption = {
    pointer: t('Select an AP or point to inspect its signal'),
    pan: t('Drag to move the drawing'),
    scale: t('Select both ends of a known distance'),
    wall: t('Select endpoints. Finish with Esc or tap the last point.'),
    ap: app.nextAP ? app.nextAP.name : t('Tap the drawing to place a virtual AP'),
    door: t('Select a point on a wall'),
    zone: t('Choose two opposite corners'),
    sample: t('Tap a measurement location'),
    candidate: t('Mark a wired, powered location'),
    box: t('Choose two opposite corners'),
    anchor: t('Set two common points in the same order on each floor')
  };
  return caption[app.tool] || '';
}
function within(app, q) {
  return [clamp(q[0], 0, app.f.width), clamp(q[1], 0, app.f.depth)];
}
function nearestWall(app, point, scale, all = true) {
  let best = null,
    n = 12 / scale;
  for (const w of all
    ? [...app.f.walls, ...app.f.drafts.filter((v) => v.confidence >= app.minConfidence)]
    : app.f.walls) {
    const d = length(projectPoint(point, w), point);
    if (d < n) {
      n = d;
      best = w;
    }
  }
  return best;
}
function hit(app, q, scale) {
  const f = app.f;
  for (const obj of [...f.aps, ...f.samples.filter((v) => v.band === app.band), ...f.candidates].reverse())
    if (length([obj.x, obj.y], q) * scale < 17) return { obj };
  const wall = nearestWall(app, q, scale);
  if (wall) return { obj: wall, end: ['a', 'b'].find((end) => length(wall[end], q) * scale < 10) };
  const zone = [...f.zones].reverse().find((v) => inside(v, ...q));
  return zone ? { obj: zone } : null;
}
function snap(app, q, k, from = app.anchor, skip = null) {
  if (app.snap) {
    let best = q,
      d = 10 / k;
    for (const w of app.f.walls)
      if (w !== skip)
        for (const p of [w.a, w.b]) {
          const dist = length(q, p);
          if (dist < d) {
            d = dist;
            best = p;
          }
        }
    if (best !== q) return [...best];
  }
  if (from && app.ortho) {
    const dx = Math.abs(q[0] - from[0]),
      dy = Math.abs(q[1] - from[1]);
    if (dx < dy * 0.15) q[0] = from[0];
    if (dy < dx * 0.15) q[1] = from[1];
  }
  return q;
}
async function ruler(app, a, b) {
  const f = app.f,
    known = fitted(f),
    v = length(a, b);
  const input = number(known ? round(v, 3) : '', 0.01, 10000);
  const diff = note('');
  input.addEventListener('input', () => {
    diff.textContent =
      known && input.valueAsNumber > 0
        ? t('Scale deviation') + ' ' + fmt(100 * (input.valueAsNumber / v - 1)) + '%'
        : '';
  });
  if (
    await ask(
      app.root,
      t('Scale and measure'),
      [
        known ? box('large', fmt(v, 2) + ' m') : null,
        label(t('Actual length (m)'), input),
        diff,
        note(t('Calibrating rescales every object on this floor.'))
      ].filter(Boolean),
      t('Calibrate scale')
    )
  ) {
    app.tool = 'pointer';
    app.update((_, f) => rescale(f, a, b, input.valueAsNumber), { reset: true });
  } else app.render();
}
async function opening(app, w, q) {
  const len = length(w.a, w.b),
    width = number(Math.min(0.9, round(len, 3)), 0.01, len);
  const kind = select(
    [5, 3, 6, 10].map((v) => [v, t(materials[v][0])]),
    5
  );
  if (
    !(await ask(app.root, t('Door or window'), [label(t('Material'), kind), label(t('Opening width (m)'), width)]))
  )
    return;
  app.tool = 'pointer';
  app.update((_, f) => f.walls.splice(f.walls.indexOf(w), 1, ...split(w, q, width.valueAsNumber, +kind.value)));
}
export function place(app, q, device = app.nextAP) {
  check(!device || !allAPs(app.p).some((a) => a.identity === device.identity), 'An AP can only be placed once');
  const a = apAt(...q, device?.model || 'AP');
  if (device) bind(a, device);
  a.z = Math.min(a.z, app.f.height);
  app.selected = [a.id];
  app.tool = 'pointer';
  app.nextAP = null;
  app.side = 'devices';
  app.update((_, f) => f.aps.push(a), { keepSelection: true });
}
async function record(app, q) {
  const b = app.band;
  const choices = allAPs(app.p).filter((a) => a.radios[b].enabled);
  check(choices.length, 'No active transmitter on this band');
  const selectAp = select(
      choices.map((a) => [a.id, a.name || a.model]),
      app.detail?.best?.ap || choices[0].id
    ),
    rssi = number('', -130, -1, 1),
    terminal = text('', { maxLength: 40 }),
    bssid = text('', { placeholder: '00:11:22:33:44:55', pattern: '([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}' }),
    uplink = checkbox(),
    holdout = checkbox();
  if (
    !(await ask(
      app.root,
      t('Record measurement') + ' · ' + app.bandLabel,
      [
        label(t('Access point'), selectAp),
        box('pair', label(t('Signal (dBm)'), rssi), label(t('Receiver ID'), terminal)),
        label('BSSID', bssid),
        checkLine(t('Measured by the AP (uplink)'), uplink),
        checkLine(t('Reserve for validation'), holdout)
      ],
      t('Add')
    ))
  )
    return;
  const a = choices.find((v) => v.id === selectAp.value),
    r = a.radios[b];
  const s = {
    id: uid(),
    x: q[0],
    y: q[1],
    ap: a.id,
    band: b,
    rssi: rssi.valueAsNumber,
    terminal: terminal.value.trim(),
    bias: 0,
    at: Math.floor(Date.now() / 1000),
    bssid: bssid.value.trim(),
    channel: r.channel,
    power: r.power,
    uplink: uplink.checked,
    holdout: holdout.checked
  };
  app.update((_, f) => f.samples.push(s));
}
export async function trace(app) {
  check(app.img, 'Import a drawing first');
  const threshold = number(145, 5, 250, 1),
    min = number(5.5, 1, 50),
    invert = checkbox(),
    use = checkbox(),
    diagonal = checkbox(true),
    color = el('input', { type: 'color', value: '#222222' }),
    mat = select(materialChoices(), app.material);
  const row = box('pair', label(t('Line color'), color), label(t('Material'), mat));
  row.hidden = true;
  use.onchange = () => {
    row.hidden = !use.checked;
  };
  if (
    !(await ask(
      app.root,
      t('Trace walls'),
      [
        box('pair', label(t('Darkness threshold'), threshold), label(t('Min. line length (%)'), min)),
        checkLine(t('Detect diagonal walls'), diagonal),
        checkLine(t('Light lines on a dark background'), invert),
        checkLine(t('Match a legend color to a material'), use),
        row,
        note(t('Review the new draft before accepting it. Existing walls are kept.'))
      ],
      t('Trace walls')
    ))
  )
    return;
  const options = {
    threshold: +threshold.value,
    minLength: +min.value / 100,
    invert: invert.checked,
    diagonal: diagonal.checked,
    lines: app.img.lines,
    color: use.checked
      ? color.value
          .slice(1)
          .match(/../g)
          .map((c) => parseInt(c, 16))
      : null,
    material: +mat.value
  };
  const drafts = await app.compute('trace', { blob: app.img.blob, options });
  if (!drafts) return;
  if (!drafts.length) {
    app.message(t('No long lines detected. Try a different threshold.'));
    return;
  }
  app.minConfidence = 0;
  app.tool = 'pointer';
  app.side = 'drawing';
  app.update((_, f) => {
    f.drafts = drafts;
  });
  app.message(t('Draft segments') + ' · ' + drafts.length);
}

async function click(app, q, k, e) {
  const mode = app.tool,
    anchor = app.anchor;
  if (mode === 'pointer') {
    const hitItem = hit(app, q, k);
    if (hitItem) {
      const id = hitItem.obj.id;
      if (e.shiftKey || e.metaKey || e.ctrlKey)
        app.selected = app.selected.includes(id) ? app.selected.filter((v) => v !== id) : app.selected.concat(id);
      else app.selected = [id];
      if (app.ap) app.side = 'devices';
      else if (app.f.samples.includes(hitItem.obj)) app.side = 'analysis';
      else app.side = 'drawing';
    } else app.selected = [];
    app.panel();
    app.paint();
    return;
  }
  if (mode === 'ap') return place(app, q);
  if (mode === 'sample') return record(app, q);
  if (mode === 'candidate') return app.update((_, f) => f.candidates.push({ id: uid(), x: q[0], y: q[1] }));
  if (mode === 'door') {
    const w = nearestWall(app, q, k, false);
    check(w, 'Select a point on a wall');
    return opening(app, w, q);
  }
  if (!['zone', 'box', 'anchor', 'scale', 'wall'].includes(mode)) return;
  if (mode === 'wall') q = snap(app, q, k);
  if (!anchor) {
    app.anchor = q;
    app.paint();
    return;
  }
  if (length(anchor, q) * k < 4) {
    app.chooseTool('pointer');
    return;
  }
  app.anchor = null;
  if (mode === 'scale') return ruler(app, anchor, q);
  if (mode === 'anchor') {
    app.tool = 'pointer';
    app.update((_, f) => {
      f.anchors = [anchor, q];
    });
  }
  if (mode === 'wall') {
    const ok = app.update((_, f) => f.walls.push({ id: uid(), a: anchor, b: q, material: app.material }));
    if (ok) {
      app.anchor = q;
      app.paint();
    }
  }
  const a = q.map((v, i) => Math.min(v, anchor[i])),
    b = q.map((v, i) => Math.max(v, anchor[i]));
  if (mode === 'box') {
    app.selected = [...app.f.walls, ...app.f.drafts.filter((w) => w.confidence >= app.minConfidence)]
      .filter((w) => inside({ a, b }, ...w.a) && inside({ a, b }, ...w.b))
      .map((w) => w.id);
    app.tool = 'pointer';
    app.render();
  }
  if (mode === 'zone') {
    check(b[0] - a[0] > 0.001 && b[1] - a[1] > 0.001);
    const z = { id: uid(), a, b, name: '', kind: app.zone };
    app.selected = [z.id];
    app.tool = 'pointer';
    app.update((_, f) => f.zones.push(z), { keepSelection: true });
  }
}

export function erase(app) {
  const chosen = new Set(app.selected);
  app.update((p, f) => {
    for (const name of ['walls', 'drafts', 'aps', 'samples', 'candidates', 'zones'])
      f[name] = f[name].filter((x) => !chosen.has(x.id));
    for (const level of p.floors) for (const s of level.samples) if (chosen.has(s.ap)) s.ap = null;
  });
}
function move(app, obj, delta, from) {
  if ('x' in obj) {
    [obj.x, obj.y] = within(app, [from.x + delta[0], from.y + delta[1]]);
  } else {
    const ds = delta.map((d, i) =>
      clamp(d, -Math.min(from.a[i], from.b[i]), (i ? app.f.depth : app.f.width) - Math.max(from.a[i], from.b[i]))
    );
    for (const key of ['a', 'b']) obj[key] = from[key].map((v, i) => v + ds[i]);
  }
}
export function keyHandler(app, e) {
  if (e.target.closest('dialog,input,select,textarea,button')) return;
  const key = e.key.toLowerCase();
  if (key === 'escape') app.chooseTool('pointer');
  else if (key === 'z' && (e.ctrlKey || e.metaKey)) app.undo(!e.shiftKey);
  else if (!app.selected.length) return;
  else if (key === 'backspace' || key === 'delete') erase(app);
  else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
    const d = e.shiftKey ? 0.25 : 0.025;
    const delta = [
      key === 'arrowleft' ? -d : key === 'arrowright' ? d : 0,
      key === 'arrowup' ? -d : key === 'arrowdown' ? d : 0
    ];
    app.update(
      (_, f) => {
        for (const name of ['aps', 'walls', 'zones', 'samples', 'drafts', 'candidates'])
          for (const obj of f[name]) if (app.selected.includes(obj.id)) move(app, obj, delta, obj);
      },
      { keepSelection: true }
    );
    app.maps[0]?.surface.focus({ preventScroll: true });
  } else return;
  e.preventDefault();
}

export function interaction(app, entry) {
  const { surface, proposal } = entry;
  let drag = null,
    frame = 0;
  function coords(e) {
    const r = surface.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    return {
      x,
      y,
      q: entry.view.point(x, y),
      valid:
        x >= entry.view.x && x <= entry.view.X(app.f.width) && y >= entry.view.y && y <= entry.view.Y(app.f.depth)
    };
  }
  surface.dataset.mode = app.tool;
  surface.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || surface === app.root.activeElement) {
        const { x, y } = coords(e);
        e.preventDefault();
        app.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, x / surface.clientWidth, y / surface.clientHeight);
      }
    },
    { passive: false }
  );
  surface.addEventListener('dragover', (e) => {
    if (!proposal) e.preventDefault();
  });
  surface.addEventListener('drop', (e) => {
    e.preventDefault();
    if (proposal) return;
    const raw = e.dataTransfer.getData('application/x-tpac-device'),
      device = app.devices.find((v) => v.identity === raw);
    if (raw && device) app.run(() => place(app, coords(e).q, device));
  });
  surface.addEventListener('pointerdown', (e) => {
    if (!entry.view || !e.isPrimary || e.button > 1 || drag) return;
    const c = coords(e);
    const mode = app.tool === 'pan' || proposal || e.button === 1 ? 'pan' : app.tool;
    if (mode !== 'pan' && !c.valid) return;
    const h = mode === 'pointer' ? hit(app, c.q, entry.view.k) : null;
    drag = { ...c, h, mode, id: e.pointerId, zoom: { ...app.zoom }, moved: false };
    surface.setPointerCapture(e.pointerId);
    if (h) {
      drag.before = snapshot(app.p);
      drag.from = structuredClone(h.obj);
    }
  });
  surface.addEventListener('pointermove', (e) => {
    if (!entry.view || !e.isPrimary) return;
    const { x, y, q, valid } = coords(e);
    if (!drag) {
      if (!valid) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (surface.isConnected && !drag)
          app.inspect(app.tool === 'wall' ? snap(app, q, entry.view.k) : q, proposal ? 1 : 0);
      });
      return;
    }
    const dx = x - drag.x,
      dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (drag.mode === 'pan') {
      const z = drag.zoom;
      app.zoom = {
        k: z.k,
        x: clamp(z.x + dx / surface.clientWidth, -z.k, z.k),
        y: clamp(z.y + dy / surface.clientHeight, -z.k, z.k)
      };
      app.paint();
      return;
    }
    if (drag.h) {
      const { obj, end } = drag.h;
      app.selected = [obj.id];
      app.detail = null;
      if (end) obj[end] = snap(app, q, entry.view.k, obj[end === 'a' ? 'b' : 'a'], obj);
      else move(app, obj, [q[0] - drag.q[0], q[1] - drag.q[1]], drag.from);
      app.coarse();
    } else {
      if (!app.anchor && ['box', 'scale', 'zone', 'wall', 'anchor'].includes(drag.mode)) app.anchor = drag.q;
      app.inspect(q, proposal ? 1 : 0);
    }
  });
  const end = (e, cancel = false) => {
    if (!drag || drag.id !== e.pointerId) return;
    const old = drag;
    drag = null;
    if (surface.hasPointerCapture(e.pointerId)) surface.releasePointerCapture(e.pointerId);
    if (cancel) {
      if (old.before) app.journal.p = old.before;
      app.hover = app.anchor = null;
      app.rebuild();
      return;
    }
    const c = coords(e);
    if (!old.moved) app.inspect(c.q, proposal ? 1 : 0);
    if (old.mode === 'pan') return;
    if (old.h && old.moved) {
      try {
        app.journal.commit(old.before);
        app.edited({ keepSelection: true });
      } catch (e) {
        app.failure(e);
        app.rebuild();
      }
    } else app.run(() => click(app, c.q, entry.view.k, e));
  };
  surface.addEventListener('pointerup', (e) => end(e));
  surface.addEventListener('pointercancel', (e) => end(e, true));
}
