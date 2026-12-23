import {
  el,
  box,
  t,
  select,
  fmt,
  label,
  checkLine,
  checkbox,
  ask,
  number,
  text,
  note,
  fileDialog,
  saveAs,
  title
} from './ui.js';
import { project, floor, uid, copy, example, validate, fitted, slabLoss, check, allAPs } from './project.js';
import { local, snapshot } from './store.js';
import { drawing, exportProject } from './files.js';
import { draw } from './paint.js';
import { report, inventoryFile } from './report.js';

export async function save(app, asCopy = false) {
  const input = text(app.demo ? '' : app.p.name, { required: true, placeholder: t('Project name') });
  const duplicate = checkbox(asCopy);
  if (
    !(await ask(
      app.root,
      t('Save on this device'),
      [
        label(t('Project name'), input),
        checkLine(t('Save as a separate project'), duplicate),
        note(t('This browser will store your drawing and measurements. No controller data is changed.'))
      ],
      t('Save')
    ))
  )
    return;
  const p = snapshot(app.p);
  p.name = input.value.trim();
  check(p.name);
  if (duplicate.checked) {
    p.id = uid();
    p.revision = 0;
    p.origin = null;
  }
  const original = app.p,
    seq = app.viewSeq;
  await local(app.api.username, 'save', p.id, p, app.images);
  check(original === app.p && seq === app.viewSeq, 'The project has changed. Try again');
  app.journal.p = p;
  app.unsaved = false;
  app.demo = false;
  if (duplicate.checked) {
    app.suggestion = null;
    app.dirty = true;
    app.advice = null;
    app.rebuild();
  } else app.render();
  app.message(t('Saved locally'));
}

export async function library(app) {
  const projects = await local(app.api.username, 'list');
  projects.sort((a, b) => b.updated - a.updated);
  if (!projects.length) {
    app.message(t('No saved projects in this browser'));
    return;
  }
  const choose = select(
    projects.map((item) => [
      item.id,
      item.name + ' · ' + item.floors + 'F · ' + new Date(item.updated).toLocaleString()
    ])
  );
  let remove = false;
  const del = checkbox();
  del.addEventListener('change', () => (remove = del.checked));
  if (
    !(await ask(
      app.root,
      t('Local projects'),
      [label(t('Project'), choose), checkLine(t('Remove local copy'), del)],
      t('Continue')
    ))
  )
    return;
  if (remove) {
    if (
      await ask(
        app.root,
        t('Remove local copy'),
        [note(t('This deletes the saved drawing from this browser only.'))],
        t('Delete')
      )
    ) {
      await local(app.api.username, 'delete', choose.value);
      if (choose.value === app.p.id) {
        app.unsaved = true;
        app.render();
      }
      app.message(t('Local copy removed'));
    }
    return;
  }
  if (!(await app.discard())) return;
  const item = await local(app.api.username, 'load', choose.value);
  check(item, 'Project no longer exists');
  app.start(validate(item.p), item.images, false, true);
}

export async function open(app) {
  const choice = select([
    ['file', t('Project file') + ' · JSON / TPWP / ZIP'],
    ['library', t('Saved on this device')],
    ['example', t('Sample apartment')]
  ]);
  if (!(await ask(app.root, t('Open project'), [label(t('Source'), choice)], t('Open')))) return;
  if (choice.value === 'library') return library(app);
  if (!(await app.discard())) return;
  if (choice.value === 'example') {
    app.start(example(t), new Map(), true);
    return;
  }
  fileDialog('.json,.tpwp,.zip', (file) =>
    app.run(async () => {
      const result = await app.compute('import', { file, p: null });
      if (!result) return;
      const { p, images, warnings } = result;
      const models = [...new Set(allAPs(p).map((a) => a.model))];
      const walls = new Set(p.floors.flatMap((f) => f.walls.map((w) => w.material)));
      const list = p.floors.map((f) =>
        box(
          'between',
          f.name,
          (fitted(f) ? fmt(f.width) + ' × ' + fmt(f.depth) + ' m' : t('Unscaled')) +
            ' · ' +
            f.walls.length +
            ' ' +
            t('Walls') +
            ' · ' +
            f.aps.length +
            ' AP'
        )
      );
      if (
        await ask(
          app.root,
          t('Import as a new project'),
          [
            title(p.name || t('Untitled project')),
            box('stack', list),
            note([...models, walls.size + ' ' + t('Materials')].join(' · ')),
            ...warnings.map((w) => box('warn-bar', t(w))),
            note(t('All imported APs are virtual until you bind them.'))
          ],
          t('Import')
        )
      )
        app.start(p, images);
    })
  );
}

