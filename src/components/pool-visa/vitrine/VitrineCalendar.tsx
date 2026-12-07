import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { CalendarSummary } from '../../launch-planner/CalendarSummary';
import './VitrineCalendar.css';
import { buildVitrineCalendar } from './calendarModel';
import { DATA, GROUP_LABEL, GROUPS, LATEST, benefit, br, isoDate, latestBriefing, toPositions, today, type Position } from './model';

const latestPositions = DATA.positions[DATA.positions.length - 1];
const label = { recorded: 'Registrada no SFMC', forecast: 'Prevista' } as const;
const colors = {
  MODA: 'border-t-violet-400',
  SAUDE_BELEZA: 'border-t-rose-400',
  FAMILIA_PRESENTES: 'border-t-amber-400',
  GENERICO: 'border-t-cyan-500',
};

export function VitrineCalendar({ onOpen }: { onOpen: (id: string) => void }) {
  const rounds = useMemo(() => buildVitrineCalendar(toPositions(latestPositions), latestBriefing.rows, today), []);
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
              return <article key={group} className={`min-w-0 rounded-xl border border-t-2 border-slate-200 px-3 pb-2 pt-3 ${colors[group]}`}>
                <h4 className="text-sm font-bold text-slate-900">{GROUP_LABEL[group]}</h4>
                <ol className="mt-1 divide-y divide-slate-100">
                  {primary.map(position => <OfferRow key={position.ofertaId} position={position} onOpen={onOpen} />)}
                </ol>
                {primary.length < 3 && <p className="py-2 text-xs font-medium text-amber-900">{primary.length ? 'Seleção com menos de três ofertas' : 'Sem ofertas elegíveis na fonte'}</p>}
                {reserves.length > 0 && <details className="mt-1 border-t border-slate-100 pt-2">
                  <summary className="cursor-pointer text-xs font-medium text-slate-600">Reservas ({reserves.length})</summary>
                  <ol className="divide-y divide-slate-100">{reserves.map(position => <OfferRow key={position.ofertaId} position={position} onOpen={onOpen} />)}</ol>
                </details>}
              </article>;
            })}
          </div>}
          {selected?.status === 'forecast' && <p className="mt-3 text-xs text-slate-600">A previsão aplica a regra de rotação da Q8 ao briefing de {br(latestBriefing.fileDate)} e considera o histórico do Pool e as rodadas previstas anteriores.</p>}
        </div>
      </div>
    </section>
  );
}

function OfferRow({ position, onOpen }: { position: Position; onOpen: (id: string) => void }) {
  const offer = LATEST.get(position.ofertaId);
  const expiry = isoDate(offer?.FIM);
  return <li>
    <button type="button" onClick={() => onOpen(position.ofertaId)} className="group flex w-full items-center gap-2 rounded-md py-2 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-cyan-700">
      <span className="grid size-5 shrink-0 place-items-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-700">{position.posicao}</span>
      {offer?.LOGO && <img src={offer.LOGO} alt="" loading="lazy" className="size-7 shrink-0 rounded border border-slate-100 bg-white object-contain" />}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-xs font-bold text-slate-900">{offer?.MARCA || position.ofertaId}</span>
        {offer && <span className="block text-[11px] text-slate-600">{benefit(offer)}{expiry ? ` · até ${br(expiry).slice(0, 5)}` : ''}</span>}
      </span>
      <ChevronRight size={13} aria-hidden="true" className="shrink-0 text-slate-400 group-hover:text-cyan-800" />
    </button>
  </li>;
}
