import {
  el,
  box,
  button,
  tool,
  t,
  select,
  fmt,
  tabs,
  badge,
  note,
  title,
  ask,
  number,
  text,
  label,
  checkbox,
  checkLine,
  fileDialog,
  section,
  control,
  bands,
  icon
} from './ui.js';
import {
  allAPs,
  bind,
  fitted,
  clamp,
  length,
  split,
  check,
  round,
  materials,
  materialLoss,
  defaults,
  validate,
  aligned
} from './project.js';
import { modelKey, parsePatterns, nearest, correction } from './antenna.js';
import { candidateProfile, profileModel } from './simulate.js';
import { snapshot } from './store.js';
import { offsets } from './analysis.js';
import { zones, materialChoices, erase, trace } from './editing.js';
import { changeImage, scaleFloor } from './projects.js';
import { advicePanel, refresh } from './integration.js';

const action = (app, fn) => () => app.run(fn);
const keep = { keepSelection: true };
const prop = (app, obj, key, controlNode, adjust = (x) => x) =>
  control(controlNode, (value) => app.update(() => (obj[key] = adjust(value)), keep));
const behavior = () => [
  ['ceiling', t('Ceiling')],
  ['wall', t('Wall mount')]
];
const voidSelection = (app) => {
  app.selected = [];
  app.panel();
  app.paint();
};
function selectAP(app, a) {
  app.selected = [a.id];
  app.tool = 'pointer';
  app.side = 'devices';
  app.hover = app.detail = app.anchor = null;
  app.render();
}
function remove(app, caption = t('Remove')) {
  return button(caption, () => erase(app), 'danger', 'remove');
}
function xy(app, a) {
  return box(
    'pair',
    label('X', prop(app, a, 'x', number(round(a.x), 0, app.f.width))),
    label('Y', prop(app, a, 'y', number(round(a.y), 0, app.f.depth)))
  );
}
function apRow(app, d, placed = false) {
  const name = d.name || d.model || 'AP';
  const live = placed ? app.devices.find((v) => v.identity === d.identity) : d;
  const status = d.identity && live?.connected != null ? (live.connected ? t('Online') : t('Offline')) : '';
  const meta = placed
    ? [d.identity ? t('Managed AP') : t('Virtual AP'), fmt(d.z, 2) + ' m']
    : [d.model || d.identity];
  const iconNode = d.identity && app.api.image ? app.api.image(d) : icon('ap');
  const b = button(
    [
      box('thumb', iconNode),
      box('stack', el('strong', '', name), note([...meta, status].filter(Boolean).join(' · '))),
      icon(placed ? 'arrow' : 'plus')
    ],
    () => {
      if (placed) selectAP(app, d);
      else {
        app.nextAP = d;
        app.chooseTool('ap');
      }
    },
    'device' + (app.nextAP?.identity === d.identity && app.nextAP ? ' selected' : '')
  );
  if (!placed) {
    b.draggable = true;
    b.addEventListener('dragstart', (e) => e.dataTransfer.setData('application/x-tpac-device', d.identity));
  }
  return b;
}
function devices(app) {
  const f = app.f,
    used = new Set(allAPs(app.p).map((a) => a.identity));
  const available = app.devices.filter((d) => !used.has(d.identity) && d.radios.length);
  const addVirtual = button(
    t('Virtual AP'),
    () => {
      app.nextAP = null;
      app.chooseTool('ap');
    },
    '',
    'plus'
  );
  const refreshButton = tool(
    'refresh',
    t('Refresh APs'),
    action(app, () => refresh(app, true))
  );
  const empty = note(t('Select an AP, then tap its location on the drawing.'));
  return [
    section(
      null,
      title(t('On this floor'), badge(String(f.aps.length))),
      f.aps.map((a) => apRow(app, a, true)),
      addVirtual
    ),
    app.linked
      ? section(
          null,
          title(t('Controller APs'), refreshButton),
          available.length ? available.map((d) => apRow(app, d)) : note(t('No unplaced managed APs')),
          available.length ? empty : null
        )
      : null,
    placement(app)
  ];
}

