import {
  el,
  box,
  t,
  button,
  select,
  fmt,
  label,
  checkLine,
  checkbox,
  ask,
  number,
  text,
  note,
  badge,
  title,
  section
} from './ui.js';
import { bind, check, allAPs, fitted, validate, apAt, floor, project, uid } from './project.js';
import { payload, snapshot, applyPreview } from './store.js';
import { channelSets, powerSet, candidateProfile, applySimulation } from './simulate.js';

export async function refresh(app, apply = false) {
  const project = app.p,
    seq = app.viewSeq;
  const stock = await app.api.inventory();
  check(project === app.p && seq === app.viewSeq, 'The project has changed. Try again');
  check(!stock.storage_error, 'Wireless plan storage needs repair');
  check(stock.schema === 1 && stock.active, 'Wireless planning extension is unavailable');
  app.stock = stock;
  if (apply) {
    const changes = [];
    for (const a of allAPs(app.p))
      if (a.identity) {
        const device = app.devices.find((d) => d.identity === a.identity);
        if (!device) throw Error('An AP binding is no longer available');
        changes.push([a, device]);
      }
    if (changes.length)
      app.update(() => {
        for (const [a, d] of changes) bind(a, d);
      });
    else app.render();
  } else app.render();
}
export async function sync(app) {
  check(app.linked, 'Wireless planning extension is unavailable');
  check(app.api.writable, 'Permission denied');
  check(!app.demo && allAPs(app.p).some((a) => a.identity), 'Place between 1 and 32 managed APs');
  check(app.p.floors.every(fitted), 'Calibrate the drawing first');
  const p = app.p,
    seq = app.viewSeq;
  const matrix = await app.compute('matrix');
  if (!matrix) return;
  await refresh(app);
  const ref = app.reference;
  if ((ref?.revision || 0) !== p.revision) {
    if (
      await ask(
        app.root,
        t('Wireless plan changed. Reload it before continuing'),
        [note(t('Save a copy to keep this draft without overwriting the controller.'))],
        t('Save a copy')
      )
    ) {
      const { save } = await import('./projects.js');
      await save(app, true);
    }
    return;
  }
  const name = text(ref?.name || 'TPAC · ' + p.id.slice(-6), { required: true }),
    geometry = checkbox(false),
    schedule = checkbox(false),
    preview = box('preview-data'),
    size = box('note');
  const summary = () => payload(p, matrix, name.value.trim(), geometry.checked, schedule.checked);
  const update = () => {
    const data = summary(),
      body = JSON.stringify(data);
    preview.textContent = JSON.stringify(data, null, 2);
    size.textContent =
      matrix.length +
      ' ' +
      t('Radios') +
      ' · ' +
      fmt(new TextEncoder().encode(body).length / 1024) +
      ' KiB / 48 KiB';
  };
  update();
  for (const item of [geometry, schedule, name]) item.oninput = update;
  const agreed = await ask(
    app.root,
    t('Sync to controller'),
    [
      label(t('Shared name'), name),
      checkLine(t('Include geometry and AP positions'), geometry),
      checkLine(t('Use for scheduled recommendations'), schedule),
      note(t('By default only the prediction matrix, AP identities and calibration summary are shared.')),
      note(t('Background images, virtual APs and receiver IDs stay local. No AP settings are changed.')),
      size,
      el('details', '', el('summary', '', t('Review data')), preview)
    ],
    t('Sync')
  );
  if (!agreed) return;
  check(p === app.p && seq === app.viewSeq, 'The project has changed. Try again');
  const data = summary();
  check(
    new TextEncoder().encode(JSON.stringify(data)).length <= app.stock.max_bytes,
    'Wireless plan too large. Send only the matrix'
  );
  const result = await app.api.update(p.id, p.revision, data, false);
  if (p !== app.p || seq !== app.viewSeq) {
    app.stock.projects = result.projects;
    throw Error('The project has changed. Try again');
  }
  p.revision = result.revision;
  p.origin = 'confirmed';
  app.dirty = false;
  app.unsaved = true;
  app.stock.projects = result.projects;
  app.advice = null;
  app.suggestion = null;
  app.switchTab('proposal');
  app.message(t('Synchronized') + ' · r' + result.revision);
  await query(app);
}

