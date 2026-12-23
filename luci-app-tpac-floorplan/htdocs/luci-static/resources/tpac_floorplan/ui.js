// Small DOM helpers shared by the planner. Imported text is always a text node.
let translate = (x) => x;
export function locale(fn) {
  translate = fn || translate;
}
export const t = (key) => translate(key);
export const bands = ['2.4 GHz', '5 GHz'];
export const themes = ['#18b9a4', '#528eea', '#ad7ef3', '#ea835f', '#4e9d59', '#ca719e', '#c6a629'];
export const fmt = (n, d = 1) => (Number.isFinite(n) ? Number(n.toFixed(d)).toString() : '—');
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (typeof attrs === 'string') node.className = attrs;
  else
    for (const [key, value] of Object.entries(attrs || {})) {
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'class') node.className = value;
      else if (key in node && !key.startsWith('aria') && !key.startsWith('data-')) node[key] = value;
      else node.setAttribute(key, value);
    }
  for (const child of children.flat(Infinity))
    if (child !== null && child !== false && child !== undefined) node.append(child);
  return node;
}
export const box = (style, ...children) => el('div', style, ...children);
export const label = (text, control) => el('label', 'field', el('span', 'muted', text), control);
export const text = (str, props = {}) => el('input', { type: 'text', value: str, maxLength: 80, ...props });
export const number = (n, min, max, step = 'any') =>
  el('input', { type: 'number', min, max, step, value: n, required: true });
export function select(choices, value, onChange, description) {
  const node = el(
    'select',
    {},
    choices.map(([v, s]) => el('option', { value: v }, s))
  );
  if (value !== undefined) node.value = String(value);
  if (onChange) node.addEventListener('change', () => onChange(node.value));
  if (description) node.setAttribute('aria-label', description);
  return node;
}
export const checkLine = (str, node) => el('label', 'check', node, str);
export const checkbox = (checked = false) => el('input', { type: 'checkbox', checked });
export const badge = (text, mode = '') => el('span', 'badge ' + mode, text);
export const note = (text) => box('note', text);
export const title = (text, ...actions) => box('between', el('strong', '', text), ...actions);
export const button = (caption, handle, style = '', symbol = null) =>
  el('button', { type: 'button', class: style, onclick: handle }, symbol ? icon(symbol) : null, caption);
export const tool = (name, hint, handle, on = false) =>
  el(
    'button',
    {
      type: 'button',
      class: 'tool' + (on ? ' on' : ''),
      title: hint,
      'aria-label': hint,
      'aria-pressed': String(on),
      onclick: handle
    },
    icon(name)
  );
export const section = (name, ...children) => el('section', 'section', name ? title(name) : null, ...children);
export const control = (node, change) => {
  node.addEventListener('change', () => {
    if (node.reportValidity()) change(node.type === 'number' ? node.valueAsNumber : node.value);
  });
  return node;
};
export function tabs(choices, current, change) {
  return box(
    'tabs',
    choices.map(([key, name]) => {
      const b = button(name, () => change(key), key === current ? 'on' : '');
      b.setAttribute('aria-pressed', String(key === current));
      return b;
    })
  );
}
export function saveAs(blob, name) {
  const url = URL.createObjectURL(blob),
    link = el('a', { download: name, href: url });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function fileDialog(accept, fn) {
  const input = el('input', { type: 'file', accept });
  input.onchange = () => {
    if (input.files[0]) fn(input.files[0]);
  };
  input.click();
}
export function ask(root, heading, body, submit = t('Confirm'), validate = null, style = '') {
  return new Promise((resolve) => {
    const form = el(
      'form',
      'dialog-body',
      title(
        heading,
        tool('close', t('Close'), () => dialog.close())
      ),
      ...body,
      box(
        'actions',
        button(t('Cancel'), () => dialog.close()),
        el('button', { type: 'submit', class: 'primary' }, submit)
      )
    );
    const dialog = el('dialog', style, form);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!validate || validate()) dialog.close('ok');
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok');
    };
    root.append(dialog);
    dialog.showModal();
  });
}
const icons = {
  pointer: 'M5 3l14 10-7 1-4 7z',
  pan: 'M6 11V6a2 2 0 014 0v4-6a2 2 0 014 0v6-4a2 2 0 014 0v5-2a2 2 0 014 0v5q-1 7-7 7h-3q-4 0-6-3l-4-6q0-4 4-1l2 2',
  undo: 'M9 5 3 11l6 6M4 11h10q7 0 7 8',
  redo: 'M15 5l6 6-6 6m5-6H10q-7 0-7 8',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  scale: 'M3 16 16 3l5 5L8 21zM7 12l2 2m1-5 3 3m0-6 2 2',
  wall: 'M3 17h5v5H3zM16 2h5v5h-5zM7 17 16 7',
  door: 'M5 21V3h14v18M5 3l9 3v15l-9-1M11 13v1',
  ap: 'M2 8Q12 0 22 8M5 12q7-6 14 0m-11 4q4-4 8 0m-4 4h.1',
  zone: 'M4 8V4h4m3 0h3m3 0h3v4m0 3v3m0 3v3h-4m-3 0h-3m-3 0H4v-4m0-3v-2',
  sample: 'M12 22C10 19 4 14 4 10a8 8 0 1116 0c0 4-6 9-8 12M9 10a3 3 0 106 0 3 3 0 00-6 0',
  candidate: 'M13 2 5 13h6l-1 9 9-13h-7z',
  anchor: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m9-9v10m-5-5h10',
  trace: 'M3 7V3h4m10 0h4v4m0 10v4h-4M7 21H3v-4M2 12h20M6 7h12m-9 10h6',
  split: 'M5 8a3 3 0 100-6 3 3 0 100 6M5 22a3 3 0 100-6 3 3 0 100 6M8 7l13 12M8 17 21 5',
  remove: 'M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  save: 'M4 3h13l4 4v14H4zM8 3v6h8V3M8 21v-8h9v8',
  load: 'M3 19V5h6l3 3h9v3M3 20l3-8h16l-3 8z',
  upload: 'M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5',
  download: 'M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5',
  close: 'M5 5l14 14M5 19 19 5',
  settings: 'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h3m4 0h9M8 4h4v4H8zm6 6h4v4h-4zm-7 6h4v4H7z',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  info: 'M12 11v6m0-10v.2M3 12a9 9 0 1018 0 9 9 0 10-18 0',
  refresh: 'M21 5v6h-6M3 19v-6h6M4 8a9 9 0 0117 3M3 13a9 9 0 0017 3',
  compare: 'M4 5h16v14H4zM12 2v20M7 9h1m8 6h1',
  more: 'M5 12h.1M12 12h.1M19 12h.1'
};
export function icon(key) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg'),
    path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (key === 'more') svg.classList.add('more');
  path.setAttribute('d', icons[key] || icons.info);
  svg.append(path);
  return svg;
}