function placement(app) {
  const total = app.p.floors.reduce((n, f) => n + f.candidates.length, 0),
    budget = number(app.budget || 2, 1, 16, 1);
  const compute = button(
    t('Find positions'),
    action(app, async () => {
      if (!budget.reportValidity()) return;
      app.budget = +budget.value;
      const result = await app.compute('place', { budget: app.budget });
      if (!result) return;
      app.results = result;
      app.panel();
    }),
    'primary'
  );
  compute.disabled = !total || !fitted(app.f);
  const list = [];
  if (app.results)
    for (const key of ['compact', 'coverage']) {
      const r = app.results[key],
        caption = key === 'compact' ? t('Fewer APs') : t('Maximize coverage');
      const preview = () => {
        const p = snapshot(app.p);
        for (const item of r.sites) p.floors.find((f) => f.id === item.floor).aps.push(item.ap);
        app.suggestion = { p: validate(p), name: caption, local: true };
        app.rebuild();
      };
      const apply = () =>
        app.update((p) => {
          for (const item of r.sites) {
            const f = p.floors.find((f) => f.id === item.floor);
            f.aps.push(item.ap);
            f.candidates = f.candidates.filter((h) => h.id !== item.point);
          }
        });
      const rooms = app.p.floors.flatMap((f) => f.zones).filter((z) => r.rooms.includes(z.id) && z.name);
      list.push(
        box(
          'entry stack',
          title(caption, badge('+' + r.sites.length + ' AP', 'blue')),
          fmt(app.results.initial.good) + '% → ' + fmt(r.good) + '% · ' + fmt(r.blind) + ' m² ' + t('Blind spots'),
          rooms.length ? note(rooms.map((z) => z.name).join(' · ')) : null,
          ...r.sites.map((s) =>
            note(app.p.floors.find((f) => f.id === s.floor).name + ' · ' + fmt(s.ap.x) + ', ' + fmt(s.ap.y) + ' m')
          ),
          r.sites.length
            ? box('hrow', button(t('Compare'), preview), button(t('Add as virtual APs'), apply))
            : note(t('No further improvement'))
        )
      );
    }
  return section(
    null,
    title(t('Automatic placement'), badge(total + ' ' + t('Positions'))),
    button(t('Wired position'), () => app.chooseTool('candidate'), '', 'candidate'),
    label(t('Additional AP budget'), budget),
    compute,
    app.results?.denied.length ? note(t('Positions excluded') + ' · ' + app.results.denied.length) : null,
    ...list
  );
}
function manualRadio(app, a) {
  const b = app.band,
    r = a.radios[b];
  const limits = candidateProfile(a.model, b, app.devices);
  const enabled = checkbox(r.enabled);
  enabled.onchange = () => app.update(() => (r.enabled = enabled.checked), keep);
  const width = select(
    (b ? [20, 40, 80, 160] : [20, 40]).map((x) => [x, x + ' MHz']),
    r.width,
    (value) => app.update(() => (r.width = +value), keep)
  );
  return section(
    app.bandLabel,
    checkLine(t('Enabled'), enabled),
    box(
      'pair',
      label(t('Channel'), prop(app, r, 'channel', number(r.channel, b ? 32 : 1, b ? 177 : 14, 1))),
      label(t('Channel width'), width)
    ),
    label(t('Power (dBm)'), prop(app, r, 'power', number(r.power, -10, 40))),
    limits ? note(t('Candidate channels') + ' · ' + (limits.channel.join(' / ') || '—')) : null,
    limits ? note(t('Candidate power levels (dBm)') + ' · ' + (limits.power.join(' / ') || '—')) : null
  );
}