async function query(app) {
  check(
    !app.dirty && app.reference?.revision === app.p.revision && app.p.revision,
    'Sync the current project first'
  );
  const p = app.p,
    seq = app.viewSeq;
  const data = await app.api.preview(p.id, p.revision);
  if (
    p !== app.p ||
    seq !== app.viewSeq ||
    app.dirty ||
    p.id !== data.floorplan.id ||
    p.revision !== data.floorplan.revision
  )
    return;
  app.advice = data;
  app.suggestion = { p: applyPreview(p, data.rows), name: t('AC recommendations') };
  app.rebuild();
}
async function remove(app, ref) {
  if (
    !(await ask(
      app.root,
      t('Remove controller copy'),
      [
        title(ref.name + ' · r' + ref.revision),
        note(t('Scheduled use will stop. AP settings and local projects are kept.'))
      ],
      t('Delete')
    ))
  )
    return;
  const data = await app.api.update(ref.id, ref.revision, {}, true);
  app.stock.projects = data.projects;
  if (ref.id === app.p.id) {
    app.p.revision = 0;
    app.p.origin = null;
    app.dirty = true;
    app.unsaved = true;
    app.suggestion = app.advice = null;
  }
  app.render();
  app.message(t('Controller copy removed'));
}
async function loadGeometry(app, ref) {
  const { project: item } = await app.api.read(ref.id);
  check(item.revision === ref.revision, 'Wireless plan changed. Reload it before continuing');
  check(item.geometry, 'This version only contains a prediction matrix');
  if (!(await app.discard())) return;
  const p = project(item.name);
  p.floors = item.geometry.map((src, i) => {
    const f = floor(i + 1 + 'F', src.width, src.depth);
    for (const k of ['height', 'slab', 'scale', 'environment', 'anchors']) f[k] = src[k];
    f.walls = src.walls.map(([x, y, u, v, material, lo, hi]) => ({
      id: uid(),
      a: [x, y],
      b: [u, v],
      material,
      loss: [lo, hi]
    }));
    f.zones = src.zones.map(([kind, x, y, u, v]) => ({ id: uid(), kind, name: '', a: [x, y], b: [u, v] }));
    for (const [key, x, y, z, mount, yaw] of src.aps) {
      const device = app.devices.find((d) => d.identity === key);
      const ap = apAt(x, y, device?.model || 'AP', mount);
      ap.z = z;
      ap.yaw = yaw;
      for (const r of ap.radios) r.enabled = false;
      for (const row of item.matrix.filter((r) => r.identity === key)) {
        ap.radios[row.number - 1] = { enabled: true, channel: row.channel, width: row.width, power: row.power };
        p.goal[row.number - 1] = row.minimum;
      }
      f.aps.push(ap);
    }
    return f;
  });
  p.calibration = item.calibration.map((c) => ({ exponent: null, ...c, adjust: {} }));
  app.start(validate(p));
  app.message(t('Geometry opened as an unbound copy'));
}
export function changeLog(app) {
  const actions = box(
    'hrow',
    button(t('Refresh'), () => app.run(() => refresh(app)), '', 'refresh'),
    el('a', { href: app.api.jobs, class: 'btn' }, t('Task history'))
  );
  const entries = app.refs.map((ref) => {
    const del = button(t('Remove controller copy'), () => app.run(() => remove(app, ref)), 'danger');
    del.disabled = !app.linked || !app.api.writable;
    return box(
      'between entry',
      box(
        'stack',
        title(ref.name, badge('r' + ref.revision, ref.scheduled ? 'ok' : '')),
        note(new Date(ref.updated * 1000).toLocaleString() + (ref.scheduled ? ' · ' + t('Scheduled') : ''))
      ),
      box(
        'hrow',
        ref.geometry === false
          ? note(t('Prediction matrix only'))
          : button(t('Open geometry'), () => app.run(() => loadGeometry(app, ref))),
        del
      )
    );
  });
  return box(
    'card log',
    title(t('Controller copies'), actions),
    entries.length ? entries : note(t('No synchronized projects')),
    note(t('Removing a controller copy never deletes a managed AP.'))
  );
}

