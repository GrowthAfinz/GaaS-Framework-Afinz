import { useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownUp, CalendarRange, ChevronDown, ChevronRight, List, Sun, X } from 'lucide-react';
import { anchorOf, MultiFilter, Popover, tint, type Anchor } from './DailyPopovers';
import { brDate, dailyTopicColor, fmtInt, MONTHS, weekday, WEEKDAYS } from './dailyModel';
import { DISPATCH_SCOPES, type DailyDispatch } from './dailyDispatchesService';
import {
  DISPATCH_FILTERS, MAIN_DISPATCH_FILTERS, MORE_DISPATCH_FILTERS, sourceSum,
  type DailyDispatchState, type DispatchCampaign, type DispatchFacet,
} from './dailyDispatchesModel';

const output = (value: number | null) => value == null ? 'Sem dado' : fmtInt(value);
const journeyCount = (n: number) => fmtInt(n) + (n === 1 ? ' jornada' : ' jornadas');
const mapLink = (row: DailyDispatch) => '?' + new URLSearchParams({
  view: 'operacao', section: 'structure', estrutura: 'map', journey: row.journey || row.activity,
}).toString();
const days = [
  { id: 'today', label: 'Hoje', Icon: Sun },
  { id: 'week', label: 'Esta semana', Icon: CalendarRange },
  { id: 'all', label: 'Tudo', Icon: List },
] as const;

function CampaignDispatches({ campaign, selected }: { campaign: DispatchCampaign; selected: boolean }) {
  return <details className="dv-dispatch-branch" open={selected || undefined}>
    <summary><span className="dv-tag" style={tint(campaign.color, 13)}>{campaign.label}</span>
      <span>{fmtInt(campaign.activityCount)} {campaign.activityCount === 1 ? 'activity' : 'activities'}
        {campaign.optOutCount > 0 && ' · ' + fmtInt(campaign.optOutCount) + ' opt-out'}
        {' · ' + journeyCount(campaign.journeys.size)}</span></summary>
    {[...campaign.journeys.values()].map(journey => {
      const row = journey.rows[0];
      const activities = journey.rows.filter(activity => activity.kind !== 'Resposta de opt-out');
      const optOuts = journey.rows.filter(activity => activity.kind === 'Resposta de opt-out');
      const channels = [...new Set(activities.map(activity => activity.channel))];
      const base = sourceSum(journey.rows, 'base');
      const result = sourceSum(journey.rows, row.scope === 'aquisicao' ? 'cards' : 'clicks');
      return <details className="dv-dispatch-branch dv-dispatch-journey" key={journey.key}>
        <summary><strong>{journey.label}</strong><span>{channels.length ? channels.join(' / ') : 'Só opt-out'}</span></summary>
        <div className="dv-dispatch-meta">
          <span>{DISPATCH_SCOPES[row.scope].label}</span>
          <span>Base acionável {output(base.value)}{base.partial ? ' · parcial' : ''}</span>
          <span>{row.scope === 'aquisicao' ? 'Cartões gerados' : 'Cliques'} {output(result.value)}{result.partial ? ' · parcial' : ''}</span>
          {(row.journey || row.activity) && <a className="dv-link" href={mapLink(row)}>Abrir no Mapeamento SFMC</a>}
        </div>
        {activities.map(activity => <DispatchActivity key={activity.id} activity={activity} />)}
        {optOuts.length > 0 && <details className="dv-dispatch-branch">
          <summary>Respostas de opt-out <span>{fmtInt(optOuts.length)}</span></summary>
          {optOuts.map(activity => <DispatchActivity key={activity.id} activity={activity} />)}
        </details>}
      </details>;
    })}
  </details>;
}