function polarChart(a, b, table) {
  const canvas = el('canvas', { width: 400, height: 240, class: 'polar', 'aria-label': t('Horizontal pattern') });
  const g = canvas.getContext('2d');
  g.scale(2, 2);
  g.translate(100, 60);
  for (const r of [16, 32, 48]) {
    g.strokeStyle = '#90a5b06b';
    g.beginPath();
    g.arc(0, 0, r, 0, 2 * Math.PI);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(-56, 0);
  g.lineTo(56, 0);
  g.moveTo(0, -56);
  g.lineTo(0, 56);
  g.stroke();
  const tx = { ...a, tables: [] };
  tx.tables[b] = table;
  g.beginPath();
  for (let i = 0; i <= 120; i++) {
    const theta = (Math.PI * i) / 60,
      x = Math.sin(theta),
      y = -Math.cos(theta);
    const r = clamp((correction(tx, b, x, y, 0) + 24) * 1.7, 1, 56);
    if (!i) g.moveTo(r * x, r * y);
    else g.lineTo(r * x, r * y);
  }
  g.closePath();
  g.fillStyle = '#21b9a52e';
  g.fill();
  g.lineWidth = 1.7;
  g.strokeStyle = '#18af9d';
  g.stroke();
  if (a.mount === 'wall') {
    g.rotate((a.yaw * Math.PI) / 180);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -45);
    g.lineTo(-3, -40);
    g.moveTo(0, -45);
    g.lineTo(3, -40);
    g.strokeStyle = '#e29d23';
    g.stroke();
  }
  return canvas;
}
function antenna(app, a) {
  const b = app.band,
    key = modelKey(a.model),
    tables = app.p.patterns[key] || [];
  const exact = nearest(tables, b, a.radios[b].channel);
  const source =
    a.mode === 'off'
      ? t('Correction off')
      : exact && a.mode === 'auto'
        ? exact.mhz + ' MHz · ' + t('Imported pattern')
        : b && a.mount === 'wall'
          ? t('Generic estimate')
          : t('Similar mounting estimate') + ' · ' + (a.mount === 'wall' ? 8 : b ? 8 : 15);
  const load = () =>
    fileDialog('', (file) =>
      app.run(async () => {
        check(file.size <= 2097152, 'Antenna file exceeds 2 MiB');
        const entries = parsePatterns(new Uint8Array(await file.arrayBuffer()));
        const replaced = new Set(entries.map((v) => v.mhz > 4000));
        app.update(
          (p) => (p.patterns[key] = tables.filter((v) => !replaced.has(v.mhz > 4000)).concat(entries)),
          keep
        );
      })
    );
  const clear = button(t('Remove'), () => app.update((p) => delete p.patterns[key], keep), 'danger');
  clear.disabled = !tables.length;
  return section(
    t('Antenna pattern'),
    select(
      [
        ['auto', t('Automatic')],
        ['estimate', t('Estimate only')],
        ['off', t('Correction off')]
      ],
      a.mode,
      (val) => app.update(() => (a.mode = val), keep),
      t('Antenna pattern')
    ),
    polarChart(a, b, exact),
    note(source),
    box('hrow', button(t('Import pattern'), load, '', 'upload'), clear)
  );
}
function apPanel(app, a) {
  const choices = app.devices.filter(
    (d) => d.radios.length && !allAPs(app.p).some((v) => v.identity === d.identity && v.id !== a.id)
  );
  const device = choices.find((d) => d.identity === a.identity);
  const missing = a.identity && !device ? [[a.identity, a.name + ' · ' + t('Unavailable')]] : [];
  const binding = select(
    [['', t('Virtual AP')], ...missing, ...choices.map((d) => [d.identity, d.name + ' · ' + d.identity.slice(-5)])],
    a.identity || '',
    (identity) =>
      app.update(
        () =>
          bind(
            a,
            choices.find((d) => d.identity === identity)
          ),
        keep
      )
  );
  const models = new Map();
  for (const model of [
    profileModel,
    ...app.devices.map((d) => d.model),
    ...allAPs(app.p).map((ap) => ap.model),
    ...Object.keys(app.p.patterns)
  ])
    if (model && !models.has(modelKey(model))) models.set(modelKey(model), model);
  const choicesId = 'models-' + a.id;
  const modelInput = text(a.model, { required: true });
  modelInput.setAttribute('list', choicesId);
  const controls = a.identity
    ? bands.map((band, i) => {
        const r = a.radios[i];
        const radio = device?.radios.find((v) => v.number === i + 1),
          live = radio?.observed;
        const known = radio?.observed_at && live?.channel != null && live?.power != null;
        const stamp = known ? new Date(radio.observed_at * 1000).toLocaleTimeString() : '';
        const measured = known
          ? [t('AP report'), live.channel + ' · ' + live.power + ' dBm', stamp].join(' · ')
          : t('Not reported');
        return box(
          'stack',
          box(
            'between',
            note(band),
            r.enabled ? r.channel + ' · ' + r.width + ' MHz · ' + r.power + ' dBm' : t('Disabled')
          ),
          device && r.enabled ? note(measured) : null
        );
      })
    : [
        label(t('Name'), prop(app, a, 'name', text(a.name))),
        label(
          t('Model'),
          prop(app, a, 'model', modelInput, (v) => v.trim())
        ),
        el(
          'datalist',
          { id: choicesId },
          [...models.values()].map((value) => el('option', { value }))
        )
      ];
  return [
    section(
      null,
      title(
        a.name || a.model,
        tool('close', t('Close'), () => voidSelection(app))
      ),
      label(t('Binding'), binding),
      a.identity
        ? box(
            'between',
            badge(
              !device ? t('Unavailable') : device.connected ? t('Online') : t('Offline'),
              device?.connected ? 'ok' : ''
            ),
            tool(
              'refresh',
              t('Refresh APs'),
              action(app, () => refresh(app, true))
            )
          )
        : null,
      ...controls,
      xy(app, a),
      label(
        t('Mounting'),
        select(behavior(), a.mount, (v) => app.update(() => (a.mount = v), keep))
      ),
      box(
        'pair',
        label(t('Height (m)'), prop(app, a, 'z', number(a.z, 0, 60))),
        label(t('Azimuth') + ' °', prop(app, a, 'yaw', number(a.yaw, 0, 360)))
      ),
      remove(app, t('Remove from drawing'))
    ),
    a.identity ? null : manualRadio(app, a),
    antenna(app, a)
  ];
}

