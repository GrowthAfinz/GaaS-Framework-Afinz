// Proof that a held row is the origin row: rebuilds the exact text Postgres hashed in the origin.
//
// The executor cache went through JavaScript numbers, so numeric text lost its scale
// ("1.9060" became 1.906, "12.5000000000000000" became 12.5). Values are the same; the text is
// not, so md5(to_jsonb(row)::text) differs. Here we search only scale and float-text variants of
// the numeric fields; a variant is accepted only when its md5 equals the fingerprint the origin
// database computed. The database checks the same md5 again when the row is released.
import { createHash } from 'node:crypto';

const ESC = { '"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const esc = s => '"' + s.replace(/[\u0000-\u001f"\\]/g, c => ESC[c] ?? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '"';
// jsonb orders object keys by byte length, then by bytes.
const keyOrder = (a, b) => { const A = Buffer.from(a), B = Buffer.from(b); return A.length - B.length || Buffer.compare(A, B); };
const numberText = v => (JSON.isRawJSON(v) ? JSON.stringify(v) : typeof v === 'number' ? String(v) : null);

/** Postgres jsonb text output. Numbers parsed with JSON.rawJSON keep their exact text. */
export function pgJsonText(value, override = () => undefined) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return esc(value);
  const n = numberText(value);
  if (n !== null) return n;
  if (Array.isArray(value)) return '[' + value.map(v => pgJsonText(v)).join(', ') + ']';
  return '{' + Object.keys(value).sort(keyOrder).map(k => {
    const own = numberText(value[k]) !== null ? override(k) : undefined;
    return esc(k) + ': ' + (own ?? pgJsonText(value[k]));
  }).join(', ') + '}';
}
export const md5Text = text => createHash('md5').update(text).digest('hex');

const RATES = ['Taxa de Entrega', 'Taxa de Abertura', 'Taxa de Clique', 'Taxa de Proposta', 'Taxa de Aprovação', 'Taxa de Finalização', 'Taxa de Conversão', '% Otimização de base'];
const COSTS = ['Custo unitário do canal', 'Custo total canal', 'Custo Total Campanha', 'Custo Unitário Oferta', 'Custo Total da Oferta'];
const scaleOf = t => (t.split('.')[1] ?? '').length;
const pad = (t, s) => { if (/e/i.test(t) || scaleOf(t) > s) return t; const [i, f = ''] = t.split('.'); return s === 0 ? i : i + '.' + f.padEnd(s, '0'); };
const unfloat = t => { const n = Number(t); for (let p = 1; p <= 15; p++) { const x = String(Number(n.toPrecision(p))); if (Number(x) === n) return x; } return t; };
const pads = (t, max) => { const out = new Set([t]); for (let s = scaleOf(t); s <= max; s++) out.add(pad(t, s)); return [...out]; };

/**
 * Returns the numeric-text patch that reproduces the origin fingerprint, or null.
 * cac: the CAC text Postgres computes as "Custo Total Campanha" / "Cartões Gerados", when known.
 */
export function proveRow(data, fingerprint, { cac } = {}) {
  const nums = Object.keys(data).filter(k => numberText(data[k]) !== null);
  const text = k => numberText(data[k]);
  const vary = nums;
  const marks = new Map(vary.map((k, i) => [k, `\u0000${i}\u0000`]));
  const parts = pgJsonText(data, k => marks.get(k)).split(/\u0000(\d+)\u0000/);
  const matches = patch => {
    let s = '';
    for (let i = 0; i < parts.length; i++) s += i % 2 ? (patch[vary[+parts[i]]] ?? text(vary[+parts[i]])) : parts[i];
    return md5Text(s) === fingerprint;
  };
  const clean = patch => Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== text(k)));
  const withCac = cac !== undefined && cac !== null && nums.includes('CAC') ? [{}, { CAC: cac }] : [{}];
  if (matches({})) return {};
  // 1. CAC as Postgres divides it, alone or with one more field in another scale.
  for (const base of withCac) {
    if (Object.keys(base).length && matches(base)) return clean(base);
    for (const k of nums) for (const v of pads(text(k), 24)) { const p = { ...base, [k]: v }; if (v !== text(k) && matches(p)) return clean(p); }
  }
  // 2. Costs computed in SQL (tariff × base) together: each in its own scale.
  const costChoices = COSTS.filter(k => nums.includes(k)).map(k => [k, [...new Set([...pads(text(k), 8), ...pads(unfloat(text(k)), 8)])]]);
  const rateChoices = RATES.filter(k => nums.includes(k)).map(k => [k, [...new Set([text(k), unfloat(text(k))])]]);
  const choices = [...(withCac.length > 1 ? [['CAC', [text('CAC'), cac]]] : []), ...costChoices, ...rateChoices];
  const total = choices.reduce((a, [, c]) => a * c.length, 1);
  if (total <= 3e6) for (let n = 0; n < total; n++) {
    let x = n; const p = {};
    for (const [k, c] of choices) { p[k] = c[x % c.length]; x = Math.floor(x / c.length); }
    if (matches(p)) return clean(p);
  }
  // 3. Rates stored with a fixed scale, costs with a shared scale, CAC as Postgres divides it.
  for (const rs of [null, 0, 1, 2, 3, 4]) for (const uf of [false, true]) for (const cs of [null, 0, 1, 2, 3, 4, 5, 6, 7, 8])
    for (const os of [null, 1, 2, 3, 4]) for (const us of [null, 3, 4, 5, 6]) for (const base of withCac) {
      const p = { ...base };
      for (const k of RATES) if (nums.includes(k)) { let t = text(k); if (uf) t = unfloat(t); if (rs !== null) t = pad(t, rs); p[k] = t; }
      if (cs !== null) for (const k of ['Custo total canal', 'Custo Total Campanha']) if (nums.includes(k)) p[k] = pad(text(k), cs);
      if (os !== null) for (const k of ['Custo Unitário Oferta', 'Custo Total da Oferta']) if (nums.includes(k)) p[k] = pad(text(k), os);
      if (us !== null && nums.includes('Custo unitário do canal')) p['Custo unitário do canal'] = pad(text('Custo unitário do canal'), us);
      if (matches(p)) return clean(p);
    }
  return null;
}
