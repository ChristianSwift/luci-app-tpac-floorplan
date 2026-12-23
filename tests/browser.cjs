// Optional end-to-end test. No network request leaves this loopback server.
/* global app, last */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const dir = path.resolve(__dirname, '../luci-app-tpac-floorplan/htdocs/luci-static/resources/tpac_floorplan');
const markup =
  '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>' +
  'body{margin:18px;background:#f8f9fa;font:14px system-ui}main{margin:auto;max-width:1380px}' +
  'html[data-darkmode=true] body{--text:#eff1f5;--text-3:#a1abb9;--s1:#151719;--s2:#21252a;--line:#343840;--accent-text:#beea22;--accent-line:#879940;--accent-soft:#2c3216;--ok-text:#30dfc4;--ok-soft:#163334;background:#0a0b0d}' +
  '</style><main></main><script type="module">' +
  'import {mount} from "./app.js";const inventory={active:true,schema:1,projects:[],max_bytes:49152,devices:[{identity:"02:00:00:00:01:02",name:"Studio",model:"TL-AP1308GI-PoE",radios:[{number:1,channel:1,width:20,power:20},{number:2,channel:36,width:80,power:20}]}]};' +
  'window.app=mount(document.querySelector("main"),{username:"demo",initial:inventory,inventory:async()=>inventory,writable:true,jobs:"#jobs",tuning:"#tuning",' +
  'update:async(id,revision,value,remove)=>{window.last=value;inventory.projects=remove?[]:[{name:value.name,id,revision:revision+1,updated:10000}];return {projects:inventory.projects,revision:remove?0:revision+1}},' +
  'preview:async(id,revision)=>({floorplan:{id,revision},rows:[]}),read:async id=>({project:window.last})});</script>';