function accept(app, walls, material) {
  const ids = new Set(walls.map((w) => w.id));
  app.update((_, f) => {
    for (const w of f.drafts.filter((x) => ids.has(x.id))) {
      const same = f.walls.some(
        (v) => Math.min(length(w.a, v.a) + length(w.b, v.b), length(w.a, v.b) + length(w.b, v.a)) < 0.01
      );
      if (!same) f.walls.push({ ...w, material: material ?? w.material, source: 'accepted' });
    }
    f.drafts = f.drafts.filter((w) => !ids.has(w.id));
  });
}
function drawing(app) {
  const f = app.f,
    ortho = checkbox(app.ortho),
    snap = checkbox(app.snap);
  ortho.onchange = () => (app.ortho = ortho.checked);
  snap.onchange = () => (app.snap = snap.checked);
  const mat = select(materialChoices(), app.material, (v) => (app.material = +v));
  const zone = select(zones(), app.zone, (v) => {
    app.zone = v;
    app.chooseTool('zone');
  });
  const slice = section(
    null,
    title(
      f.name,
      tool(
        'settings',
        t('Floor settings'),
        action(app, () => scaleFloor(app))
      )
    ),
    note(
      fitted(f)
        ? fmt(f.width, 2) +
            ' × ' +
            fmt(f.depth, 2) +
            ' m · ' +
            (f.source === 'metric' ? t('Metric grid') : fmt(f.scale, 5) + ' m/px')
        : t('Unscaled')
    ),
    box(
      'hrow',
      button(
        t('Replace drawing'),
        action(app, () => changeImage(app, 'replace'))
      ),
      button(t('Scale and measure'), () => app.chooseTool('scale'))
    ),
    f.anchors.length === 2 ? note(t('Anchor distance') + ' · ' + fmt(length(...f.anchors), 2) + ' m') : null,
    app.p.floors.length > 1 ? button(t('Align floors'), () => app.chooseTool('anchor'), '', 'anchor') : null
  );
  const walls = section(
    null,
    title(t('Walls'), badge(String(f.walls.length))),
    label(t('Material'), mat),
    box('pair', checkLine(t('Snap'), snap), checkLine(t('Orthogonal'), ortho)),
    box(
      'hrow',
      button(t('Draw walls'), () => app.chooseTool('wall')),
      button(t('Door or window'), () => app.chooseTool('door'))
    ),
    label(t('Mark area'), zone),
    button(t('Draw area'), () => app.chooseTool('zone'), '', 'zone')
  );
  const drafts = f.drafts.filter((v) => v.confidence >= app.minConfidence);
  const threshold = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: app.minConfidence });
  threshold.onchange = () => {
    app.minConfidence = +threshold.value;
    app.panel();
    app.paint();
  };
  const more = f.drafts.length
    ? [
        label(t('Min. confidence') + ' · ' + Math.round(app.minConfidence * 100) + '%', threshold),
        box(
          'hrow',
          button(t('Accept visible') + ' (' + drafts.length + ')', () => accept(app, drafts), 'primary'),
          button(t('Clear drafts'), () => app.update((_, f) => (f.drafts = [])), 'danger')
        )
      ]
    : [];
  const tracing = app.img
    ? section(
        t('Trace walls'),
        button(
          t('Detect line segments'),
          action(app, () => trace(app)),
          '',
          'trace'
        ),
        ...more
      )
    : null;
  const alignment = app.p.floors
    .filter((v) => v !== f)
    .map((v) =>
      box('between', v.name, badge(aligned(v, f) ? t('Aligned') : t('Unaligned'), aligned(v, f) ? 'ok' : 'warn'))
    );
  return [slice, tracing, walls, alignment.length ? section(t('Floors'), ...alignment) : null];
}