function DispatchActivity({ activity }: { activity: DailyDispatch }) {
  const fields = [
    activity.bu, activity.partner, activity.segment, activity.subgroup,
    activity.offer && 'Oferta ' + activity.offer, activity.promo && 'Promocional ' + activity.promo,
    activity.order && 'Ordem ' + activity.order, activity.vintage && 'Safra ' + activity.vintage, activity.time, activity.status,
    activity.kind === 'Resposta de opt-out' ? activity.kind : '',
  ].filter(Boolean);
  return <div className="dv-row dv-dispatch-activity">
    <div className="body">
      <strong>{activity.activity || 'Activity sem nome'}</strong>
      <div className="dv-dispatch-meta">
        <span className="dv-tag">{activity.channel}</span><span>Base acionável {output(activity.base)}</span>
        {activity.scope === 'aquisicao'
          ? <span>Cartões {output(activity.cards)} · Propostas {output(activity.proposals)} · Aprovados {output(activity.approved)}</span>
          : <span>Cliques {output(activity.clicks)} · Aberturas {output(activity.opened)}</span>}
      </div>
      {fields.length > 0 && <div className="dv-dispatch-meta">{fields.join(' · ')}</div>}
      <div className="dv-dispatch-meta">{activity.templateId ? 'Template ID ' + activity.templateId :
        activity.templateId === null ? 'Template ID não preenchido' : 'Template ID indisponível na origem'} · ID {activity.id}</div>
    </div>
  </div>;
}

