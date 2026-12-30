import { h, iconBtn, call, toast } from './core.js';
import { calculate } from './math.js';

let input, result, copy, history, clearHistory;
let answer = null, solved = false;
const recent = []; // session only

function preview() {
  const value = calculate(input.value, true);
  result.textContent = value == null ? (input.value ? '…' : '0') : String(value);
  copy.disabled = value == null;
  return value;
}

function replace(text, select = false) {
  input.value = text;
  solved = select;
  input.focus();
  if (select) input.select();
  else input.setSelectionRange(text.length, text.length);
  preview();
}

function solve() {
  const value = preview();
  if (value == null) {
    result.textContent = 'Check expression';
    input.focus();
    return;
  }
  const expression = input.value.trim();
  if (!solved && expression !== String(value)) {
    recent.unshift({ expression, value });
    recent.length = Math.min(12, recent.length);
    renderHistory();
  }
  answer = value;
  replace(String(value), true);
}

function renderHistory() {
  clearHistory.disabled = !recent.length;
  history.replaceChildren(...recent.map(({ expression, value }) =>
    h('button.calc-entry', { title: 'Edit ' + expression, onclick: () => replace(expression) },
      h('span', {}, expression), h('strong', {}, '= ' + value))));
  if (!recent.length) history.append(h('p.muted', {}, 'Press = or Enter to keep a calculation here. Select it to edit again.'));
}

function press(key) {
  if (key === '=') return solve();
  if (key === 'AC') return replace('');
  if (key === 'Ans' && answer == null) return toast('Finish a calculation first');
  const operator = ['+', '−', '×', '÷', '^', 'mod'].includes(key);
  let start = input.selectionStart, end = input.selectionEnd;
  if (solved && operator) start = end = input.value.length;
  if (key === '⌫' && start === end) start = Math.max(start - 1, 0);
  const insert = key === '⌫' ? '' : key === 'mod' ? '%' : key === 'Ans' ? '(' + answer + ')' : key;
  if (input.value.length - (end - start) + insert.length > input.maxLength) return;
  input.setRangeText(insert, start, end, 'end');
  solved = false;
  input.focus();
  preview();
}

export default {
  id: 'calculator', label: 'Calculator', icon: 'calculator',
  mount(pane) {
    input = h('input', { type: 'text', maxLength: 512, placeholder: 'Try (48 + 12) × 3', autocomplete: 'off',
      spellcheck: 'false', 'aria-label': 'Expression', oninput: () => { solved = false; preview(); },
      onpointerdown: () => { solved = false; },
      onkeydown: e => {
        if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); solve(); }
        else if (solved && /^[+\-*/%^]$/.test(e.key)) input.setSelectionRange(input.value.length, input.value.length);
        else if (e.key.startsWith('Arrow')) solved = false;
      } });
    result = h('output', { 'aria-label': 'Result', 'aria-live': 'polite' });
    copy = iconBtn('copy', 'Copy result', async () => {
      const n = preview();
    if (n != null && (await call('copy_text', { text: String(n) })) !== undefined) toast('Result copied');
    });
    history = h('div.calc-history.scroll');
    clearHistory = iconBtn('trash', 'Clear calculations', () => { recent.length = 0; answer = null; renderHistory(); });
    const keys = ['AC', '(', ')', '⌫', '^', 'mod', '÷', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0', '.', 'Ans'];
    const tips = { '⌫': 'Backspace', AC: 'Clear expression', '^': 'Power', mod: 'Remainder (%)', Ans: 'Last answer', '=': 'Calculate (Enter)' };
    const keypad = h('div.calc-pad', {}, keys.map(k => h('button', {
      title: tips[k], dataset: { key: k, kind: /^[0-9.]$/.test(k) ? 'digit' : 'op' },
      onmousedown: e => e.preventDefault(), onclick: () => press(k),
    }, k)));
    pane.append(h('div.calc-layout.scroll', {},
      h('div.calc-main', {}, input, h('div.calc-result', {}, result, copy), keypad),
      h('div.calc-recent', {}, h('div.calc-head', {}, 'History', clearHistory), history)));
    renderHistory();
    preview();
  },
  show() { input.focus({ preventScroll: true }); },
};
