// Preview only at display resolution. The asset taints that canvas, so export just the ink
// on a clean canvas and let Rust crop, rotate and composite against the original pixels.
import { $, h, iconBtn, toast, call, emit, state, shell, assetUrl, clamp } from './core.js';

const COLORS = [['#ff3b30', 'Red'], ['#ffd60a', 'Yellow'], ['#30d158', 'Green'], ['#0a84ff', 'Blue'], ['#ffffff', 'White'], ['#000000', 'Black']];
const TOOLS = {
  pen: ['pen', 'Pen (P)', 'p', 'Draw freehand'],
  hl: ['highlighter', 'Highlighter (H)', 'h', 'Drag to highlight'],
  arrow: ['arrow', 'Arrow (A)', 'a', 'Drag towards the arrow tip'],
  rect: ['square', 'Rectangle (R)', 'r', 'Drag to outline a box'],
  block: ['block', 'Solid block (B)', 'b', 'Drag to cover an area'],
  text: ['type', 'Text (T)', 't', 'Click to place text'],
  crop: ['crop', 'Crop (C)', 'c', 'Drag to keep an area · Undo to retry'],
};
const SIZES = ['Small', 'Medium', 'Large'], WIDTH = [3, 5, 9]; // on-screen px; the highlighter is 4× as wide
const MAX = 8192; // longest side of the exported drawing; Rust stretches it back over bigger shots
const pen = { tool: 'pen', color: COLORS[0][0], size: 1 }; // kept between editors
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
let open = null; // the editor on screen

/** Draw stroke s (image px). */
function paint(ctx, s) {
  const p = s.pts, a = p[0], b = p.at(-1);
  ctx.globalAlpha = s.tool === 'hl' ? 0.4 : 1;
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineWidth = s.w;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (s.tool === 'text') {
    ctx.font = '600 ' + s.w * 4 + 'px "Segoe UI", sans-serif';
    ctx.textBaseline = 'top';
    ctx.lineWidth = s.w * .45;
    ctx.strokeStyle = s.color === '#000000' ? '#fff' : '#000';
    ctx.strokeText(s.text, ...a);
    ctx.fillText(s.text, ...a);
  } else if (s.tool === 'block') ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  else if (s.tool === 'rect') ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  else if (s.tool === 'arrow') {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
    const hd = Math.min(s.w * 3.5, d), hw = hd * 0.55; // head length, half width
    if (!d) return;
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0] - ux * hd * 0.7, b[1] - uy * hd * 0.7); // the round cap hides inside the head
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(b[0] - ux * hd - uy * hw, b[1] - uy * hd + ux * hw);
    ctx.lineTo(b[0] - ux * hd + uy * hw, b[1] - uy * hd - ux * hw);
    ctx.fill();
  } else if (p.length === 1) {
    ctx.arc(a[0], a[1], s.w / 2, 0, 7);
    ctx.fill();
  } else {
    // one path through the midpoints: smooth, and a see-through highlighter doesn't darken where it overlaps itself
    ctx.moveTo(a[0], a[1]);
    for (let i = 1; i < p.length - 1; i++) {
      const m = mid(p[i], p[i + 1]);
      ctx.quadraticCurveTo(p[i][0], p[i][1], m[0], m[1]);
    }
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
}

