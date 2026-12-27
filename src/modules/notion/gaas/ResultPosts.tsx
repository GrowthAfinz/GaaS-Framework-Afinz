/** Posts de resultado no feed: a jornada que piorou, com a comparação e o gráfico lado a lado. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import { brDate } from '../../../components/growth-learning/daily/dailyModel';
import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import { findResultAlerts, LIMITS, loadDispatches, pct, resultTitle, type ResultAlert } from './resultAlerts';
import { Post, Segmented } from './workParts';

const DAYS_OFF = 14, MARK = 'gaas.mywork.result.', CHART = 'gaas.mywork.chart';
type Mark = { at: number; kind: 'visto' | 'tarefa' } | null;
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento, vale só nesta visita */ } };
const readMark = (key: string): Mark => { try { const m = JSON.parse(read(MARK + key) || 'null') as Mark; return m && Date.now() - m.at < DAYS_OFF * 86400000 ? m : null; } catch { return null; } };

const int = (v: number) => Math.round(v).toLocaleString('pt-BR');
const money = (v: number | null) => (v == null ? 'sem dado' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const change = (a: number | null, b: number | null) => { if (a == null || b == null || !a) return ''; const v = Math.round((b / a - 1) * 100); return `${v > 0 ? '+' : ''}${v}%`; };
type Metric = 'conversion' | 'cards' | 'cac';
const METRIC: Record<Metric, { label: string; show: (v: number) => string }> = { conversion: { label: 'Conversão', show: pct }, cards: { label: 'Cartões', show: int }, cac: { label: 'CAC', show: v => money(v) } };

function Chart({ r }: { r: ResultAlert }) {
  const [metric, setMetric] = useState<Metric>('conversion');
  const m = METRIC[metric], base = r.normal[metric], values = r.points.map(p => p[metric]), known = values.filter((v): v is number => v != null);
  const max = Math.max(...known, base ?? 0) * 1.18 || 1, x = (i: number) => 30 + i * 76, y = (v: number) => 122 - (v / max) * 106;
  const runs: string[][] = [[]];
  values.forEach((v, i) => { if (v == null) runs.push([]); else runs[runs.length - 1].push(`${x(i)},${y(v)}`); });
  return (
    <div>
      <Segmented<Metric> label="Indicador do gráfico" value={metric} onChange={setMetric} options={(Object.keys(METRIC) as Metric[]).map(id => ({ id, label: METRIC[id].label }))} />
      <svg className="nw-cht" viewBox="0 0 450 146" role="img" aria-label={`${m.label} por quinzena: ${r.points.map(p => `até ${brDate(p.to)} ${p[metric] == null ? 'sem dado' : m.show(p[metric]!)}`).join(', ')}. Normal: ${base == null ? 'sem dado' : m.show(base)}`}>
        <path d="M10 122H354" className="ax" />
        {base != null && <><path d={`M10 ${y(base)}H354`} className="nm" /><text x="360" y={y(base) - 3}>normal</text><text x="360" y={y(base) + 12}>{m.show(base)}</text></>}
        {runs.filter(p => p.length > 1).map((p, i) => <polyline key={i} points={p.join(' ')} />)}
        {values.map((v, i) => { const last = i === values.length - 1; return (
          <g key={i}>
            {v != null && <circle cx={x(i)} cy={y(v)} r={last ? 5.5 : 4}><title>{`Quinzena até ${brDate(r.points[i].to)}: ${m.show(v)}`}</title></circle>}
            {last && v != null && <text className="b" textAnchor="middle" x={x(i)} y={y(v) + (v < (base ?? 0) && y(v) < 100 ? 20 : -10)}>{m.show(v)}</text>}
            <text textAnchor="middle" x={x(i)} y="140">{brDate(r.points[i].to)}</text>
          </g>); })}
      </svg>
    </div>
  );
}

function ResultPost({ r, mark, chart, canEdit, onChart, onSeen, onTask }: { r: ResultAlert; mark: Mark; chart: boolean; canEdit: boolean; onChart: () => void; onSeen: () => void; onTask: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const conv = r.now.conversion <= r.normal.conversion * (1 - LIMITS.change), cac = r.now.cac != null && r.normal.cac != null && r.now.cac >= r.normal.cac * (1 + LIMITS.change);
  const rows: [string, string, string, string, boolean][] = [
    ['Conversão', pct(r.normal.conversion), pct(r.now.conversion), change(r.normal.conversion, r.now.conversion), conv],
    ['Envios', int(r.normal.base), int(r.now.base), change(r.normal.base, r.now.base), false],
    ['Cartões', int(r.normal.cards), int(r.now.cards), change(r.normal.cards, r.now.cards), false],
    ['CAC', money(r.normal.cac), money(r.now.cac), change(r.normal.cac, r.now.cac), cac],
  ];
  return (
    <Post tone="#0e7490" icon={<TrendingDown size={17} />} who="Resultados" meta={`${r.journey} · ${r.bu} · ${r.channel}`}
      tag={mark?.kind === 'tarefa' ? <span className="nw-ch ok">Tarefa criada</span> : <span className="nw-ch soft">Para decidir</span>} title={resultTitle(r)}
      foot={<>
        {mark?.kind !== 'tarefa' && <><button type="button" className="nw-b s pri" disabled={!canEdit || busy} title={canEdit ? undefined : 'Criar tarefas requer acesso de edição'} onClick={() => { setBusy(true); void onTask().finally(() => setBusy(false)); }}>Criar tarefa</button>
          <button type="button" className="nw-b s" title={`Some neste navegador por ${DAYS_OFF} dias`} onClick={onSeen}>Já vi</button></>}
        <span className="nw-sp" /><button type="button" className="nw-b s gh" aria-expanded={chart} onClick={onChart}>{chart ? 'Ocultar gráfico' : 'Ver gráfico'}</button></>}>
      <div className={`nw-two ${chart ? 'v' : ''}`}>
        <table><thead><tr><th>Indicador</th><th title="Média das quinzenas com disparo, nas 8 semanas anteriores">Normal</th><th>Agora</th><th>Mudança</th></tr></thead>
          <tbody>{rows.map(([label, a, b, c, bad]) => <tr key={label}><td>{label}</td><td>{a}</td><td>{b}</td><td className={bad ? 'dn' : ''}>{c}</td></tr>)}</tbody></table>
        {chart && <Chart r={r} />}
      </div>
      <div className="nw-rd">
        {r.where.length > 0 && <div><b>Onde caiu:</b> {r.where.join(' · ')}</div>}
        <div><b>Período:</b> disparos de {brDate(r.from)} a {brDate(r.to)}, já com {r.maturity} dias de maturação <span className="muted">· dados até {brDate(r.cutoff)}</span></div>
        <div><b>Causa:</b> <span className="muted">ainda não investigada</span></div>
      </div>
    </Post>
  );
}

export function ResultPosts({ today, canEdit, only, show, onCount, onCreateTask }: { today: string; canEdit: boolean; only: boolean; show: boolean; onCount: (n: number) => void; onCreateTask: (fields: Partial<WorkItem>) => Promise<boolean> }) {
  const [alerts, setAlerts] = useState<ResultAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [chart, setChart] = useState(() => read(CHART) !== 'off');
  const load = useCallback(async () => {
    setFailed(false);
    try { const found = findResultAlerts(await loadDispatches(today)); setMarks(Object.fromEntries(found.map(a => [a.key, readMark(a.key)]))); setAlerts(found); } catch { setFailed(true); }
  }, [today]);
  useEffect(() => { void load(); }, [load]);
  const open = useMemo(() => (alerts || []).filter(a => !marks[a.key]).length, [alerts, marks]);
  useEffect(() => { onCount(open); }, [open, onCount]);
  const mark = (key: string, kind: 'visto' | 'tarefa') => { const m = { at: Date.now(), kind }; write(MARK + key, JSON.stringify(m)); setMarks(s => ({ ...s, [key]: m })); };
  const task = async (r: ResultAlert) => {
    const ok = await onCreateTask({
      title: `Entender por que a jornada piorou: ${r.journey}`.slice(0, 160),
      description: [`${resultTitle(r)}. ${r.bu}, ${r.channel}.`, `Conversão: normal ${pct(r.normal.conversion)}, agora ${pct(r.now.conversion)}.`, `Cartões por quinzena: normal ${int(r.normal.cards)}, agora ${int(r.now.cards)}.`, `CAC: normal ${money(r.normal.cac)}, agora ${money(r.now.cac)}.`,
        ...(r.where.length ? [`Onde caiu: ${r.where.join('; ')}.`] : []), `Disparos de ${brDate(r.from)} a ${brDate(r.to)}, dados até ${brDate(r.cutoff)}.`].join('\n\n'),
    });
    if (ok) mark(r.key, 'tarefa');
  };
  if (!show) return null;
  if (failed) return <p role="alert" className="nw-need w">Não deu para ler os disparos. <button type="button" className="nw-b s" onClick={() => void load()}>Tentar de novo</button></p>;
  if (!alerts) return <p role="status" className="nw-empty">Lendo os disparos…</p>;
  return <>{alerts.filter(a => marks[a.key]?.kind !== 'visto' && !(only && marks[a.key])).map(a => <ResultPost key={a.key} r={a} mark={marks[a.key] || null} chart={chart} canEdit={canEdit} onChart={() => setChart(v => { write(CHART, v ? 'off' : 'on'); return !v; })} onSeen={() => mark(a.key, 'visto')} onTask={() => task(a)} />)}</>;
}
