import { h, icon, iconBtn, ago, call, toast, state } from './core.js';

let query, list, status, reload, generation = 0;
let files = [];

function size(bytes) {
  const n = Math.min(4, Math.floor(Math.log2(Math.max(1, bytes)) / 10));
  return (bytes / 1024 ** n).toFixed(n && bytes < 10 * 1024 ** n ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][n];
}

async function action(action, name) {
  const result = await call('download_action', { action, name });
  if (result === undefined) return;
  if (action === 'copy') toast('File copied');
  if (action === 'shelf') toast('On the Shelf');
}

function row(file) {
  const { name, created } = file;
  const reveal = h('button.dl-file', {
    title: 'Show in Explorer · ' + name, onclick: () => action('reveal', name),
    draggable: true, ondragstart: e => { e.preventDefault(); action('drag', name); },
  }, h('span.dl-icon', { html: icon(/\.(jpg|jpeg|webp|gif|png|bmp)$/i.test(name) ? 'image' : 'file') }),
  h('span.dl-description', {}, h('span.dl-name', {}, name),
    h('span.muted', { title: new Date(created).toLocaleString() }, size(file.size) + ' · ' + ago(created))));
  return h('div.dl-row', {}, reveal,
    iconBtn('copy', 'Copy file', () => action('copy', name)),
    iconBtn('plus', 'Add to Shelf', () => action('shelf', name)),
    iconBtn('folder', 'Show in Explorer', () => action('reveal', name)));
}

function render() {
  const q = query.value.trim().toLowerCase();
  const shown = q ? files.filter(f => f.name.toLowerCase().includes(q)) : files;
  status.textContent = q ? shown.length + ' of ' + files.length : 'Recent downloads · ' + files.length;
  list.replaceChildren(...shown.map(row));
  if (!shown.length) list.append(h('div.empty', {}, files.length ? 'No matching downloads' : 'No finished files in Downloads'));
}

async function load() {
  const gen = ++generation;
  reload.disabled = true;
  status.textContent = 'Checking Downloads…';
  const next = await call('list_downloads');
  if (gen !== generation) return;
  reload.disabled = false;
  files = next ?? [];
  render();
  if (!next) status.textContent = 'Couldn’t read Downloads';
}

export default {
  id: 'downloads', label: 'Downloads', icon: 'download',
  mount(pane) {
    query = h('input', { type: 'search', 'aria-label': 'Search recent downloads', placeholder: 'Search downloads', oninput: render });
    list = h('div.dl-list.scroll');
    status = h('span', { role: 'status' });
    reload = iconBtn('refresh', 'Refresh downloads', load);
    pane.append(h('div.toolbar.dl-toolbar', {}, query, reload, iconBtn('folder', 'Open Downloads folder', () => action('folder'))),
      h('div.dl-meta.muted', {}, status, h('span', {}, 'Click to reveal · Drag to share')), list);
    addEventListener('focus', () => {
      if (state.detached && state.tab === 'downloads') load();
    });
  },
  show() {
    query.value = '';
    query.focus({ preventScroll: true });
    load();
  },
  keydown(e) {
    if (e.key === 'Enter' && e.target === query) {
      e.preventDefault();
      list.querySelector('.dl-file')?.click();
      return true;
    }
    if (e.key === 'Escape' && query.value) {
      e.preventDefault();
      query.value = '';
      render();
      return true;
    }
  },
};