export async function projectMenu(app) {
  const name = text(app.p.name, { placeholder: t('Untitled project') });
  const choice = select([
    ['rename', t('Rename')],
    ['copy', t('Save a copy')],
    ['library', t('Local projects')],
    ['sample', t('Sample apartment')]
  ]);
  if (!(await ask(app.root, t('Project'), [label(t('Project name'), name), label(t('Action'), choice)]))) return;
  if (choice.value === 'copy') return save(app, true);
  if (choice.value === 'library') return library(app);
  if (choice.value === 'sample') {
    if (await app.discard()) app.start(example(t), new Map(), true);
    return;
  }
  if (name.value.trim() !== app.p.name) app.update((p) => (p.name = name.value.trim()));
}

async function choosePage(app, count) {
  const page = number(1, 1, count, 1);
  return (await ask(app.root, t('Import PDF'), [label(t('Page') + ' · 1 – ' + count, page)], t('Import')))
    ? +page.value
    : 0;
}
export async function changeImage(app, mode) {
  const adding = mode === 'add',
    replacing = mode === 'replace',
    fresh = mode === 'new';
  if (fresh && !(await app.discard())) return;
  const file = el('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,application/pdf,.pdf',
    required: replacing
  });
  const name = text(fresh ? '' : adding ? app.p.floors.length + 1 + 'F' : app.f.name, {
    placeholder: t('Untitled project')
  });
  const w = number(18, 0.15, 5000),
    d = number(10, 0.15, 5000),
    dim = box('pair', label(t('Width (m)'), w), label(t('Depth (m)'), d));
  file.onchange = () => (dim.hidden = !!file.files.length);
  const heading = replacing ? t('Replace drawing') : adding ? t('Add floor') : t('New project');
  if (
    !(await ask(
      app.root,
      heading,
      [
        ...(replacing ? [] : [label(adding ? t('Floor name') : t('Project name'), name)]),
        label(t('Drawing') + ' · PNG / JPEG / PDF', file),
        note(t('Up to 20 MiB. Leave blank to draw on a metric grid.')),
        ...(replacing ? [] : [dim])
      ],
      t('Continue')
    ))
  )
    return;
  const f = fresh ? floor() : adding ? floor(name.value.trim() || 'F') : copy(app.f);
  const next = fresh ? project(name.value.trim()) : null;
  let result;
  if (file.files.length) {
    const selected = file.files[0];
    check(selected.size <= 20 * 1024 * 1024, 'Drawing exceeds 20 MiB');
    if ((await selected.slice(0, 1).text()) === '%') result = await drawing(selected, (n) => choosePage(app, n));
    else result = await app.compute('image', { p: null, bytes: new Uint8Array(await selected.arrayBuffer()) });
    if (!result) return;
    const [px, py] = result.pixels;
    if (replacing) {
      const preview = el('canvas', { class: 'preview' });
      const image = await createImageBitmap(result.blob);
      draw(preview, 780, 390, {
        p: app.p,
        f,
        band: app.band,
        zoom: { k: 1, x: 0, y: 0 },
        image,
        layer: 'lines',
        report: true
      });
      image.close();
      const mismatch = Math.abs(px / py / (f.width / f.depth) - 1) > 0.02;
      if (
        !(await ask(
          app.root,
          t('Check wall alignment'),
          [
            preview,
            note(t('Existing objects keep their coordinates. Check the scale again.')),
            ...(mismatch ? [box('warn-bar', t('Aspect ratio differs. The replacement may be stretched.'))] : [])
          ],
          t('Replace drawing')
        ))
      )
        return;
      f.version++;
      f.drafts = [];
      f.anchors = [];
      delete f.ruler;
      delete f.sketch;
    } else {
      f.width = (18 * px) / Math.max(px, py);
      f.depth = (18 * py) / Math.max(px, py);
    }
    f.image = uid();
    f.pixels = result.pixels;
    f.source = 'image';
    f.scale = null;
    check(f.width >= 0.15 && f.depth >= 0.15, 'Invalid image proportions');
  } else {
    f.width = w.valueAsNumber;
    f.depth = d.valueAsNumber;
  }
  if (fresh) {
    next.floors = [f];
    app.start(next, result ? new Map([[f.image, result]]) : new Map());
  } else {
    if (result) app.images.set(f.image, result);
    const success = app.update(
      (p, _) => {
        if (adding) p.floors.push(f);
        else p.floors[app.index] = f;
      },
      { reset: true }
    );
    if (!success) {
      app.journal.gc();
      return;
    }
    if (adding) {
      app.index = app.p.floors.length - 1;
      app.resetFloor();
    }
  }
  app.side = 'drawing';
  app.chooseTool(result ? 'scale' : 'wall');
}