/** shot: { name, path } from list_shots. Opens over the Shots tab. */
export function openMarkup(shot) {
  if (state.tab !== 'shots') shell.showTab('shots');
  if (open) return open.focus(); // one at a time; never drop someone's drawing
  const host = $('section[data-pane="shots"]');
  let nw = 0, nh = 0, live = null, box = null, raf = 0, armed = 0, dirty = false, busy = false;
  const strokes = [], undone = [];
  const shown = () => strokes.slice(strokes.findLastIndex(s => s.tool === 'clear') + 1);

  // Map the original photo into the current view. Each stroke remembers the inverse
  // when drawn, so later crops and rotations also move earlier annotations.
  let view, ink = [], pointer;
  const img = new Image();
  const base = h('canvas');
  const cv = h('canvas'), ctx = cv.getContext('2d');
  const fit = h('div.mk-fit', {}, base, cv);
  const hint = h('span.mk-hint');
  const dimensions = h('span.mk-dim');
  const label = h('input.mk-label', { type: 'text', placeholder: 'Type a label, then click the photo', 'aria-label': 'Text to place', maxLength: 150 });
  const toolBtns = Object.entries(TOOLS).map(([t, [ico, title]]) => iconBtn(ico, title, () => pick({ tool: t })));
  const swatches = COLORS.map(([c, name], i) => h('button.mk-swatch', {
    type: 'button', title: `${name} (${i + 1})`, 'aria-label': name, style: `--c: ${c}`, onclick: () => pick({ color: c }),
  }));
  const sizes = SIZES.map((name, i) => h('button.mk-size', { type: 'button', title: name, 'aria-label': name, onclick: () => pick({ size: i }) },
    h('i', { style: `--s: ${4 + i * 3}px` })));
  const undoB = iconBtn('undo', 'Undo (Ctrl+Z)', () => undo());
  const redoB = iconBtn('redo', 'Redo (Ctrl+Y)', () => redo());
  const clearB = iconBtn('clear', 'Reset all edits (undoable)', () => commit({ tool: 'clear' }));
  const rotateB = iconBtn('rotate', 'Rotate clockwise', () => commit({ tool: 'rotate' }));
  const copyB = iconBtn('copy', 'Copy with markup (Ctrl+C)', () => out('copy'));
  const saveB = h('button.btn', { type: 'button', title: 'Save as a new file (Ctrl+S)', onclick: () => out('save') }, 'Save copy');
  const root = h('div.mk', { tabindex: '-1', role: 'dialog', 'aria-label': `Mark up ${shot.name}`, onkeydown: keys },
    h('div.mk-bar', {},
      h('div.mk-group', {}, ...toolBtns, rotateB),
      h('div.mk-group', {}, undoB, redoB, clearB),
      h('span.mk-spacer'),
      copyB, saveB, iconBtn('x', 'Close (Esc)', () => close())),
    h('div.mk-options', {}, h('div.mk-group', {}, ...swatches), h('div.mk-group', {}, ...sizes), label, hint, dimensions),
    h('div.mk-stage', {}, fit));

  function pick(o) {
    if (busy || live) return;
    Object.assign(pen, o);
    sync();
    if (o.tool === 'text') label.focus();
  }
  function sync() {
    const on = (b, yes) => (b.classList.toggle('on', yes), b.setAttribute('aria-pressed', yes));
    toolBtns.forEach((b, i) => on(b, Object.keys(TOOLS)[i] === pen.tool));
    swatches.forEach((b, i) => on(b, COLORS[i][0] === pen.color));
    sizes.forEach((b, i) => on(b, i === pen.size));
    label.hidden = pen.tool !== 'text';
    hint.hidden = !label.hidden;
    hint.textContent = TOOLS[pen.tool][3];
    swatches[0].parentElement.hidden = pen.tool === 'crop';
    sizes[0].parentElement.hidden = ['crop', 'block'].includes(pen.tool);
    undoB.disabled = !strokes.length || busy;
    redoB.disabled = !undone.length || busy;
    rotateB.disabled = !nw || busy;
    clearB.disabled = copyB.disabled = saveB.disabled = !shown().length || busy;
    if (open && state.isOpen && state.tab === 'shots' && (document.activeElement?.disabled || !root.contains(document.activeElement))) root.focus({ preventScroll: true });
  }
  const frame = () => (raf ||= requestAnimationFrame(render));
  function drawInk(x) {
    x.save();
    const m = view.matrix;
    x.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    for (const s of ink) {
      const p = s.pose;
      x.save();
      x.transform(p.a, p.b, p.c, p.d, p.e, p.f);
      paint(x, s);
      x.restore();
    }
    x.restore();
  }
  function rebuild() {
    if (!nw) return;
    let w = nw, h = nh, matrix = new DOMMatrix(), turns = 0;
    ink = [];
    for (const s of shown()) {
      if (s.tool === 'rotate') {
        matrix = new DOMMatrix([0, 1, -1, 0, h, 0]).multiply(matrix);
        [w, h] = [h, w];
        turns = (turns + 1) % 4;
      } else if (s.tool === 'crop') {
        matrix = new DOMMatrix().translate(-s.x, -s.y).multiply(matrix);
        [w, h] = [s.width, s.height];
      } else ink.push(s);
    }
    view = { w, h, matrix, turns };
    fit.style.setProperty('--ar', w / h);
    dimensions.textContent = w + ' × ' + h;
    background();
    frame();
  }
  function background() {
    if (!view || !base.width || !base.height) return;
    const x = base.getContext('2d'), m = view.matrix;
    x.resetTransform();
    x.clearRect(0, 0, base.width, base.height);
    x.scale(base.width / view.w, base.height / view.h);
    x.save();
    x.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    x.drawImage(img, 0, 0);
    x.restore();
    drawInk(x);
  }
  // Moving the pointer repaints just the current stroke.
  function render() {
    raf = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!view || !live) return;
    ctx.setTransform(cv.width / view.w, 0, 0, cv.height / view.h, 0, 0);
    if (live.tool !== 'crop') return paint(ctx, live);
    const [a, b = a] = live.pts;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#0009';
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.clearRect(...a, b[0] - a[0], b[1] - a[1]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = view.w / box.width;
    ctx.strokeRect(...a, b[0] - a[0], b[1] - a[1]);
  }
  function edited() {
    clearTimeout(armed);
    armed = 0;
    dirty = true;
    rebuild();
    sync();
  }
  const commit = s => !busy && !live && (strokes.push(s), (undone.length = 0), edited());
  const undo = () => !busy && !live && strokes.length && (undone.push(strokes.pop()), edited());
  const redo = () => !busy && !live && undone.length && (strokes.push(undone.pop()), edited());

  // the canvas matches the image's on-screen box at device resolution; strokes stay in image px
  const ro = new ResizeObserver(([e]) => {
    const d = devicePixelRatio || 1;
    base.width = cv.width = Math.round(e.contentRect.width * d);
    base.height = cv.height = Math.round(e.contentRect.height * d);
    background();
    render();
  });
  img.onload = () => {
    [nw, nh] = [img.naturalWidth, img.naturalHeight];
    rebuild();
    sync();
  };
  img.onerror = () => {
    toast("Couldn't open that screenshot", true);
    done();
  };

  const pt = e => [clamp((e.clientX - box.left) / box.width, 0, 1) * view.w, clamp((e.clientY - box.top) / box.height, 0, 1) * view.h];
  fit.addEventListener('pointerdown', e => {
    if (live || busy || !nw || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); // keeps keyboard focus where it was
    box = fit.getBoundingClientRect();
    const w = WIDTH[pen.size] * (pen.tool === 'hl' ? 4 : 1) * view.w / box.width;
    const stroke = { tool: pen.tool, color: pen.color, w, pts: [pt(e)], pose: view.matrix.inverse() };
    if (pen.tool === 'text') {
      if (!label.value.trim()) { label.focus(); return toast('Type a label first'); }
      commit({ ...stroke, text: label.value.trim() });
      root.focus();
      return;
    }
    pointer = e.pointerId;
    try { fit.setPointerCapture(pointer); } catch { return; }
    live = stroke;
    frame();
  });
  fit.addEventListener('pointermove', e => {
    if (!live || e.pointerId !== pointer) return;
    if (live.tool !== 'pen' && live.tool !== 'hl') live.pts[1] = pt(e);
    else {
      const evs = e.getCoalescedEvents?.();
      for (const ev of evs?.length ? evs : [e]) live.pts.push(pt(ev));
    }
    frame();
  });
  fit.addEventListener('pointerup', e => {
    if (!live || e.pointerId !== pointer) return;
    const s = live;
    live = null;
    if (s.tool === 'pen' || s.tool === 'hl') return commit(s);
    const [a, b] = [s.pts[0], pt(e)];
    s.pts[1] = b;
    frame();
    if (s.tool === 'crop') {
      const x = Math.round(Math.min(a[0], b[0])), y = Math.round(Math.min(a[1], b[1]));
      const width = Math.round(Math.max(a[0], b[0])) - x, height = Math.round(Math.max(a[1], b[1])) - y;
      if (width < 1 || height < 1) return;
      commit({ tool: 'crop', x, y, width, height });
    } else if (a[0] !== b[0] || a[1] !== b[1]) commit(s);
  });
  fit.addEventListener('lostpointercapture', e => {
    if (e.pointerId === pointer) { live = null; frame(); }
  });

  function keys(e) {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, t = Object.keys(TOOLS).find(t => TOOLS[t][2] === k);
    if (e.target === label && k !== 'escape' && !(mod && k === 's')) return;
    if (k === 'escape') close();
    else if (mod && k === 'z') (e.shiftKey ? redo : undo)();
    else if (mod && k === 'y') redo();
    else if (mod && k === 's') out('save');
    else if (mod && k === 'c') out('copy');
    else if (mod || e.altKey) return;
    else if (t) pick({ tool: t });
    else if (/^[1-6]$/.test(k)) pick({ color: COLORS[k - 1][0] });
    else return;
    e.preventDefault();
    e.stopPropagation(); // Esc closes the editor, not the panel; R draws boxes, not reveals
  }

  /** The strokes alone as a transparent PNG at the image's natural size (capped), sent to Rust. */
  async function out(kind) {
    if (busy || live || !shown().length) return;
    busy = true;
    sync();
    try {
      const { w, h, turns, matrix } = view, inverse = matrix.inverse();
      const a = inverse.transformPoint({ x: 0, y: 0 }), b = inverse.transformPoint({ x: w, y: h });
      const crop = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)].map(Math.round);
      const edit = JSON.stringify({ source: [nw, nh], turns, crop });
      const opts = { headers: { name: encodeURIComponent(shot.name), edit } };
      let bytes = new Uint8Array();
      if (ink.length) {
        const k = Math.min(1, MAX / Math.max(w, h));
        const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
        const x = c.getContext('2d');
        x.scale(c.width / w, c.height / h);
        drawInk(x);
        const blob = await c.convertToBlob();
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
      if (kind === 'copy') {
        if ((await call('copy_markup', bytes, opts)) !== undefined) {
          dirty = false; // it's on the clipboard now: closing needn't ask
          toast('Copied with markup');
        }
      } else {
        const name = await call('save_markup', bytes, opts);
        if (name !== undefined) {
          toast(`Saved as ${name}`);
          return done(name);
        }
      }
    } catch (e) {
      toast(`Couldn't export the markup: ${e.message ?? e}`, true);
    } finally {
      busy = false;
      sync();
    }
  }

  /** Esc / ×: unsaved ink asks first (a second press within 4 s discards). */
  function close() {
    if (busy) return;
    if (dirty && shown().length && !armed) {
      armed = setTimeout(() => (armed = 0), 4000);
      return toast('Press Esc or close again to discard edits');
    }
    done();
  }
  function done(saved = null) {
    if (open === root) {
      open = null;
      clearTimeout(armed);
      cancelAnimationFrame(raf);
      ro.disconnect();
      root.classList.add('mk-out');
      setTimeout(() => root.remove(), 180);
    }
    emit('markup-done', saved); // shots.js: refresh + select the new file, take the keyboard back
  }

  host.append(root);
  open = root;
  img.src = assetUrl(shot.path);
  ro.observe(fit);
  sync();
  root.focus({ preventScroll: true });
}
