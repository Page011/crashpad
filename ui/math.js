/** Plain arithmetic (digits . + - * / % ^ and brackets, optionally after "="): its value, else null.
 *  In the palette a bare number stays text. Recursive descent, never eval. */
export function calculate(q, allowNumber = false) {
  const t = q.trim().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-'), s = t.replace(/^=/, '');
  if (!s || s.length > 512) return null;
  if (/[^\d.eE\s+\-*/%^()]/.test(s) || !(allowNumber || s !== t || /.[-+*/%^]/.test(s.replace(/\s+/g, '')))) return null;
  const tok = s.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g) ?? [];
  let i = 0;
  const finite = n => {
    if (!Number.isFinite(n)) throw 0;
    return n;
  };
  const eat = c => tok[i] === c && ++i;
  const atom = () => {
    if (eat('(')) {
      const v = sum();
      if (!eat(')')) throw 0;
      return v;
    }
    if (!/^[\d.]/.test(tok[i] ?? '')) throw 0;
    return finite(+tok[i++]);
  };
  const pow = () => { const b = atom(); return eat('^') ? finite(b ** unary()) : b; }; // right-assoc, above unary minus
  const unary = () => (eat('-') ? -unary() : eat('+') ? unary() : pow());
  const prod = () => {
    let v = unary();
    for (let op; /^[*/%]$/.test((op = tok[i]));) {
      i++;
      const r = unary();
      v = finite(op === '*' ? v * r : op === '/' ? v / r : v % r);
    }
    return v;
  };
  const sum = () => {
    let v = prod();
    for (let op; (op = tok[i]) === '+' || op === '-';) {
      i++;
      v = finite(op === '+' ? v + prod() : v - prod());
    }
    return v;
  };
  try {
    const v = sum();
    if (i !== tok.length) return null;
    return Number.isInteger(v) ? v : +v.toPrecision(14); // 0.1+0.2 → 0.3
  } catch {
    return null;
  }
}