export async function compare(app) {
  const choices = allAPs(app.p).filter((a) => a.radios[app.band].enabled);
  check(choices.length, 'No active transmitter on this band');
  const choose = select(
    choices.map((a) => [a.id, a.name || a.model]),
    app.ap?.id || choices[0].id
  );
  const r = () => choices.find((a) => a.id === choose.value).radios[app.band];
  const power = number(r().power, -10, 40),
    channel = number(r().channel, app.band ? 32 : 1, app.band ? 177 : 14, 1);
  const width = select(
    (app.band ? [20, 40, 80, 160] : [20, 40]).map((w) => [w, w + ' MHz']),
    r().width
  );
  const enabled = checkbox(r().enabled);
  choose.onchange = () => {
    power.value = r().power;
    channel.value = r().channel;
    width.value = r().width;
    enabled.checked = r().enabled;
  };
  if (
    !(await ask(
      app.root,
      t('Compare a virtual change') + ' · ' + app.bandLabel,
      [
        label(t('Access point'), choose),
        box('pair', label(t('Channel'), channel), label(t('Channel width'), width)),
        label(t('Power (dBm)'), power),
        checkLine(t('Enabled'), enabled),
        note(t('Local simulation only. No AP settings are changed.'))
      ],
      t('Compare')
    ))
  )
    return;
  const p = snapshot(app.p),
    a = allAPs(p).find((x) => x.id === choose.value);
  a.radios[app.band] = {
    power: +power.value,
    channel: +channel.value,
    width: +width.value,
    enabled: enabled.checked
  };
  app.suggestion = { name: t('Simulation'), local: true, p: validate(p) };
  app.advice = null;
  app.rebuild();
}

async function planVirtual(app) {
  const band = app.band;
  const choices = (list) => list.map((v) => [v, checkbox(true)]);
  const caps = allAPs(app.p)
    .filter((a) => !a.identity && a.radios[band].enabled)
    .map((a) => candidateProfile(a.model, band, app.devices));
  check(caps.length, 'Add a virtual AP on this band first');
  const usable = (list, key) => choices(list.filter((v) => caps.some((c) => !c || c[key].includes(v))));
  const channels = usable(channelSets[band], 'channel'),
    powers = usable(powerSet, 'power');
  const row = (values) =>
    box(
      'choices',
      values.map(([v, control]) => checkLine(String(v), control))
    );
  const selected = (values) => values.filter(([, element]) => element.checked).map(([v]) => v);
  if (
    !(await ask(
      app.root,
      t('Optimize virtual APs') + ' · ' + app.bandLabel,
      [
        title(t('Candidate channels')),
        row(channels),
        title(t('Candidate power levels (dBm)')),
        row(powers),
        note(t('Current values remain candidates. Channel width is fixed.')),
        note(t('Only virtual APs can change. Check local channel rules and AP capabilities before deployment.'))
      ],
      t('Calculate')
    ))
  )
    return;
  const changes = await app.compute('simulate', {
    options: {
      channels: selected(channels),
      powers: selected(powers),
      inventory: app.devices.map(({ model, radios }) => ({ model, radios }))
    }
  });
  if (!changes) return;
  if (!changes.length) {
    app.suggestion = null;
    app.advice = null;
    app.rebuild();
    app.message(t('No significant improvement'));
    return;
  }
  const p = snapshot(app.p);
  applySimulation(p, band, changes);
  app.suggestion = { name: t('Virtual AP plan'), local: true, p: validate(p), changes };
  app.advice = null;
  app.rebuild();
}

