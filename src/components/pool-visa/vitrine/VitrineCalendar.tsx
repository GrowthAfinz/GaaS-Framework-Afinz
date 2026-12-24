import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { CalendarDays, ChevronRight, TriangleAlert } from 'lucide-react';
import { CalendarSummary } from '../../launch-planner/CalendarSummary';
import './VitrineCalendar.css';
import { buildVitrineCalendar, getVitrineMetrics } from './calendarModel';
import { briefingById, GROUP_LABEL, GROUPS, benefit, br, isoDate, toPositions, today, type Position, type VitrineSnapshot, type Row } from './model';

const label = { recorded: 'Registrada no SFMC', forecast: 'Prevista' } as const;
const colors = {
  MODA: 'border-t-violet-400',
  SAUDE_BELEZA: 'border-t-rose-400',
  FAMILIA_PRESENTES: 'border-t-amber-400',
  GENERICO: 'border-t-cyan-500',
};

export function VitrineCalendar({ onOpen, onQueue, snapshot }: { snapshot: VitrineSnapshot; onOpen: (id: string) => void; onQueue: (group: string) => void }) {
  const { positions: latestPositions, briefing: latestBriefing } = snapshot;
  const offers = useMemo(() => briefingById(latestBriefing), [latestBriefing]);
  const rounds = useMemo(() => buildVitrineCalendar(toPositions(latestPositions), latestBriefing.rows, today), [latestPositions, latestBriefing]);
  const [date, setDate] = useState(() => [...rounds.keys()].find(day => day >= today) ?? today);
  const [month, setMonth] = useState(() => parseISO(date));
  const selected = rounds.get(date);
  const selectDay = (day: Date) => {
    setDate(format(day, 'yyyy-MM-dd'));
    setMonth(day);
  };
  const visibleBrands = selected?.positions.filter(position => position.posicao <= 3).length ?? 0;

  return (
    <section aria-labelledby="vitrine-calendar-title" className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-100 bg-gradient-to-r from-cyan-50 via-white to-white px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-cyan-800 p-2.5 text-white"><CalendarDays size={19} aria-hidden="true" /></span>
          <div>
            <h2 id="vitrine-calendar-title" className="text-lg font-bold tracking-tight text-slate-900">Calendário de vitrines · PSA</h2>
            <p className="text-xs text-slate-600">Pool Shopping Afinz · segundas e sextas</p>
          </div>
        </div>
        <span className="text-xs text-slate-600">Dados SFMC de {br(latestPositions.fileDate)}</span>
      </header>
      <div className="psa-calendar-layout grid items-start gap-4 p-3 sm:p-5">
        <div>
          <CalendarSummary displayDate={month} onMonthChange={setMonth} renderDay={(day, currentMonth) => {
            const key = format(day, 'yyyy-MM-dd');
            const round = rounds.get(key);
            const active = key === date;
            const tone = round?.status === 'recorded' ? 'border-cyan-200 bg-cyan-50 text-cyan-950'
              : round?.status === 'forecast' ? 'border-violet-200 bg-violet-50 text-violet-950'
              : 'border-slate-100 bg-white text-slate-600';
            return (
              <button type="button" onClick={() => selectDay(day)} aria-pressed={active}
                aria-label={format(day, 'PPP', { locale: ptBR }) + (round ? ', ' + label[round.status] : ', sem rodada')}
                className={`relative flex min-h-9 flex-col items-center justify-center gap-0.5 rounded-lg border text-xs font-semibold transition hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-700 sm:text-sm ${tone} ${active ? 'ring-2 ring-inset ring-cyan-700' : ''} ${currentMonth ? '' : 'opacity-50'}`}>
                {format(day, 'd')}
                {round && <span aria-hidden="true" className={`size-1.5 rounded-full ${round.status === 'recorded' ? 'bg-cyan-700' : 'bg-violet-600'}`} />}
              </button>
            );
          }} />
          <div className="mt-2 flex flex-wrap gap-4 px-2 text-xs text-slate-600">
            <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-cyan-700" />Registrada no SFMC</span>
            <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-violet-600" />Prevista</span>
          </div>
        </div>
        <div aria-live="polite" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-bold capitalize text-slate-900">{format(parseISO(date), "EEEE, d 'de' MMMM", { locale: ptBR })}</h3>
              {selected && <p className="mt-0.5 text-xs text-slate-600">{visibleBrands} ofertas principais nas quatro vitrines</p>}
            </div>
            {selected && <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${selected.status === 'recorded' ? 'bg-cyan-50 text-cyan-900' : 'bg-violet-50 text-violet-900'}`}>{label[selected.status]}</span>}
          </div>
          {!selected && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Sem rodada disponível nesta data. Selecione um dia destacado no calendário.</p>}
          {selected?.status === 'forecast' && !selected.themeReady && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">O tema Shopping_Afinz ainda não está vigente nesta extração do SFMC. A seleção é uma previsão para planejamento.</p>
          )}
          {selected && <div className="grid gap-3 sm:grid-cols-2">
            {GROUPS.map(group => {
              const positions = selected.positions.filter(position => position.grupo === group).sort((a, b) => a.posicao - b.posicao);
              const primary = positions.filter(position => position.posicao <= 3);
              const reserves = positions.filter(position => position.posicao > 3);
              const metrics = getVitrineMetrics(rounds, latestBriefing.rows, group, date);
              return <article key={group} className={`min-w-0 rounded-xl border border-t-2 border-slate-200 px-3 pb-2 pt-3 ${colors[group]}`}>
                <h4 className="text-sm font-bold text-slate-900">{GROUP_LABEL[group]}</h4>
                <VitrineIndicators metrics={metrics} totalPrimary={primary.length} onSelectDate={date => selectDay(parseISO(date))} />
                <ol className="mt-1 divide-y divide-slate-100">
                  {primary.map(position => <OfferRow key={position.ofertaId} position={position} offer={offers.get(position.ofertaId)} onOpen={onOpen} nextRound={metrics.next} />)}
                </ol>
                {primary.length < 3 && <p className="py-2 text-xs font-medium text-amber-900">{primary.length ? 'Seleção com menos de três ofertas' : 'Sem ofertas elegíveis na fonte'}</p>}
                <div className="mt-1 border-t border-slate-100 pt-2">
                {reserves.length > 0 && <details>
                  <summary className="cursor-pointer text-xs font-medium text-slate-600">Reservas ({reserves.length})</summary>
                  <ol className="divide-y divide-slate-100">{reserves.map(position => <OfferRow key={position.ofertaId} position={position} offer={offers.get(position.ofertaId)} onOpen={onOpen} />)}</ol>
                </details>}
                <button type="button" onClick={() => onQueue(group)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-cyan-800 hover:underline">
                  Ver fila completa <ChevronRight size={12} aria-hidden="true" />
                </button>
                </div>
              </article>;
            })}
          </div>}
          {selected?.status === 'forecast' && <p className="mt-3 text-xs text-slate-600">A previsão aplica a regra de rotação da Q8 ao briefing de {br(latestBriefing.fileDate)} e considera o histórico do Pool e as rodadas previstas anteriores.</p>}
        </div>
      </div>
    </section>
  );
}

function VitrineIndicators({ metrics, totalPrimary, onSelectDate }: {
  metrics: ReturnType<typeof getVitrineMetrics>;
  totalPrimary: number;
  onSelectDate: (date: string) => void;
}) {
  const repeat = metrics.returnIn;
  const shortDate = (date: string) => br(date).slice(0, 5);
  const risk = metrics.brands < 3 ? 'Menos de 3 marcas elegíveis nesta data'
    : metrics.shortage ? `Menos de 3 marcas elegíveis a partir de ${br(metrics.shortage)}` : null;
  return <>
    <dl className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs">
      <div>
        <dt className="text-[11px] text-slate-600">Ofertas vigentes</dt>
        <dd className="font-bold tabular-nums text-slate-900">{metrics.valid} de {metrics.catalog}</dd>
        <dd className="text-[11px] text-slate-600">{metrics.brands} {metrics.brands === 1 ? 'marca' : 'marcas'}</dd>
      </div>
      <div>
        <dt className="text-[11px] text-slate-600">Próximo vencimento</dt>
        <dd className="font-bold tabular-nums text-slate-900">{metrics.expiry ? shortDate(metrics.expiry) : 'Sem data prevista'}</dd>
        {metrics.expiry && <dd className="text-[11px] text-slate-600">{metrics.expiryCount} {metrics.expiryCount === 1 ? 'oferta' : 'ofertas'}</dd>}
      </div>
    </dl>
    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] text-slate-600">
      {metrics.repeatComparable
        ? <details><summary className="cursor-pointer font-semibold">{metrics.repeated.length} de {totalPrimary} marcas da rodada anterior</summary>
            {metrics.repeated.length > 0
              ? <ul className="mt-1 space-y-0.5">{metrics.repeated.map(item => <li key={item.brand}>{item.brand} · {item.sameOffer ? 'mesma oferta' : 'outra oferta'}</li>)}</ul>
              : <p className="mt-1">Todas as marcas mudaram.</p>}
          </details>
        : <span>Sem comparação anterior</span>}
      {repeat
        ? <button type="button" onClick={() => onSelectDate(repeat.date)} className="font-semibold text-cyan-800 hover:underline" title={br(repeat.date)}>
            Trio volta em {repeat.rounds} {repeat.rounds === 1 ? 'rodada' : 'rodadas'} · {shortDate(repeat.date)}
          </button>
        : metrics.hasTrio && <span>Sem repetição do trio na previsão</span>}
    </div>
    {risk && <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] font-medium text-amber-950">
      <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />{risk}
    </p>}
  </>;
}

function OfferRow({ position, offer, onOpen, nextRound }: { offer?: Row; position: Position; onOpen: (id: string) => void; nextRound?: string }) {
  const expiry = isoDate(offer?.FIM);
  const expiresBeforeNext = Boolean(expiry && nextRound && expiry >= position.dtRodada && expiry < nextRound);
  return <li>
    <button type="button" onClick={() => onOpen(position.ofertaId)} className="group flex w-full items-center gap-2 rounded-md py-2 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-cyan-700">
      <span className="grid size-5 shrink-0 place-items-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-700">{position.posicao}</span>
      {offer?.LOGO && <img src={offer.LOGO} alt="" loading="lazy" className="size-7 shrink-0 rounded border border-slate-100 bg-white object-contain" />}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-xs font-bold text-slate-900">{offer?.MARCA || position.ofertaId}</span>
        {offer && <span className="block text-[11px] text-slate-600">{benefit(offer)}{expiry ? ` · até ${br(expiry).slice(0, 5)}` : ''}</span>}
        {expiresBeforeNext && <span className="block text-[11px] font-semibold text-amber-900">Vence antes da próxima rodada</span>}
      </span>
      <ChevronRight size={13} aria-hidden="true" className="shrink-0 text-slate-400 group-hover:text-cyan-800" />
    </button>
  </li>;
}