export function DailyDispatchEntries({ dispatch, today, expansion }: { dispatch: DailyDispatchState; today: string; expansion: { open: boolean; revision: number } }) {
  const [pop, setPop] = useState<{ key: DispatchFacet; anchor: Anchor } | null>(null);
  const [extra, setExtra] = useState(false);
  const [recent, setRecent] = useState(true);
  const [open, setOpen] = useState<Record<string, { revision: number; value: boolean }>>({});
  const entries = [...dispatch.days.values()].filter(day => !dispatch.chosenDay || day.day === dispatch.chosenDay)
    .sort((a, b) => recent ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day));
  const active = DISPATCH_FILTERS.flatMap(([key, label]) => (dispatch.filters.criteria[key] || []).map(value => ({
    key, value, label: label + ': ' + (dispatch.options.get(key)?.get(value) || 'Sem registros'),
  })));
  const trigger = (key: DispatchFacet, label: string) => {
    const count = dispatch.filters.criteria[key]?.length ?? 0;
    return <button type="button" className={'dv-fp' + (count ? ' on' : '')} key={key} aria-expanded={pop?.key === key}
      onClick={(event: MouseEvent<HTMLButtonElement>) => setPop({ key, anchor: anchorOf(event.currentTarget) })}>
      {label}{count > 0 && <b>{count}</b>}<ChevronDown />
    </button>;
  };
  const popKey = pop?.key;
  const extraLabel = MORE_DISPATCH_FILTERS.some(([key]) => dispatch.filters.criteria[key]?.length);
  return <>
    <div className="dv-tools">
      <div className="dv-seg" role="group" aria-label="Período dos disparos">
        {days.map(({ id, label, Icon }) => <button key={id} className={dispatch.range === id && !dispatch.chosenDay ? 'on' : ''}
          aria-pressed={dispatch.range === id && !dispatch.chosenDay} onClick={() => dispatch.changeRange(id)}><Icon />{label}</button>)}
      </div>
      <span className="dv-tools-r">
        <button className="dv-fp" title="Inverter a ordem dos dias" onClick={() => setRecent(value => !value)}><ArrowDownUp />{recent ? 'Recentes' : 'Antigos'}</button>
        <label className="dv-fp">Frente <select aria-label="Frente dos disparos" value={dispatch.scopeChoice}
          onChange={event => dispatch.setScopeChoice(event.target.value as DailyDispatchState['scopeChoice'])}>
          <option value="global">{DISPATCH_SCOPES[dispatch.globalScope].label} (global)</option>
          <option value="all">Todas</option><option value="aquisicao">Aquisição</option><option value="rentabilizacao">Rentabilização</option>
        </select></label>
      </span>
    </div>
    <div className="dv-fbar">
      {MAIN_DISPATCH_FILTERS.map(([key, label]) => trigger(key, label))}
      <button type="button" className={'dv-fp' + (extraLabel ? ' on' : '')} aria-expanded={extra} onClick={() => setExtra(value => !value)}>Mais filtros<ChevronDown /></button>
    </div>
    {extra && <div className="dv-fbar">{MORE_DISPATCH_FILTERS.map(([key, label]) => trigger(key, label))}</div>}
    {(active.length > 0 || dispatch.chosenDay || dispatch.filters.search.trim()) && <div className="dv-active">
      {dispatch.chosenDay && <button className="dv-fp on" onClick={() => dispatch.changeRange('all')}>{brDate(dispatch.chosenDay)} · Voltar ao mês<X /></button>}
      {active.map(({ key, value, label }) => <button className="dv-fp on" key={key + value} onClick={() => dispatch.setFacet(key, (dispatch.filters.criteria[key] ?? []).filter(item => item !== value))}>{label}<X /></button>)}
      {dispatch.filters.search.trim() && <span className="dv-fp on">Busca: {dispatch.filters.search.trim()}</span>}
      {(active.length > 0 || dispatch.filters.search.trim()) && <button className="dv-link" onClick={dispatch.clearFilters}>Limpar filtros</button>}
    </div>}
    <div className="dv-list" data-wheel-own aria-label="Registros de disparos">
      <div className="dv-mh"><b>{MONTHS[Number(dispatch.start.slice(5, 7)) - 1]} {dispatch.start.slice(0, 4)}</b>
        {!dispatch.loading && !dispatch.error && <span>{fmtInt(entries.reduce((sum, day) => sum + day.rows.length, 0))} registros</span>}</div>
      {dispatch.loading && <div className="dv-foot" role="status">Carregando disparos…</div>}
      {(dispatch.error || dispatch.failures.length > 0) && <div className="dv-foot" role="alert">
        {dispatch.failures.length ? 'Fonte indisponível: ' + dispatch.failures.map(scope => DISPATCH_SCOPES[scope].label).join(', ') : 'A consulta de disparos falhou.'}
        {' '}<button className="dv-link" onClick={dispatch.retry}>Tentar de novo</button></div>}
      {!dispatch.loading && !dispatch.error && dispatch.mappingIncomplete && <div className="dv-foot">Mapeamento incompleto. Jornadas sem vínculo aparecem em A classificar.</div>}
      {!dispatch.loading && !dispatch.error && dispatch.scopeLabels.length > 0 && <div className="dv-foot">Este mês tem cobertura histórica parcial.</div>}
      {!dispatch.loading && !dispatch.error && entries.length === 0 && <div className="dv-foot">Nenhum disparo disponível neste recorte.</div>}
      {entries.map(day => {
        const expanded = dispatch.chosenDay === day.day || (open[day.day]?.revision === expansion.revision ? open[day.day].value : expansion.open);
        const campaigns = [...day.campaigns.values()];
        return <div key={day.day}>
          <button className="dv-gh dv-dispatch-day" type="button" aria-expanded={expanded} onClick={() => {
            if (dispatch.chosenDay === day.day) dispatch.changeRange('all');
            setOpen(current => ({ ...current, [day.day]: { revision: expansion.revision, value: !expanded } }));
          }}>
            {expanded ? <ChevronDown /> : <ChevronRight />}
            <span className={'t' + (day.day === today ? ' today' : '')}>{WEEKDAYS[weekday(day.day)]}, {brDate(day.day)}</span>
            {!expanded && <span className="chips">{campaigns.slice(0, 4).map(c => <span key={c.key} className="dv-tag" style={tint(c.color, 13)}>{c.label} · {fmtInt(c.activityCount)}</span>)}
              {campaigns.length > 4 && <span className="m">+{campaigns.length - 4} campanhas</span>}</span>}
            {expanded && <span className="m">{campaigns.length} {campaigns.length === 1 ? 'campanha ou grupo' : 'campanhas e grupos'}</span>}
          </button>
          {expanded && campaigns.map(c => <CampaignDispatches key={c.key} campaign={c} selected={dispatch.chosenCampaign === c.key} />)}
        </div>;
      })}
    </div>
    {pop && popKey && createPortal(<Popover anchor={pop.anchor} onClose={() => setPop(null)}>
      <MultiFilter label={DISPATCH_FILTERS.find(([key]) => key === popKey)?.[1] || ''} selected={dispatch.filters.criteria[popKey] ?? []}
        options={[...(dispatch.options.get(popKey) ?? [])].map(([key, label]) => ({ key, label, color: popKey === 'campaignId' && !key.startsWith('__') ? dailyTopicColor(key) : '#64748b' }))
          .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true }))}
        onClear={() => dispatch.setFacet(popKey, [])} onToggle={value => {
          const values = dispatch.filters.criteria[popKey] ?? [];
          dispatch.setFacet(popKey, values.includes(value) ? values.filter(item => item !== value) : [...values, value]);
        }} />
    </Popover>, document.body)}
  </>;
}