const summary = (v) => v.channel + ' · ' + v.width + ' MHz · ' + v.power + ' dBm';
function simulationPanel(app) {
  const changes = app.suggestion?.changes;
  const aps = allAPs(app.p);
  const rows = (changes || []).map((row) => {
    const a = aps.find((v) => v.id === row.id);
    return box(
      'entry stack',
      title(a.name || a.model),
      box('mono', summary(row.from)),
      box('change', '→ ' + summary(row.to))
    );
  });
  const run = button(t('Optimize virtual APs'), () => app.run(() => planVirtual(app)), 'primary', 'ap');
  run.disabled = !aps.some((a) => !a.identity && a.radios[app.band].enabled) || !fitted(app.f);
  const apply = button(t('Apply to drawing'), () => app.update((p) => applySimulation(p, app.band, changes)));
  return section(
    t('Simulation'),
    run,
    button(t('Compare a virtual change'), () => app.run(() => compare(app)), '', 'compare'),
    ...rows,
    changes ? apply : null,
    note(t('Local simulation only. No AP settings are changed.'))
  );
}

const reasons = {
  manual: 'Manual settings',
  frozen: 'Suggestions frozen',
  one_block: 'All primary channels share one block',
  missing_measurement: 'No recent survey',
  expired: 'Survey expired',
  missing_neighbors: 'Neighbor scan missing',
  incomplete_window: 'Not all channels were measured in this window',
  unknown_secondary: 'Unknown secondary channel',
  keep_current: 'No significant improvement',
  keep_power: 'Keep transmit power',
  less_overlap: 'Less overlap',
  less_busy: 'Lower channel utilization',
  lower_capacity: 'Narrower channels reduce peak throughput',
  excess_overlap: 'Reduce overlap',
  coverage_gap: 'Improve edge coverage',
  weak_uplink: 'Weak client uplink',
  radio_unavailable: 'Radio unavailable for a trial',
  unverified_state: 'Waiting for current AP radio reports',
  neighbor_changed: 'Neighbor settings changed',
  no_candidates: 'No permitted candidates',
  missing_coverage: 'No matching coverage measurements',
  floorplan_estimate: 'Predicted from the floor plan',
  uplink_unknown: 'Client uplink not measured',
  external_unknown: 'External channel use unknown',
  survey_disagrees: 'Prediction differs by at least 10 dB. Using the survey',
  recalculate_after_trial: 'Recalculate after the first trial'
};
export function advicePanel(app) {
  const ref = app.reference,
    ready = ref && ref.revision === app.p.revision && !app.dirty;
  const start = button(
    ready ? t('Recalculate') : t('Sync and calculate'),
    () => app.run(() => (ready ? query(app) : sync(app))),
    'primary'
  );
  start.disabled = !app.linked || (!ready && !app.api.writable);
  const items = [];
  for (const row of app.advice?.rows || []) {
    const d = app.devices.find((v) => v.identity === row.identity);
    for (const s of row.suggestions)
      if (s.number === app.band + 1) {
        const old = summary(s.current),
          to = summary(s.proposal);
        items.push(
          box(
            'entry stack',
            title(d?.name || row.identity),
            box('mono', old),
            old !== to ? box('change', '→ ' + to) : null,
            note([...new Set(s.reasons.map((r) => t(reasons[r] || 'Unknown')))].join(' · '))
          )
        );
      }
  }
  const target = app.api.tuning + (ready ? '#floorplan=' + app.p.id + '.' + ref.revision : '#tuning');
  const bound = allAPs(app.p).some((a) => a.identity);
  start.disabled ||= !bound;
  const ac = section(
    t('AC recommendations'),
    ready
      ? badge(ref.name + ' · r' + ref.revision, 'ok')
      : note(t('Sync a plan with managed APs to compare supported radio changes.')),
    start,
    ready ? el('a', { href: target, class: 'btn' }, t('Review in radio optimization')) : null,
    items,
    ready ? note(t('The controller rechecks permissions and measurements before a trial.')) : null
  );
  const sim = simulationPanel(app);
  return box('pane', bound && !app.suggestion?.local ? [ac, sim] : [sim, ac]);
}
