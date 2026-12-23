import {
  el,
  box,
  button,
  tool,
  t,
  locale,
  select,
  fmt,
  bands,
  tabs,
  badge,
  note,
  ask,
  number,
  label,
  checkLine,
  checkbox
} from './ui.js';
import { example, validate, fitted, allAPs, clamp } from './project.js';
import { Journal, snapshot, compute } from './store.js';
import { prepare, inspect } from './model.js';
import { bitmap, draw, legend, layers } from './paint.js';
import { edit, interaction, tools, keyHandler } from './editing.js';
import { panel } from './panel.js';
import { projectMenu, changeImage, exportMenu, save, open, scaleFloor } from './projects.js';
import { sync, compare, changeLog } from './integration.js';

export function mount(host, api) {
  locale(api.translate);
  const root = host.attachShadow({ mode: 'open' });
  root.append(el('link', { rel: 'stylesheet', href: new URL('./style.css', import.meta.url).href }));
  const app = new Planner(root, api);
  app.start(example(t), new Map(), true);
  const observer = new MutationObserver(() => {
    if (host.isConnected) app.paint();
    else if (app.wasMounted) {
      app.close();
      observer.disconnect();
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-darkmode', 'class', 'data-theme']
  });
  const cleanup = new MutationObserver(() => {
    if (host.isConnected) app.wasMounted = true;
    else if (app.wasMounted) {
      app.close();
      observer.disconnect();
      cleanup.disconnect();
    }
  });
  cleanup.observe(document.body, { subtree: true, childList: true });
  return app;
}

class Planner {
  constructor(root, api) {
    this.root = root;
    this.api = api;
    this.stock = api.initial || {};
    this.main = box('planner');
    this.alert = el('div', { class: 'toast', role: 'status', hidden: true });
    this.root.append(this.main, this.alert);
    this.resize = new ResizeObserver(() => this.paint());
    this.root.addEventListener('keydown', (e) => keyHandler(this, e));
    this.unload = (e) => {
      if (this.unsaved) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', this.unload);
    this.dpr = 1;
    this.job = 0;
    this.viewSeq = 0;
  }
  get p() {
    return this.journal.p;
  }
  get images() {
    return this.journal.images;
  }
  get f() {
    return this.p.floors[this.index];
  }
  get ap() {
    return this.f.aps.find((a) => this.selected.includes(a.id));
  }
  get devices() {
    return this.stock.devices || [];
  }
  get linked() {
    return this.stock.schema === 1 && this.stock.active;
  }
  get refs() {
    return this.stock.projects || [];
  }
  get reference() {
    return this.refs.find((x) => x.id === this.p.id);
  }
  get selectedWall() {
    return [...this.f.walls, ...this.f.drafts].find((w) => this.selected.includes(w.id));
  }
  get entry() {
    return this.f.zones.concat(this.f.candidates, this.f.samples).find((x) => this.selected.includes(x.id));
  }
  get img() {
    return this.images.get(this.f.image);
  }
  get bandLabel() {
    return bands[this.band];
  }
  start(p, images = new Map(), sample = false, saved = false) {
    validate(p);
    this.journal = new Journal(p, images);
    this.demo = sample;
    this.unsaved = !sample && !saved;
    this.dirty = !!p.revision && p.origin !== 'confirmed';
    this.index = 0;
    this.band = 1;
    this.layer = 'coverage';
    this.side = 'devices';
    this.tab = 'map';
    this.material = 1;
    this.minConfidence = 0;
    this.zone = 'target';
    this.ortho = true;
    this.snap = true;
    this.floating = false;
    this.tool = 'pointer';
    this.nextAP = null;
    this.suggestion = null;
    this.notice = null;
    this.advice = null;
    this.results = null;
    this.resetFloor();
  }
  resetFloor() {
    this.index = Math.min(this.index, this.p.floors.length - 1);
    this.zoom = { x: 0, y: 0, k: 1 };
    this.detail = null;
    this.anchor = this.hover = null;
    this.selected = [];
    this.previewImage = null;
    this.activeImage?.close();
    this.activeImage = null;
    this.imageKey = null;
    this.loadImage();
    this.rebuild();
  }
  async loadImage() {
    if (!this.img) {
      this.activeImage?.close();
      this.activeImage = null;
      this.imageKey = null;
      return;
    }
    if (this.imageKey === this.f.image) return;
    const key = (this.imageKey = this.f.image);
    try {
      const img = await createImageBitmap(this.img.blob);
      if (this.imageKey !== key) {
        img.close();
        return;
      }
      this.activeImage?.close();
      this.activeImage = img;
      this.paint();
    } catch (e) {
      this.failure(e);
    }
  }
  close() {
    this.cancelGrid();
    this.busyJob?.stop();
    this.resize.disconnect();
    this.activeImage?.close();
    this.imageKey = null;
    window.removeEventListener('beforeunload', this.unload);
    clearTimeout(this.messageTimer);
  }
  message(content, bad = false) {
    clearTimeout(this.messageTimer);
    this.alert.hidden = false;
    this.alert.className = 'toast' + (bad ? ' bad' : '');
    this.alert.textContent = content;
    this.messageTimer = setTimeout(
      () => {
        this.alert.hidden = true;
      },
      bad ? 8500 : 3500
    );
  }
  failure(error) {
    const reason = String(error?.message || '');
    this.message(
      error instanceof SyntaxError || error instanceof TypeError || error instanceof RangeError
        ? t('Invalid file or unsupported format')
        : error?.name === 'QuotaExceededError'
          ? t('Browser storage is full')
          : t(reason) || t('Request failed'),
      true
    );
  }
  run(fn) {
    try {
      return Promise.resolve(fn()).catch((error) => this.failure(error));
    } catch (e) {
      this.failure(e);
    }
  }
  async compute(op, extra = {}) {
    if (this.busyJob) throw Error('Finish the current calculation first');
    const id = this.viewSeq;
    const task = (this.busyJob = compute(op, { p: this.p, floor: this.f.id, band: this.band, ...extra }));
    const body = box(
      'blocking',
      el('span', 'spinner'),
      t('Processing locally'),
      button(t('Cancel'), () => task.stop())
    );
    const mask = el('dialog', '', body);
    this.root.append(mask);
    mask.oncancel = () => task.stop();
    mask.showModal();
    try {
      const res = await task.promise;
      if (id !== this.viewSeq) throw Error('The project has changed. Try again');
      return res;
    } finally {
      mask.close();
      mask.remove();
      this.busyJob = null;
    }
  }
  async discard() {
    return (
      !this.unsaved ||
      (await ask(
        this.root,
        t('Discard unsaved changes?'),
        [note(t('Saved projects on this device will be kept.'))],
        t('Continue')
      ))
    );
  }
  update(fn, options = {}) {
    const before = snapshot(this.p);
    try {
      fn(this.p, this.f);
      this.journal.commit(before);
    } catch (e) {
      this.journal.p = before;
      this.failure(e);
      this.rebuild();
      return false;
    }
    this.edited(options);
    return true;
  }
  edited({ reset = false, keepSelection = false } = {}) {
    this.unsaved = true;
    this.dirty = true;
    this.p.origin = null;
    this.demo = false;
    this.suggestion = null;
    this.advice = null;
    this.results = null;
    this.anchor = null;
    this.detail = null;
    this.hover = null;
    if (!keepSelection) this.selected = [];
    if (reset) this.resetFloor();
    else {
      this.loadImage();
      this.rebuild();
    }
  }
  undo(direction) {
    if (!this.journal.step(direction)) return;
    this.edited({ reset: true });
  }
  chooseTool(name) {
    this.tool = name;
    this.anchor = null;
    this.hover = null;
    this.detail = null;
    this.selected = [];
    if (name !== 'ap') this.nextAP = null;
    if (['scale', 'anchor', 'wall', 'door', 'split', 'zone', 'box', 'trace'].includes(name)) this.side = 'drawing';
    if (['ap', 'candidate'].includes(name)) this.side = 'devices';
    if (name === 'sample') this.side = 'analysis';
    this.render();
    this.maps[0]?.surface.focus({ preventScroll: true });
  }
  changeBand(b) {
    this.band = b;
    this.detail = null;
    this.anchor = null;
    this.hover = null;
    this.results = null;
    if (this.suggestion?.local) this.suggestion = null;
    this.rebuild();
  }
  switchTab(tab) {
    this.tab = tab;
    this.selected = [];
    this.anchor = null;
    this.hover = null;
    this.detail = null;
    this.tool = 'pointer';
    this.floating = false;
    this.render();
  }
  zoomBy(mult, px = 0.5, py = 0.5) {
    const z = this.zoom,
      target = clamp(z.k * mult, 0.6, 10),
      rate = target / z.k;
    z.x = clamp((z.x + 0.5 - px) * rate + px - 0.5, -target, target);
    z.y = clamp((z.y + 0.5 - py) * rate + py - 0.5, -target, target);
    z.k = target;
    this.paint();
  }
  canUndo(undo) {
    return !!(undo ? this.journal.back : this.journal.forward).length;
  }
  cancelGrid() {
    this.job++;
    this.gridJob?.stop();
    this.gridJob = null;
    clearTimeout(this.nextGrid);
    this.nextGrid = null;
  }
  rebuild() {
    this.viewSeq++;
    this.cancelGrid();
    this.cells = null;
    this.ctx = null;
    this.render();
    this.refresh();
  }
  async refresh(coarse = false) {
    this.cancelGrid();
    if (!fitted(this.f)) {
      this.paint();
      return;
    }
    const id = this.job;
    try {
      const complex = this.p.floors.reduce((n, f) => n + f.walls.length + f.aps.length * 10, 0);
      const lowMemory = navigator.deviceMemory && navigator.deviceMemory <= 2;
      const fine =
        complex > 2400 ? 2000 : complex > 900 ? 6000 : complex > 200 ? 14000 : complex > 90 ? 26000 : 64000;
      const size = coarse ? 500 : lowMemory ? Math.min(fine, 12000) : fine;
      const task = (this.gridJob = compute('grid', {
        p: this.p,
        band: this.band,
        floor: this.f.id,
        size,
        proposal: coarse ? null : this.suggestion?.p
      }));
      const cells = await task.promise;
      if (!cells || id !== this.job) return;
      this.cells = cells;
      this.ctx = null;
      this.colorize();
      this.stats();
      this.paint();
      if (!coarse && this.side === 'analysis') this.panel();
    } catch (e) {
      if (id === this.job) this.failure(e);
    } finally {
      if (id === this.job) this.gridJob = null;
    }
  }
  coarse() {
    this.ctx = null;
    this.paint();
    if (this.nextGrid) return;
    this.nextGrid = setTimeout(() => {
      this.nextGrid = null;
      this.refresh(true);
    }, 48);
  }
  colorize() {
    for (const g of [this.cells?.now, this.cells?.next])
      if (g)
        g.map = ['deviation', 'lines'].includes(this.layer) ? null : bitmap(g, this.layer, this.p.cut[this.band]);
  }
  stats() {
    if (!this.facts) return;
    const grid = this.cells?.now,
      next = this.cells?.next;
    const unit = (v, s) => (v == null ? '—' : fmt(v) + s);
    const stat = (name, key, suffix, lower = false) => {
      const diff = next && grid && next[key] != null && grid[key] != null ? roundDiff(next[key] - grid[key]) : 0;
      return box(
        'stat',
        el('span', 'muted', name),
        box(
          'hrow',
          el('b', '', unit(grid?.[key], suffix)),
          diff ? badge((diff > 0 ? '+' : '') + fmt(diff) + suffix, diff > 0 !== lower ? 'ok' : 'warn') : null
        )
      );
    };
    this.facts.replaceChildren(
      stat(t('Meets target'), 'good', '%'),
      stat(t('Blind spots'), 'blind', ' m²', true),
      stat(t('Overlap'), 'overlap', '%'),
      stat(t('Channel conflict'), 'conflictRate', '%', true)
    );
    for (const { caption, proposal } of this.maps || []) {
      const g = proposal ? next : grid;
      caption.textContent = (proposal ? this.suggestion?.name : t('Current plan')) + ' · ' + unit(g?.good, '%');
    }
    if (this.crossNote) this.crossNote.hidden = !grid?.skipped;
    if (this.layer === 'owner' && grid && this.legendBox) {
      const devices = new Map(allAPs(this.p).map((a) => [a.id, a]));
      this.legendBox.replaceChildren(
        legend(
          this.layer,
          this.p,
          this.band,
          grid.ids.map((id) => devices.get(id))
        )
      );
    }
  }
  inspect(point, which = 0) {
    this.hover = point;
    const p = which ? this.suggestion?.p : this.p;
    if (!fitted(this.f) || !p || this.tool !== 'pointer') {
      this.paint();
      return;
    }
    if (!this.ctx || this.ctx.p !== p) this.ctx = prepare(p, p.floors[this.index], this.band);
    this.detail = inspect(this.ctx, ...point);
    this.probed = which;
    const best = this.detail.best;
    if (best) {
      const ap = this.ctx.txs[best.i];
      this.probe.replaceChildren(
        el('b', '', fmt(best.value) + ' dBm'),
        ap.name || ap.model,
        fmt(best.d) + ' m',
        t('Walls') + ' ' + best.count + ' · ' + fmt(best.loss) + ' dB',
        best.slabs ? t('Slab loss') + ' ' + fmt(best.slabs) + ' dB' : '',
        best.edge ? t('Diffraction') + ' +' + fmt(best.value - best.straight) + ' dB' : '',
        best.low !== best.high ? fmt(best.low) + ' … ' + fmt(best.high) + ' dBm' : ''
      );
    } else this.probe.textContent = t('No active transmitter on this band');
    this.paint();
  }

  canvas(proposal) {
    const pane = box('sheet'),
      surface = el('canvas', {
        tabIndex: 0,
        'aria-label': proposal ? t('Proposed coverage') : t('Current coverage')
      });
    const caption = el('span', 'caption');
    caption.hidden = !this.suggestion;
    pane.append(surface, caption);
    const pins = new Map();
    const f = proposal ? this.suggestion.p.floors[this.index] : this.f;
    for (const a of f.aps)
      if (a.identity && this.api.image) {
        const pin = box('pin', this.api.image(a));
        pins.set(a.id, pin);
        pane.append(pin);
      }
    const entry = { proposal, pane, surface, pins, caption };
    this.maps.push(entry);
    interaction(this, entry);
    this.resize.observe(pane);
    return pane;
  }
  paint() {
    if (!this.maps?.length) return;
    const dark =
      document.documentElement.dataset.darkmode === 'true' ||
      getComputedStyle(this.main).getPropertyValue('--text').trim() === '#e6e8eb' ||
      getComputedStyle(this.main).color.match(/\d+/)?.[0] > 150;
    for (const map of this.maps) {
      const { pane, surface, proposal, pins } = map;
      if (pane.clientWidth < 30 || pane.clientHeight < 30) continue;
      const p = proposal ? this.suggestion?.p : this.p;
      if (!p) continue;
      const f = p.floors[this.index],
        grid = proposal ? this.cells?.next : this.cells?.now;
      const view = (map.view = draw(surface, pane.clientWidth, pane.clientHeight, {
        p,
        f,
        band: this.band,
        zoom: this.zoom,
        selected: this.selected,
        tool: this.tool,
        anchor: this.anchor,
        hover: this.hover,
        detail: !!this.probed === proposal ? this.detail : null,
        layer: this.layer,
        grid,
        map: grid?.map,
        image: this.activeImage,
        minConfidence: this.minConfidence,
        dark,
        samples: this.cells?.samples,
        productPins: !!pins.size
      }));
      for (const a of f.aps)
        if (pins.has(a.id)) {
          const pin = pins.get(a.id);
          pin.style.transform = 'translate(' + (view.X(a.x) - 11) + 'px,' + (view.Y(a.y) - 11) + 'px)';
        }
    }
  }
  panel() {
    if (!this.inspector) return;
    const top = this.inspector.scrollTop;
    this.inspector.replaceChildren(panel(this));
    this.inspector.scrollTop = top;
  }
  render() {
    const focus = this.root.activeElement?.tagName === 'CANVAS';
    this.resize.disconnect();
    this.maps = [];
    this.inspector = null;
    this.facts = null;
    const p = this.p,
      f = this.f;
    const act = (fn) => () => this.run(() => fn(this));
    const left = box(
      'hrow',
      button(p.name || t('Untitled project'), act(projectMenu), 'project', 'layers'),
      this.demo
        ? badge(t('Example'), 'blue')
        : this.unsaved
          ? badge(t('Draft'), 'warn')
          : badge(t('Saved locally'), 'ok')
    );
    const upload = button(t('Sync'), act(sync), 'primary', 'upload');
    upload.disabled = !this.linked || !this.api.writable || this.demo || !allAPs(p).some((a) => a.identity);
    const right = box(
      'hrow',
      button(
        t('New'),
        act((x) => changeImage(x, 'new')),
        '',
        'plus'
      ),
      button(t('Open'), act(open), '', 'load'),
      button(t('Save'), act(save), '', 'save'),
      button(t('Export'), act(exportMenu), '', 'download'),
      upload
    );
    const head = box('between project-head', left, right);
    const nav = tabs(
      [
        ['map', t('Map')],
        ['proposal', t('Recommendations')],
        ['history', t('History')]
      ],
      this.tab,
      (k) => this.switchTab(k)
    );
    const floors = select(
      p.floors.map((x, i) => [i, x.name]),
      this.index,
      (v) => {
        this.index = +v;
        this.resetFloor();
      },
      t('Floor')
    );
    const top = box(
      'between subhead',
      nav,
      box(
        'hrow',
        box(
          'hrow',
          floors,
          tool('settings', t('Floor settings'), act(scaleFloor)),
          tool(
            'plus',
            t('Add floor'),
            act((x) => changeImage(x, 'add'))
          )
        ),
        tabs(
          bands.map((name, i) => [i, name]),
          this.band,
          (i) => this.changeBand(i)
        )
      )
    );
    if (this.tab === 'history') {
      this.main.replaceChildren(head, top, changeLog(this));
      return;
    }
    const list = tools(this);
    const undo = tool('undo', t('Undo'), () => this.undo(true)),
      redo = tool('redo', t('Redo'), () => this.undo(false));
    undo.disabled = !this.canUndo(true);
    redo.disabled = !this.canUndo(false);
    const picker = select(
      layers(),
      this.layer,
      (v) => {
        this.layer = v;
        this.colorize();
        this.render();
      },
      t('Map layer')
    );
    const toolbar = box(
      'between actionsbar',
      box(
        'hrow',
        picker,
        tool('minus', t('Zoom out'), () => this.zoomBy(0.8)),
        tool('fit', t('Fit drawing'), () => {
          this.zoom = { x: 0, y: 0, k: 1 };
          this.paint();
        }),
        tool('plus', t('Zoom in'), () => this.zoomBy(1.25)),
        undo,
        redo
      ),
      box(
        'hrow',
        this.suggestion
          ? button(
              t('End comparison'),
              () => {
                this.suggestion = null;
                this.rebuild();
              },
              'link',
              'close'
            )
          : button(t('Compare'), act(compare), 'link', 'compare'),
        tool('settings', t('Display settings'), () => this.run(() => this.display()))
      )
    );
    const canvasRow = box(
      'sheets' + (this.suggestion ? ' split' : ''),
      this.canvas(false),
      this.suggestion ? this.canvas(true) : null
    );
    const aps = p.floors.flatMap((x) => x.aps).filter((a) => a.radios[this.band].enabled);
    const buttons = box('drawing-tools', list);
    this.probe = box('probe', el('span', 'muted', edit(this)));
    this.crossNote = badge(t('Unaligned floors excluded'), 'warn');
    this.legendBox = box('legend-container', legend(this.layer, p, this.band, aps));
    const bottom = box(
      'map-foot',
      box(
        'between',
        this.legendBox,
        box('hrow', this.crossNote, el('span', 'muted', t('Target') + ' ' + p.goal[this.band] + ' dBm'))
      ),
      this.probe
    );
    const main = box('card surface', toolbar, box('canvas-row', buttons, canvasRow), bottom);
    this.inspector = box('card inspector' + (this.floating ? ' raised' : ''));
    this.panel();
    this.facts = box('facts');
    this.stats();
    const off = !fitted(f)
      ? box(
          'warn-bar',
          t('Set a known distance before predicting coverage'),
          button(t('Calibrate scale'), () => this.chooseTool('scale'), 'link')
        )
      : null;
    const outline = box('layout', main, this.inspector);
    const banner = this.linked
      ? null
      : box(
          'warn-bar',
          note(
            this.stock.storage_error
              ? t('Wireless plan storage needs repair')
              : t('Local planning only. Controller integration needs TPAC 0.4.')
          )
        );
    this.main.replaceChildren(...[head, top, banner, off, this.facts, outline].filter(Boolean));
    this.paint();
    if (focus) this.maps[0]?.surface.focus({ preventScroll: true });
  }
  async display() {
    const b = this.band,
      cut = number(this.p.cut[b], -120, -36, 1),
      goal = number(this.p.goal[b], -120, -10, 1),
      rx = number(this.p.rx, 0, 5),
      diff = checkbox(this.p.diffract);
    if (
      await ask(this.root, t('Display settings'), [
        box('pair', label(t('Display floor (dBm)'), cut), label(t('Target (dBm)'), goal)),
        label(t('Receiver height (m)'), rx),
        checkLine(t('Wall-edge diffraction'), diff)
      ])
    ) {
      this.update((p) => {
        p.cut[b] = +cut.value;
        p.goal[b] = +goal.value;
        p.rx = +rx.value;
        p.diffract = diff.checked;
      });
    }
  }
}
const roundDiff = (x) => Math.round(x * 10) / 10;