function wallPanel(app) {
  const f = app.f,
    selected = app.selected,
    rows = [...f.walls, ...f.drafts].filter((w) => selected.includes(w.id)),
    drafts = f.drafts.filter((w) => selected.includes(w.id)),
    w = rows[0],
    loss = materialLoss(w);
  const name =
    rows.length === 1 ? fmt(length(w.a, w.b), 2) + (fitted(f) ? ' m' : '') : rows.length + ' ' + t('Walls');
  const mat = select(materialChoices(), w.material, (v) =>
    app.update(() => {
      for (const row of rows) {
        row.material = +v;
        delete row.loss;
      }
    }, keep)
  );
  const pair = loss.map((value, b) =>
    label(
      bands[b] + ' · dB',
      control(number(value, 0, 80), (v) =>
        app.update(() => {
          for (const row of rows) {
            row.loss = materialLoss(row).slice();
            row.loss[b] = v;
            row.material = 12;
          }
        }, keep)
      )
    )
  );
  const cut = button(
    t('Split in half'),
    () =>
      app.update((_, f) =>
        f.walls.splice(
          f.walls.indexOf(w),
          1,
          ...split(
            w,
            w.a.map((x, i) => (x + w.b[i]) / 2)
          )
        )
      ),
    '',
    'split'
  );
  return [
    section(
      null,
      title(
        name,
        tool('close', t('Close'), () => voidSelection(app))
      ),
      label(t('Material'), mat),
      box('pair', pair),
      w.material === 11 ? note(t('Uncertain loss. Select a material or enter measured values.')) : null,
      drafts.length ? button(t('Accept selected'), () => accept(app, drafts), 'primary') : null,
      !drafts.length && rows.length === 1 ? cut : null,
      remove(app, t('Delete'))
    )
  ];
}
function samplePanel(app, s) {
  const hold = checkbox(s.holdout);
  hold.onchange = () => app.update(() => (s.holdout = hold.checked), keep);
  return section(
    null,
    title(
      t('Measurement'),
      tool('close', t('Close'), () => voidSelection(app))
    ),
    note([bands[s.band], s.uplink ? t('Uplink') : t('Downlink'), s.bssid].filter(Boolean).join(' · ')),
    s.at ? note(new Date(s.at * 1000).toLocaleString()) : null,
    label(t('Signal (dBm)'), prop(app, s, 'rssi', number(s.rssi, -130, -1, 1))),
    label(t('Receiver ID'), prop(app, s, 'terminal', text(s.terminal, { maxLength: 40 }))),
    label(t('Receiver correction (dB)'), prop(app, s, 'bias', number(s.bias, -30, 30))),
    checkLine(t('Reserve for validation'), hold),
    xy(app, s),
    remove(app)
  );
}
function objectPanel(app, obj) {
  if (app.f.samples.includes(obj)) return samplePanel(app, obj);
  const zone = app.f.zones.includes(obj);
  return section(
    null,
    title(
      zone ? t('Area') : t('Wired position'),
      tool('close', t('Close'), () => voidSelection(app))
    ),
    zone ? label(t('Name'), prop(app, obj, 'name', text(obj.name))) : xy(app, obj),
    zone
      ? label(
          t('Type'),
          select(zones(), obj.kind, (v) => app.update(() => (obj.kind = v), keep))
        )
      : null,
    zone && fitted(app.f) ? note(fmt((obj.b[0] - obj.a[0]) * (obj.b[1] - obj.a[1])) + ' m²') : null,
    remove(app)
  );
}
async function matchReceivers(app) {
  const names = [
    ...new Set(
      app.p.floors.flatMap((f) =>
        f.samples.filter((s) => s.band === app.band && !s.uplink && s.terminal).map((s) => s.terminal)
      )
    )
  ];
  check(names.length >= 2, 'Record readings from two receivers first');
  const reference = select(names.map((s) => [s, s])),
    list = box('stack');
  let changes;
  const refresh = () => {
    changes = offsets(app.p, app.band, reference.value);
    list.replaceChildren(...changes.map((v) => box('between', v.terminal, v.count + ' × ' + v.bias + ' dB')));
    if (!changes.length) list.append(note(t('No matching samples')));
  };
  refresh();
  reference.onchange = refresh;
  if (
    !(await ask(
      app.root,
      t('Match receivers'),
      [
        label(t('Reference receiver'), reference),
        note(
          t(
            'Pair readings at the same point, band and BSSID within 30 seconds. Reserve separate validation points.'
          )
        ),
        list
      ],
      t('Apply corrections')
    ))
  )
    return;
  check(changes.length, 'No matching samples');
  app.update((p) => {
    for (const f of p.floors)
      for (const s of f.samples)
        if (s.band === app.band && !s.uplink) {
          if (s.terminal === reference.value) s.bias = 0;
          else s.bias = changes.find((v) => v.terminal === s.terminal)?.bias ?? s.bias;
        }
  });
}
async function fit(app) {
  const result = await app.compute('fit');
  if (!result) return;
  check(!result.reason, result.reason);
  const { cal, before, after, validation } = result;
  const metric = (k, title) => box('between', title, fmt(before[k]) + ' → ' + fmt(after[k]) + ' dB');
  const worst = app.p.floors.find((f) => f.id === after.floor);
  if (
    await ask(
      app.root,
      t('Calibration preview'),
      [
        title(app.bandLabel, badge(cal.points + ' ' + t('Samples'))),
        note(t('Reference correction') + ' ' + cal.offset + ' dB · n ' + (cal.exponent ?? t('Environment'))),
        ...Object.entries(cal.adjust).map(([k, v]) =>
          note(t(materials[k][0]) + ' ' + materials[k][1] + ' mm · ' + v + ' dB')
        ),
        title(validation ? t('Held-out points') : t('Training points only'), after.n),
        metric('median', t('Median error')),
        metric('p90', 'P90'),
        note(
          t('Largest error') +
            ' · ' +
            [worst?.name, worst?.zones.find((z) => z.id === after.room)?.name].filter(Boolean).join(' · ')
        ),
        ...(after.p90 > before.p90 ? [box('warn-bar', t('Validation error increased'))] : [])
      ],
      t('Apply locally')
    )
  )
    app.update((p) => (p.calibration[app.band] = cal));
}
function analysis(app) {
  const f = app.f,
    calc = app.cells?.now,
    cal = app.p.calibration[app.band];
  const names = f.zones
    .filter((z) => z.kind === 'target' || z.kind === 'room')
    .map((z) => {
      const area = calc?.areas.find((a) => a.id === z.id);
      return box(
        'between',
        z.name || t(z.kind === 'room' ? 'Room' : 'Priority area'),
        area && area.area ? fmt((area.good / area.area) * 100) + '%' : '—'
      );
    });
  const list = f.samples
    .filter((s) => s.band === app.band)
    .map((s) =>
      button(
        [
          box(
            'stack',
            s.terminal || fmt(s.rssi) + ' dBm',
            note(s.uplink ? t('Uplink') : s.holdout ? t('Validation') : t('Downlink'))
          ),
          fmt(s.rssi) + ' dBm'
        ],
        () => {
          app.selected = [s.id];
          app.panel();
          app.paint();
        },
        'between'
      )
    );
  const ref = number(cal.offset, -30, 30),
    n = number(cal.exponent ?? '', 1, 6);
  n.required = false;
  n.placeholder = t('Environment');
  return [
    section(t('Coverage by area'), names.length ? names : note(t('Mark a room or a priority area first.'))),
    section(
      null,
      title(t('Field calibration'), badge(cal.points + ' ' + t('Samples'))),
      box(
        'pair',
        label(
          t('Offset (dB)'),
          control(ref, (v) => app.update(() => (cal.offset = v)))
        ),
        label(
          t('Path exponent'),
          control(n, (v) => app.update(() => (cal.exponent = Number.isFinite(v) ? v : null)))
        )
      ),
      button(t('Record measurement'), () => app.chooseTool('sample'), '', 'sample'),
      button(
        t('Match receivers'),
        action(app, () => matchReceivers(app))
      ),
      box(
        'hrow',
        button(
          t('Calibrate'),
          action(app, () => fit(app)),
          'primary'
        ),
        button(t('Reset model'), () => app.update((p) => (p.calibration[app.band] = defaults())))
      )
    ),
    list.length ? section(t('Samples'), ...list) : null
  ];
}

export function panel(app) {
  if (app.tab === 'proposal') return advicePanel(app);
  const change = (k) => {
    app.side = k;
    app.selected = [];
    app.panel();
    app.paint();
  };
  const nav = tabs(
    [
      ['devices', t('APs')],
      ['drawing', t('Drawing')],
      ['analysis', t('Analysis')]
    ],
    app.side,
    change
  );
  let children;
  if (app.ap) children = apPanel(app, app.ap);
  else if (app.selectedWall) children = wallPanel(app);
  else if (app.entry) children = [objectPanel(app, app.entry)];
  else if (app.side === 'devices') children = devices(app);
  else if (app.side === 'drawing') children = drawing(app);
  else children = analysis(app);
  return box('pane', nav, ...children);
}
