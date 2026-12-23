import { draw } from './paint.js';
import { el, box, t, bands, fmt, saveAs } from './ui.js';
import { fitted } from './project.js';
import { bitmap } from './paint.js';

const radio = (r) => (r.enabled ? [r.channel, r.width + ' MHz', r.power + ' dBm'].join(' · ') : t('Disabled'));
function inventory(f, personal) {
  return f.aps.map((a, i) => [
    personal ? a.name || a.model : 'AP ' + (i + 1),
    a.model,
    a.identity ? t('Existing') : t('Proposed'),
    fmt(a.x, 2),
    fmt(a.y, 2),
    fmt(a.z, 2),
    t(a.mount === 'ceiling' ? 'Ceiling' : 'Wall mount'),
    a.yaw + '°',
    ...a.radios.map(radio)
  ]);
}
function columns() {
  return [
    t('Access point'),
    t('Model'),
    t('Type'),
    'X (m)',
    'Y (m)',
    'Z (m)',
    t('Mounting'),
    t('Azimuth'),
    ...bands
  ];
}
export function csvCell(value) {
  let s = String(value);
  if (/^\s*[=@+-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function inventoryFile(p, personal) {
  const rows = [[t('Floor'), ...columns()]];
  for (const [i, f] of p.floors.entries())
    for (const row of inventory(f, personal)) rows.push([personal ? f.name : i + 1 + 'F', ...row]);
  saveAs(
    new Blob(['\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    }),
    'tpac-aps.csv'
  );
}
const table = (names, rows) =>
  el(
    'table',
    '',
    el(
      'thead',
      '',
      el(
        'tr',
        '',
        names.map((v) => el('th', '', v))
      )
    ),
    el(
      'tbody',
      '',
      rows.map((row) =>
        el(
          'tr',
          '',
          row.map((v) => el('td', '', String(v)))
        )
      )
    )
  );
const css =
  'body{font:14px/1.5 system-ui,sans-serif;max-width:1100px;color:#1d2938;margin:20px auto;padding:0 16px}' +
  'h1,h2,h3,h4{margin:.65em 0} h1{font-size:24px}h3{display:flex;gap:16px}img{display:block;width:100%;height:auto}' +
  'table{width:100%;font-size:11px;border-collapse:collapse;margin:1em 0;overflow-wrap:anywhere}th,td{padding:5px;border-bottom:1px solid #ccd4db;text-align:left}' +
  'figure{margin:0;flex:1}figcaption{font-weight:600;margin:.5em 0}.maps{display:flex;gap:12px}.key{display:inline-block;width:120px;height:9px;background:linear-gradient(90deg,#b55187,#815cbc,#537cde,#259cc7,#22bfab,#95d378,#d1ee56);border-radius:8px}' +
  'p{color:#475462;font-size:12px}.legend{display:flex;gap:8px;align-items:center}' +
  '@page{margin:12mm;size:A4 landscape}@media print{*{print-color-adjust:exact}section+section{break-before:page}tr,figure,.maps{break-inside:avoid}img{max-height:96mm;object-fit:contain}}';
export async function report(app, background, personal, single) {
  const html = document.implementation.createHTMLDocument('TPAC · ' + t('Wireless planning'));
  const meta = html.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  html.head.prepend(meta);
  const policy = html.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  html.head.append(policy, el('style', '', css));
  const p = app.p;
  const pages = single ? [app.index] : p.floors.map((_, i) => i);
  for (const i of pages) {
    const f = p.floors[i];
    let image = null;
    try {
      if (background && app.images.has(f.image)) image = await createImageBitmap(app.images.get(f.image).blob);
      for (const b of [0, 1]) {
        const page = el('section', '');
        const title = personal ? p.name || t('Wireless planning') : t('Wireless planning');
        page.append(el('h1', '', title + ' · ' + (personal ? f.name : i + 1 + 'F') + ' · ' + bands[b]));
        page.append(
          el(
            'p',
            '',
            t('Prediction only. External activity and client association are not measured.'),
            ' ',
            t('Samples') + ' ' + f.samples.filter((s) => s.band === b).length,
            ' · ',
            t('Target') + ' ' + p.goal[b] + ' dBm',
            ' · ',
            t('Receiver height (m)') + ' ' + p.rx,
            ' · ',
            t('Drawing revision') + ' ' + f.version
          )
        );
        if (!fitted(f)) page.append(el('h3', '', t('Unscaled')));
        else {
          const other = app.suggestion?.p,
            grid = await app.compute('grid', { floor: f.id, band: b, size: 16000, proposal: other });
          if (!grid) return;
          const maps = box('maps');
          const scenarios = [[p, grid.now, t('Current plan')]];
          if (other) scenarios.push([other, grid.next, app.suggestion.name]);
          for (const [scenario, g, name] of scenarios) {
            const canvas = el('canvas', '');
            draw(canvas, 1280, 620, {
              p: scenario,
              f: scenario.floors[i],
              band: b,
              zoom: { k: 1, x: 0, y: 0 },
              image,
              map: bitmap(g, 'coverage', p.cut[b]),
              layer: 'coverage',
              report: true
            });
            maps.append(
              el(
                'figure',
                '',
                el('img', { src: canvas.toDataURL('image/png'), alt: name }),
                el(
                  'figcaption',
                  '',
                  name +
                    ' · ' +
                    t('Meets target') +
                    ' ' +
                    fmt(g.good) +
                    '% · ' +
                    t('Blind spots') +
                    ' ' +
                    fmt(g.blind) +
                    ' m² · ' +
                    t('Channel conflict') +
                    ' ' +
                    fmt(g.conflictRate) +
                    '%'
                )
              )
            );
          }
          page.append(maps, box('legend', p.cut[b], el('span', 'key'), '−35 dBm'));
          if (grid.now.areas.length)
            page.append(
              table(
                [t('Room'), t('Area') + ' (m²)', ...scenarios.map((v) => v[2] + ' (%)')],
                grid.now.areas.map(({ id, area }, i) => {
                  const z = f.zones.find((v) => v.id === id);
                  return [
                    personal && z?.name
                      ? z.name
                      : t(z?.kind === 'target' ? 'Priority area' : 'Room') + ' ' + (i + 1),
                    fmt(area),
                    ...scenarios.map((v) => (area ? fmt((v[1].areas[i]?.good / area) * 100) : '—'))
                  ];
                })
              )
            );
        }
        page.append(el('h4', '', t('Current plan')), table(columns(), inventory(f, personal)));
        if (app.suggestion)
          page.append(
            el('h4', '', app.suggestion.name),
            table(columns(), inventory(app.suggestion.p.floors[i], personal))
          );
        page.append(el('p', '', t('Estimated patterns and wall materials require on-site verification.')));
        html.body.append(page);
      }
    } finally {
      image?.close();
    }
  }
  saveAs(
    new Blob(['<!doctype html>', html.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }),
    'tpac-report.html'
  );
  app.message(t('Open the offline report and print to PDF.'));
}