function pdf() {
  const body = '0 0 0 RG 2 w 10 185 m 380 185 l 380 10 l 10 10 l h S 100 12 m 190 178 l S\n';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[0, 1].map(() => '<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 400 200] /Contents 5 0 R >>'),
    '<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream'
  ];
  let s = '%PDF-1.4\n',
    offsets = ['0000000000 65535 f \n'];
  objs.forEach((obj, i) => {
    offsets.push(String(s.length).padStart(10, '0') + ' 00000 n \n');
    s += i + 1 + ' 0 obj\n' + obj + '\nendobj\n';
  });
  return Buffer.from(
    s +
      'xref\n0 6\n' +
      offsets.join('') +
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
      s.length +
      '\n%%EOF\n'
  );
}
const server = createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  if (name === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end(markup);
    return;
  }
  if (!/^\/(?:vendor\/)?[\w.]+\.(js|css)$/.test(name) || !fs.existsSync(dir + name)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'text/css');
  fs.createReadStream(dir + name).pipe(res);
});
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  const p = await browser.newPage({ viewport: { width: 1370, height: 915 } });
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e);
    console.error(e.message);
  });
  p.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('blob:')) errors.push(Error('External request'));
  });
  p.setDefaultTimeout(6500);
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160));
  });
  const click = (name, root = p) => root.getByRole('button', { name, exact: true }).first().click();
  const choose = async (name) => {
    const dialog = p.locator('dialog[open]').last();
    const original = await dialog.elementHandle();
    await click(name, dialog);
    await p.waitForFunction((element) => !element.isConnected, original);
  };
  const loaded = () => p.waitForFunction(() => window.app?.cells?.now?.area > 1);
  const shot = async (name) => {
    if (process.env.SHOT_DIR)
      await p.screenshot({ path: path.join(process.env.SHOT_DIR, name + '.png'), fullPage: true });
  };
  const canvas = p.locator('canvas[data-mode]').first();
  const pos = async (x, y) => {
    const b = await canvas.boundingBox();
    return [b.x + b.width * x, b.y + b.height * y];
  };
  const tap = async (x, y) => p.mouse.click(...(await pos(x, y)));
  const change = async (x, y, u, v) => {
    await p.mouse.move(...(await pos(x, y)));
    await p.mouse.down();
    await p.mouse.move(...(await pos(u, v)), { steps: 6 });
    await p.mouse.up();
  };
  const selectTool = async (name) => p.locator('[data-tool="' + name + '"]').click();
  const consent = async () => {
    if (await p.getByText('Discard unsaved changes?', { exact: true }).isVisible()) await choose('Continue');
  };
  const download = async (kind) => {
    await click('Export');
    const d = p.locator('dialog');
    await d.locator('select').first().selectOption(kind);
    const file = p.waitForEvent('download');
    await choose('Export');
    return fs.readFileSync(await (await file).path());
  };
  try {
    await p.goto(base);
    await loaded();
    await shot('demo');
    assert.ok(await p.getByRole('button', { name: 'Sync', exact: true }).isDisabled());
    await p.evaluate(() => {
      app.stock = {};
      app.render();
    });
    await p.getByText(/Local planning only/).waitFor();
    assert.ok(await p.getByRole('button', { name: 'Sync', exact: true }).isDisabled());
    await p.evaluate(async () => {
      app.stock = { ...(await app.api.inventory()), schema: 9 };
      app.render();
    });
    assert.ok(await p.getByRole('button', { name: 'Sync', exact: true }).isDisabled());
    await p.evaluate(async () => {
      app.stock = await app.api.inventory();
      app.render();
    });
    assert.ok(await p.evaluate(() => app.cells.now.good > 0));
    for (const width of [375, 660, 820, 1060, 1370]) {
      await p.setViewportSize({ width, height: 915 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (width === 375) await shot('mobile');
    }
    await p.evaluate(() => (document.documentElement.dataset.darkmode = 'true'));
    await shot('night');
    await click('Recommendations');
    await click('Optimize virtual APs');
    await choose('Calculate');
    await loaded();
    await p.waitForFunction(() => app.cells?.next?.area > 0);
    assert.ok(
      await p.evaluate(() => app.cells.now.conflictRate > 0 && app.cells.next.conflictRate === 0 && !window.last)
    );
    await shot('optimization');
    await click('Apply to drawing');
    await loaded();
    assert.equal(await p.evaluate(() => app.cells.now.conflictRate), 0);
    await click('Undo');
    await click('Map');
    await loaded();
    await p.locator('.device').filter({ hasText: 'AP 02' }).click();
    const chooser = p.waitForEvent('filechooser');
    await click('Import pattern');
    const pattern = {
      mhz: 5240,
      az: [-180, 0, 180],
      polar: [0, 90, 180],
      db: [
        [0, -3, -6],
        [0, 1, -10],
        [0, -3, -6]
      ]
    };
    await (
      await chooser
    ).setFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pattern)) });
    await p.getByText('5240 MHz · Imported pattern').waitFor();
    await click('Undo');
    await loaded();
    assert.deepEqual(await p.evaluate(() => app.p.patterns), {});
    console.log('Local optimization, antenna import, preview, apply and undo passed');
    await click('Compare');
    await choose('Compare');
    await p.waitForFunction(() => app.cells?.next?.area > 0);
    await shot('compare');
    assert.equal(await canvas.count(), 1);
    assert.equal(await p.locator('.sheet').count(), 2);
    await click('End comparison');
    await loaded();
    await selectTool('wall');
    await change(0.2, 0.2, 0.35, 0.2);
    assert.equal(await p.evaluate(() => app.f.walls.length), 15);
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => app.tool), 'pointer');
    await click('Undo');
    assert.equal(await p.evaluate(() => app.f.walls.length), 14);
    await click('Redo');
    assert.equal(await p.evaluate(() => app.f.walls.length), 15);
    await click('APs');
    await p.locator('.device').filter({ hasText: 'Studio' }).click();
    await tap(0.6, 0.52);
    await p.waitForFunction(() => app.f.aps.length === 3);
    await p.evaluate(() => {
      app.api.writable = false;
      app.render();
    });
    assert.ok(await p.getByRole('button', { name: 'Sync', exact: true }).isDisabled());
    await p.evaluate(() => {
      app.api.writable = true;
      app.render();
    });
    await click('Sync');
    await choose('Sync');
    await p.waitForFunction(() => app.suggestion);
    assert.ok(await p.evaluate(() => last.matrix.length === 2 && !last.geometry && !('image' in last)));
    await click('Map');
    await click('End comparison');
    await click('Save');
    await p.locator('dialog input[type=text]').fill('Test site');
    await choose('Save');
    await p.getByText('Saved locally', { exact: true }).first().waitFor();
    const result = JSON.parse((await download('json')).toString());
    assert.equal(result.name, '');
    assert.equal(result.floors[0].aps[2].identity, null);
    const report = (await download('html')).toString();
    assert.ok(report.includes('data:image/png'));
    assert.ok(!report.includes('Test site') && !report.includes('Studio'));
    const csv = (await download('csv')).toString();
    assert.ok(csv.includes('TL-AP1308GI-PoE') && !csv.includes('Studio'));
    console.log('Rendering, responsive layout, drawing, controller, export and local storage passed');
    await click('New');
    await consent();
    await p
      .locator('dialog input[type=file]')
      .setInputFiles({ name: 'indoor.pdf', mimeType: 'application/pdf', buffer: pdf() });
    await choose('Continue');
    await p.getByText('Import PDF', { exact: true }).waitFor();
    await p.locator('dialog input[type=number]').fill('2');
    await choose('Import');
    await p.waitForFunction(() => app.f.scale === null);
    await shot('pdf');
    await change(0.2, 0.5, 0.65, 0.5);
    await p.locator('dialog input[type=number]').fill('8');
    await choose('Calibrate scale');
    await loaded();
    await selectTool('trace');
    await choose('Trace walls');
    await p.waitForFunction(() => app.f.drafts.length > 2);
    const shape = await p.evaluate(() => ({
      segments: app.f.drafts.length,
      vector: app.img.lines.length,
      walls: app.f.walls.length
    }));
    console.log('PDF page two and line trace', shape);
    assert.ok(shape.vector > 2 && shape.walls === 0);
    await p.locator('button').filter({ hasText: 'Accept visible' }).click();
    assert.ok(await p.evaluate(() => app.f.walls.length > 2));
    await click('Open');
    await p.locator('dialog select').selectOption('library');
    await choose('Open');
    await p.getByText('Local projects', { exact: true }).waitFor();
    await choose('Continue');
    await choose('Continue');
    await p.waitForFunction(() => app.p.name === 'Test site');
    const start = await p.evaluate(async () => {
      const { compute } = await import('./store.js');
      const fixture = structuredClone(app.p);
      return (await compute('matrix', { p: fixture }).promise).length;
    });
    assert.equal(start, 2);
    for (const type of ['png', 'jpeg']) {
      const raster = await p.evaluate((type) => {
        const img = document.createElement('canvas');
        img.width = 680;
        img.height = 440;
        const ctx = img.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 680, 440);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#222';
        ctx.strokeRect(30, 30, 620, 380);
        ctx.beginPath();
        ctx.moveTo(140, 48);
        ctx.lineTo(415, 344);
        ctx.stroke();
        return img.toDataURL('image/' + type).split(',')[1];
      }, type);
      await click('New');
      await consent();
      await p
        .locator('dialog input[type=file]')
        .setInputFiles({ name: 'level.' + type, mimeType: 'image/' + type, buffer: Buffer.from(raster, 'base64') });
      await choose('Continue');
      await p.waitForFunction(() => app.f.scale === null && app.activeImage);
      await change(0.31, 0.5, 0.65, 0.5);
      await p.locator('dialog input[type=number]').fill('8');
      await choose('Calibrate scale');
      await loaded();
      await selectTool('trace');
      await choose('Trace walls');
      await p.waitForFunction(() => app.f.drafts.length > 0);
      const lines = await p.evaluate(() => app.f.drafts);
      assert(lines.some((w) => Math.abs(w.a[0] - w.b[0]) > 1 && Math.abs(w.a[1] - w.b[1]) > 1));
      assert.equal(lines.length, 5);
      assert.equal(await p.evaluate(() => app.f.walls.length), 0);
      await p.locator('button').filter({ hasText: 'Accept visible' }).click();
      assert.equal(await p.evaluate(() => app.f.walls.length), 5);
      await selectTool('ap');
      await tap(0.34, 0.5);
      await loaded();
      const original = await p.evaluate(() => app.f.aps[0].x);
      await change(0.34, 0.5, 0.41, 0.34);
      await loaded();
      assert((await p.evaluate(() => app.f.aps[0].x)) > original);
      await click('Undo');
      assert.equal(await p.evaluate(() => app.f.aps[0].x), original);
      await shot('raster');
    }
    console.log('PNG, JPEG, scale, 5 segments including diagonal, draft isolation, AP drag and undo passed');
    await selectTool('anchor');
    await change(0.3, 0.34, 0.6, 0.34);
    await click('Add floor');
    await choose('Continue');
    await p.waitForFunction(() => app.index === 1 && app.p.floors.length === 2);
    await loaded();
    assert.equal(await p.evaluate(() => app.index), 1);
    await selectTool('anchor');
    await change(0.5, 0.25, 0.5, 0.65);
    assert.equal(await p.evaluate(() => app.f.anchors.length), 2);
    await click('Undo');
    await click('Undo');
    await loaded();
    assert.equal(await p.evaluate(() => app.p.floors.length), 1);
    await import('./runtime.js');
    const fixture = (await import('./benchmark.js')).fixture();
    await p.evaluate((project) => app.start(project), fixture);
    await loaded();
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Performance.enable');
    const heap = [];
    let running = true;
    const monitor = (async () => {
      while (running) {
        const metrics = await cdp.send('Performance.getMetrics');
        const size = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
        if (size) heap.push(size.value);
        await new Promise((r) => setTimeout(r, 25));
      }
    })();
    const timings = await p
      .evaluate(async () => {
        const times = { coarse: [], fine: [] };
        for (const mode of ['coarse', 'fine'])
          for (let i = 0; i < 3; i++) {
            const begin = performance.now();
            await app.refresh(mode === 'coarse');
            if (!app.cells?.now?.area) throw Error('Missing heatmap');
            times[mode].push(Math.round(performance.now() - begin));
          }
        return times;
      })
      .finally(() => {
        running = false;
      });
    await monitor;
    timings.pageHeapHighKiB = Math.round(Math.max(...heap) / 1024);
    await cdp.detach();
    console.log('Chromium', browser.version(), 'worker and canvas (ms)', JSON.stringify(timings));
    await shot('benchmark');
    assert.deepEqual(errors, []);
    console.log('Browser tests passed');
  } catch (e) {
    await shot('failed');
    console.log(
      'UI error',
      await p
        .locator('.toast')
        .textContent()
        .catch(() => ''),
      await p.locator('dialog').allTextContents()
    );
    throw e;
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
  server.close();
});
