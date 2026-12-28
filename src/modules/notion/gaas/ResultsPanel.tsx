/** Resultados no feed: visão geral e uma régua por vez, com período variável. Números ao vivo; situações e leitura vêm da nota da skill. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, TrendingUp } from 'lucide-react';
import { brDate } from '../../../components/growth-learning/daily/dailyModel';
import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import { buildRadar, EMPTY_NOTE, maskOf, stepsOf, type Compare, type DispatchRow, type Parts, type Period, type Radar, type RadarNote, type Regua, type Totals } from './reguaModel';
import { loadDispatches, loadNote } from './reguaService';
import { Post, Segmented } from './workParts';

const DAYS_OFF = 14, MARK = 'gaas.mywork.regua.', PERIOD = 'gaas.mywork.regua.periodo', FEW = 8;
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento, vale só nesta visita */ } };
const seen = (key: string) => Date.now() - Number(read(MARK + key) || 0) < DAYS_OFF * 86400000;

const int = (v: number) => Math.round(v).toLocaleString('pt-BR');
const signed = (v: number) => `${v > 0 ? '+' : ''}${int(v)}`;
/** Taxas do topo de funil são minúsculas: mais casas para não virar 0,00%. */
const pct = (v: number | null) => { if (v == null) return 'sem dado'; const d = v > 0 && v < 0.001 ? 3 : v < 0.01 ? 2 : 1; return (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%'; };
const money = (v: number | null) => (v == null ? 'sem dado' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const rate = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
const change = (a: number | null, b: number | null) => (a == null || b == null || !a ? '' : rate(b / a - 1));
const long = (d: string) => `${brDate(d)}/${d.slice(2, 4)}`;
const label = (r: Regua) => `${r.name} · ${r.partner === 'N/A' ? `${r.bu}, parceiro não informado` : r.partner === 'Proprietaria' || r.partner === r.bu ? r.bu : r.partner}`;
const PERIODS: { id: Period; label: string }[] = [{ id: '30', label: '30 dias' }, { id: '90', label: '90 dias' }, { id: '180', label: '6 meses' }, { id: 'onda', label: 'Última onda' }];
const RHYTHM = { continua: 'Todo dia', ondas: 'Em ondas', mista: 'Ritmo misto', pontual: 'Pontual' };
const PARTS: { id: keyof Omit<Parts, 'diff'>; label: string; tip: string }[] = [
  { id: 'volume', label: 'Volume', tip: 'Efeito de enviar mais ou menos, com a conversão anterior' }, { id: 'conversion', label: 'Conversão', tip: 'Efeito de converter mais ou menos dentro do mesmo canal e passo' },
  { id: 'mix', label: 'Mistura', tip: 'Efeito de mudar o peso de cada canal e passo' }, { id: 'fresh', label: 'Passos novos', tip: 'Toques que não existiam no período anterior' }];

function Stats({ c }: { c: Compare }) {
  const cells: [string, (t: Totals) => string, (t: Totals) => number | null][] = [['Cartões', t => int(t.cards), t => t.cards], ['Envios', t => int(t.base), t => t.base], ['Conversão', t => pct(t.conversion), t => t.conversion], ['CAC', t => money(t.cac), t => t.cac]];
  return <dl className="nw-st">{cells.map(([name, show, raw]) => <div key={name}><dt>{name}</dt><dd>{show(c.now)}</dd><dd className="muted">antes {show(c.past)} <b>{change(raw(c.past), raw(c.now))}</b></dd></div>)}</dl>;
}
/** Barra que sai do meio: esquerda perdeu, direita ganhou. */
function Delta({ v, max }: { v: number; max: number }) {
  const w = max ? Math.min(50, (Math.abs(v) / max) * 50) : 0;
  return <span className="nw-dl" aria-hidden="true"><i className={v < 0 ? 'm' : ''} style={{ width: `${w}%`, [v < 0 ? 'right' : 'left']: '50%' }} /></span>;
}
function Months({ r }: { r: Regua }) {
  const [metric, setMetric] = useState<'cards' | 'conversion'>('cards');
  const v = r.months.map(m => (metric === 'cards' ? (m.t.base ? m.t.cards : null) : m.t.base >= 500 ? m.t.conversion : null)), max = Math.max(...v.map(x => x || 0)) || 1, show = (x: number | null) => (x == null ? 'sem dado' : metric === 'cards' ? int(x) : pct(x));
  return (
    <div className="nw-mo">
      <div className="h"><b>12 meses</b><Segmented<'cards' | 'conversion'> label="Indicador do gráfico" value={metric} onChange={setMetric} options={[{ id: 'cards', label: 'Cartões' }, { id: 'conversion', label: 'Conversão' }]} /></div>
      <svg viewBox="0 0 480 128" role="img" aria-label={r.months.map((m, i) => `30 dias até ${long(m.to)}: ${show(v[i])}`).join('; ')}>
        <path d="M0 106H480" className="ax" />
        {v.map((x, i) => { const h = x ? Math.max(2, (x / max) * 84) : 0, last = i === 11; return <g key={i}><rect x={i * 40 + 5} y={106 - h} width="30" height={h} className={last ? 'on' : ''}><title>{`30 dias até ${long(r.months[i].to)}: ${show(x)}`}</title></rect>{(last || (x === max && x > 0)) && <text x={i * 40 + 20} y={100 - h} textAnchor="middle" className="b">{show(x)}</text>}{i % 2 === 1 && <text x={i * 40 + 20} y="122" textAnchor="middle">{brDate(r.months[i].to)}</text>}</g>; })}
      </svg>
    </div>
  );
}
function Reading({ text, note, cutoff }: { text?: string; note: RadarNote; cutoff: string }) {
  if (!text) return null;
  const old = Boolean(note.dados_ate && note.dados_ate < cutoff);
  return <div className="nw-ia"><b>Leitura da IA</b> <span className="muted">{note.lido_em ? long(note.lido_em) : ''}{old ? ` · feita com dados até ${long(note.dados_ate!)}` : ''}</span><p>{text}</p></div>;
}

function Overview({ radar, period, note, group, onGroup, onOpen }: { radar: Radar; period: '30' | '90' | '180'; note: RadarNote; group: 'regua' | 'segmento' | 'bu'; onGroup: (g: 'regua' | 'segmento' | 'bu') => void; onOpen: (key: string) => void }) {
  const [all, setAll] = useState(false), [only, setOnly] = useState<string | null>(null);
  const t = radar.total.ativas[period], full = radar.total.todas[period], paused = radar.reguas.filter(r => r.situation && r.situation.situacao !== 'ativa'), mask = maskOf(radar, period);
  const active = radar.reguas.filter(r => !paused.includes(r) && (r.compare[period]!.now.base || r.compare[period]!.past.base));
  const name = (r: Regua) => (group === 'bu' ? r.bu : r.segment);
  const lines = group === 'regua' || only
    ? active.filter(r => !only || name(r) === only).map(r => ({ id: r.key, label: label(r), past: r.compare[period]!.past.cards, now: r.compare[period]!.now.cards, regua: true }))
    : [...new Set(active.map(name))].map(n => { const g = active.filter(r => name(r) === n); return { id: n, label: n, past: g.reduce((s, r) => s + r.compare[period]!.past.cards, 0), now: g.reduce((s, r) => s + r.compare[period]!.now.cards, 0), regua: false }; });
  lines.sort((a, b) => Math.abs(b.now - b.past) - Math.abs(a.now - a.past));
  const max = Math.max(...lines.map(l => Math.abs(l.now - l.past)), 1), list = all ? lines : lines.slice(0, FEW);
  return <>
    <h2>{t.past.cards ? `${int(t.now.cards)} cartões, ${change(t.past.cards, t.now.cards)} contra o período anterior` : `${int(t.now.cards)} cartões`}</h2>
    <Stats c={t} />
    <div className="nw-nt">
      {mask && <div><button type="button" className="lk" onClick={() => onOpen(mask.regua.key)}>{label(mask.regua)}</button> muda a leitura do total: com ela {rate(mask.withIt)}, sem ela {rate(mask.without)}.</div>}
      {paused.length > 0 && <div className="muted">Fora da conta por estarem pausadas: {[...new Set(paused.map(r => r.partner))].join(', ')}. Com elas, {int(full.past.cards)} para {int(full.now.cards)} cartões.</div>}
    </div>
    <Reading text={note.leituras.geral} note={note} cutoff={radar.cutoff} />
    <div className="nw-gr">
      {only ? <button type="button" className="nw-b s" onClick={() => setOnly(null)}><ChevronLeft size={13} />{only}</button> : <Segmented<'regua' | 'segmento' | 'bu'> label="Agrupar por" value={group} onChange={g => { onGroup(g); setAll(false); }} options={[{ id: 'regua', label: 'Réguas' }, { id: 'segmento', label: 'Segmentos' }, { id: 'bu', label: 'BUs' }]} />}
    </div>
    <div className="nw-rk" role="table" aria-label="Quem tirou e quem trouxe cartões">
      <div className="hd" role="row"><span role="columnheader">Quem mais mudou</span><span role="columnheader">Antes</span><span role="columnheader">Agora</span><span role="columnheader" className="c">Diferença</span><span /></div>
      {list.map(l => <div role="row" key={l.id}><span role="cell"><button type="button" className="lk ell" title={l.label} onClick={() => (l.regua ? onOpen(l.id) : setOnly(l.id))}>{l.label}</button></span><span role="cell">{int(l.past)}</span><span role="cell">{int(l.now)}</span><Delta v={l.now - l.past} max={max} /><span role="cell"><b>{signed(l.now - l.past)}</b></span></div>)}
    </div>
    {lines.length > FEW && <button type="button" className="nw-b s gh" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Ver menos' : `Ver mais ${lines.length - FEW}`}</button>}
    {radar.unknown > 0 && <p className="muted nw-ft">{int(radar.unknown)} disparos dos últimos dois anos estão sem parceiro, BU ou segmento reconhecido.</p>}
  </>;
}

function Detail({ r, c, rows, note, cutoff, steps, months }: { r: Regua; c: Compare; rows: DispatchRow[]; note: RadarNote; cutoff: string; steps: boolean; months: boolean }) {
  const max = Math.max(...PARTS.map(p => Math.abs(c.parts[p.id])), 1), comparable = c.past.base > 0 && c.now.base > 0;
  const list = useMemo(() => (steps ? stepsOf(rows, r.key, c, note) : []), [steps, rows, r.key, c, note]);
  return <>
    <h2>{!c.now.base ? (c.past.base ? 'Sem envios neste período' : 'Sem envios nos dois períodos') : !c.past.base ? `${int(c.now.cards)} cartões, sem envios no período anterior` : c.parts.diff ? `${signed(c.parts.diff)} cartões contra o período anterior` : 'Mesmo número de cartões'}</h2>
    <Stats c={c} />
    {r.question && <div className="nw-qs">{r.question === 'parou' ? `Parou perto de ${long(r.stopped!)}. Foi planejado?` : `Primeiro envio em ${long(r.first)}. É uma régua nova?`}</div>}
    {r.situation && r.situation.situacao !== 'ativa' && <div className="nw-nt"><div>Régua {r.situation.situacao}{r.situation.desde ? ` desde ${long(r.situation.desde)}` : ''}{r.situation.motivo ? `: ${r.situation.motivo.toLowerCase()}` : ''}.</div></div>}
    <Reading text={note.leituras[r.key]} note={note} cutoff={cutoff} />
    <div className={`nw-two ${months ? 'v' : ''}`}>
      {comparable ? <div className="nw-pt"><b>De onde veio a diferença</b>{PARTS.filter(p => p.id !== 'fresh' || c.parts.fresh).map(p => <div key={p.id} title={p.tip}><span>{p.label}</span><Delta v={c.parts[p.id]} max={max} /><b>{signed(c.parts[p.id])}</b></div>)}</div> : <p className="muted">Sem os dois períodos não dá para separar volume e conversão.</p>}
      {months && <Months key={r.key} r={r} />}
    </div>
    {steps && <div className="nw-sc"><table><thead><tr><th>Passo</th><th>Canal</th><th>Envios antes</th><th>Agora</th><th>Cartões antes</th><th>Agora</th><th>Conversão antes</th><th>Agora</th></tr></thead>
      <tbody>{list.map(s => <tr key={s.channel + s.step}><td title={s.step === '?' ? 'O nome do disparo não informa o passo' : undefined}>{s.step === '?' ? 'não informado' : s.step}</td><td>{s.channel}</td><td>{int(s.past.base)}</td><td>{int(s.now.base)}</td><td>{int(s.past.cards)}</td><td>{int(s.now.cards)}</td><td>{s.past.base ? pct(s.past.conversion) : ''}</td><td>{s.now.base ? pct(s.now.conversion) : ''}</td></tr>)}</tbody></table>
      <p className="muted">{r.journeys.length} {r.journeys.length === 1 ? 'jornada' : 'jornadas'} nesta régua desde o início dos últimos 90 dias: {r.journeys.join(', ') || 'nenhuma'}.</p></div>}
  </>;
}

export function ResultsPanel({ today, canEdit, only, show, onCount, onCreateTask }: { today: string; canEdit: boolean; only: boolean; show: boolean; onCount: (n: number) => void; onCreateTask: (fields: Partial<WorkItem>) => Promise<boolean> }) {
  const [rows, setRows] = useState<DispatchRow[] | null>(null), [failed, setFailed] = useState(false);
  const [source, setSource] = useState<{ note: RadarNote; id: string | null; ok: boolean }>({ note: EMPTY_NOTE, id: null, ok: false });
  const [period, setPeriod] = useState<Period>(() => { const p = read(PERIOD); return p === '30' || p === '180' ? p : '90'; });
  const [group, setGroup] = useState<'regua' | 'segmento' | 'bu'>('regua');
  const [key, setKey] = useState<string | null>(null), [steps, setSteps] = useState(false), [months, setMonths] = useState(true), [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const load = useCallback(async () => { setFailed(false); try { const [d, n] = await Promise.all([loadDispatches(today), loadNote()]); setSource(n); setRows(d); } catch { setFailed(true); } }, [today]);
  useEffect(() => { void load(); }, [load]);
  const radar = useMemo(() => (rows ? buildRadar(rows, source.note) : null), [rows, source.note]);
  const asking = useMemo(() => (radar?.reguas || []).filter(r => r.question && !seen(r.key)), [radar, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onCount(asking.length); }, [asking.length, onCount]);
  const flat = period === 'onda' ? '90' : period;
  // Ordem das setas: quem mais mudou no período; as pausadas ficam no fim. Em "Para decidir", só as que têm pergunta.
  const order = useMemo(() => {
    if (!radar) return []; const off = (r: Regua) => (r.situation && r.situation.situacao !== 'ativa' ? 1 : 0), diff = (r: Regua) => Math.abs(r.compare[flat]!.parts.diff);
    return (only ? asking : radar.reguas.filter(r => r.question || r.compare[flat]!.now.base || r.compare[flat]!.past.base)).slice().sort((a, b) => off(a) - off(b) || diff(b) - diff(a));
  }, [radar, flat, only, asking]);
  if (!show) return null;
  if (failed) return <p role="alert" className="nw-need w">Não deu para ler os disparos. <button type="button" className="nw-b s" onClick={() => void load()}>Tentar de novo</button></p>;
  if (!rows) return <p role="status" className="nw-empty">Lendo os disparos…</p>;
  if (!radar || (only && !order.length)) return null;

  const slides: (string | null)[] = only ? order.map(r => r.key) : [null, ...order.map(r => r.key)], at = Math.max(0, slides.indexOf(key)), r = order.find(x => x.key === slides[at]) || null;
  const hasWave = Boolean(r?.compare.onda), effective: Period = period === 'onda' && !hasWave ? '90' : period, c = r ? r.compare[effective]! : radar.total.ativas[flat];
  const go = (d: number) => { setKey(slides[(at + d + slides.length) % slides.length]); setSteps(false); };
  const asks = r && asking.includes(r);
  const task = async () => {
    if (!r) return; setBusy(true);
    try {
      const ok = await onCreateTask({ title: `${r.question === 'parou' ? 'Entender por que parou' : r.question === 'nova' ? 'Cadastrar a régua nova' : 'Entender o resultado'}: ${label(r)}`.slice(0, 160),
        description: [`${label(r)}. Disparos de ${long(c.from)} a ${long(c.to)}, contra ${long(c.pastFrom)} a ${long(c.pastTo)}.`, `Cartões: ${int(c.past.cards)} para ${int(c.now.cards)}.`, `Envios: ${int(c.past.base)} para ${int(c.now.base)}.`, `Conversão: ${pct(c.past.conversion)} para ${pct(c.now.conversion)}.`, `CAC: ${money(c.past.cac)} para ${money(c.now.cac)}.`,
          `Diferença: ${PARTS.map(p => `${p.label.toLowerCase()} ${signed(c.parts[p.id])}`).join(', ')}.`, ...(r.question === 'parou' ? [`Parou perto de ${long(r.stopped!)}. Falta saber se foi planejado.`] : []), `Dados até ${long(radar.cutoff)}. Causa ainda não investigada.`].join('\n\n') });
      if (ok && r.question) { write(MARK + r.key, String(Date.now())); setTick(n => n + 1); }
    } finally { setBusy(false); }
  };
  return (
    <Post tone="#0e7490" icon={<TrendingUp size={17} />} who="Resultados da aquisição CRM" meta={<span title="Só entram disparos com 30 dias de maturação">{long(c.from)} a {long(c.to)} contra {long(c.pastFrom)} a {long(c.pastTo)} · dados até {long(radar.cutoff)}</span>}
      tag={asks ? <span className="nw-ch soft">Para decidir</span> : r?.situation && r.situation.situacao !== 'ativa' ? <span className="nw-ch">Pausada</span> : r ? <span className="nw-ch">{RHYTHM[r.rhythm]}</span> : undefined}
      foot={r ? <>
        <button type="button" className={`nw-b s ${asks ? 'pri' : ''}`} disabled={!canEdit || busy} title={canEdit ? undefined : 'Criar tarefas requer acesso de edição'} onClick={() => void task()}>Criar tarefa</button>
        {asks && <button type="button" className="nw-b s" title={`Some neste navegador por ${DAYS_OFF} dias`} onClick={() => { write(MARK + r.key, String(Date.now())); setTick(n => n + 1); }}>Já vi</button>}
        <span className="nw-sp" /><button type="button" className="nw-b s gh" aria-expanded={steps} onClick={() => setSteps(v => !v)}>{steps ? 'Fechar passos' : 'Abrir passos'}</button><button type="button" className="nw-b s gh" aria-expanded={months} onClick={() => setMonths(v => !v)}>{months ? 'Ocultar gráfico' : 'Ver gráfico'}</button></>
        : !source.ok ? <span className="muted">A leitura da IA ainda não foi publicada. Os números não dependem dela.</span> : source.note.avisos.length ? <span className="muted">{source.note.avisos.join(' ')}</span> : undefined}>
      <div className="nw-nv">
        <button type="button" className="nw-b s ic" aria-label="Anterior" disabled={slides.length < 2} onClick={() => go(-1)}><ChevronLeft size={15} /></button>
        <select className="nw-b s" aria-label="Escolher a régua" value={slides[at] || ''} onChange={e => { setKey(e.target.value || null); setSteps(false); }}>{!only && <option value="">Visão geral</option>}{order.map(x => <option key={x.key} value={x.key}>{label(x)}{x.situation && x.situation.situacao !== 'ativa' ? ' (pausada)' : ''}</option>)}</select>
        <button type="button" className="nw-b s ic" aria-label="Próxima" disabled={slides.length < 2} onClick={() => go(1)}><ChevronRight size={15} /></button>
        <span className="muted">{at + 1} de {slides.length}</span><span className="nw-sp" />
        <Segmented<Period> label="Período de comparação" value={r ? effective : flat} onChange={p => { setPeriod(p); write(PERIOD, p); }} options={PERIODS.filter(p => p.id !== 'onda' || hasWave)} />
      </div>
      {r ? <Detail key={r.key} r={r} c={c} rows={rows} note={source.note} cutoff={radar.cutoff} steps={steps} months={months} /> : <Overview radar={radar} period={flat} note={source.note} group={group} onGroup={setGroup} onOpen={k => { setKey(k); setSteps(false); }} />}
    </Post>
  );
}