export async function scaleFloor(app) {
  const f = app.f,
    name = text(f.name, { required: true }),
    height = number(f.height, 0.3, 60);
  const env = select(
    [t('Open space'), t('Semi-open'), t('Enclosed'), t('Corridor')].map((name, i) => [i, name]),
    f.environment
  );
  const slab = select(
    [
      ['custom', t('Custom loss')],
      ['0', t('Standard slab')],
      ['1', t('Reinforced slab')],
      ['2', t('Light slab')]
    ],
    'custom'
  );
  const lo = number(f.slab[0], 0, 80),
    hi = number(f.slab[1], 0, 80);
  slab.onchange = () => {
    if (slab.value !== 'custom') [lo.value, hi.value] = slabLoss[+slab.value];
  };
  const position = select(
    app.p.floors.map((_, i) => [i, i + 1 + ' / ' + app.p.floors.length]),
    app.index
  );
  const remove = checkbox();
  remove.disabled = app.p.floors.length < 2;
  if (
    !(await ask(app.root, t('Floor settings'), [
      box('pair', label(t('Floor name'), name), label(t('Order from bottom'), position)),
      box('pair', label(t('Floor height (m)'), height), label(t('Environment'), env)),
      label(t('Slab below this floor'), slab),
      box('pair', label('2.4 GHz · dB', lo), label('5 GHz · dB', hi)),
      note(t('AP heights and receiver height are limited by the floor height.')),
      checkLine(t('Remove floor'), remove)
    ]))
  )
    return;
  if (remove.checked && !(await ask(app.root, t('Remove floor'), [note(f.name)], t('Remove')))) return;
  const prev = app.index;
  const ok = app.update(
    (p) => {
      const [current] = p.floors.splice(prev, 1);
      if (!remove.checked) {
        current.name = name.value.trim();
        current.height = +height.value;
        current.environment = +env.value;
        current.slab = [+lo.value, +hi.value];
        p.floors.splice(+position.value, 0, current);
      } else
        for (const other of p.floors)
          for (const s of other.samples) if (current.aps.some((a) => a.id === s.ap)) s.ap = null;
    },
    { reset: true }
  );
  if (ok && !remove.checked) {
    app.index = +position.value;
    app.resetFloor();
  }
}

export async function exportMenu(app) {
  const choice = select([
    ['json', t('Portable project') + ' · JSON'],
    ['html', t('Offline report') + ' · HTML / PDF'],
    ['csv', t('AP inventory') + ' · CSV']
  ]);
  const include = checkbox(),
    info = checkbox(),
    scope = select([
      ['all', t('All floors')],
      ['one', t('Current floor')]
    ]);
  const page = label(t('Report scope'), scope);
  page.hidden = true;
  choice.onchange = () => {
    page.hidden = choice.value !== 'html';
    include.disabled = choice.value === 'csv';
  };
  if (
    !(await ask(
      app.root,
      t('Export'),
      [
        label(t('Format'), choice),
        page,
        checkLine(t('Include background images'), include),
        checkLine(t('Include names and measurement labels'), info),
        note(t('Managed AP identities are always removed.'))
      ],
      t('Export')
    ))
  )
    return;
  if (choice.value === 'html') return report(app, include.checked, info.checked, scope.value === 'one');
  if (choice.value === 'csv') return inventoryFile(app.p, info.checked);
  saveAs(await exportProject(app.p, app.images, info.checked, include.checked), 'tpac-floorplan.json');
}
