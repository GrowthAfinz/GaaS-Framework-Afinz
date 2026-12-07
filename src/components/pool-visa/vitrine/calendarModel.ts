import { addDays, format, getDay, parseISO } from 'date-fns';
import { GROUPS, filled, isoDate, isTrue, type Position, type Row } from './model';

const THEME = 'Shopping_Afinz';
const HISTORICAL_THEME = 'BF26_V1';
const isShoppingTheme = (theme: string) => theme.trim().toUpperCase() === THEME.toUpperCase();
const FORECAST_DAYS = 84;
type Group = typeof GROUPS[number];
export type CalendarRound = {
  positions: Position[];
  status: 'recorded' | 'forecast';
  themeReady: boolean;
};

function validOn(row: Row, date: string) {
  return isTrue(row.ATIVA) && (row.INICIO ? !!isoDate(row.INICIO) && isoDate(row.INICIO) <= date : true)
    && (row.FIM ? !!isoDate(row.FIM) && isoDate(row.FIM) >= date : true);
}

export function buildVitrineCalendar(history: Position[], briefing: Row[], today: string) {
  const rounds = new Map<string, CalendarRound>();
  const lastAppearance = new Map<string, string>();
  const offers = briefing.filter(row => row.TIPO === 'OFERTA' && [row.MARCA, row.FOTO, row.VALOR, row.LINK].every(filled));
  const themes = briefing.filter(row => row.TIPO === 'TEMA' && isShoppingTheme(row.VERSAO ?? ''));
  const register = (positions: Position[], date: string) => {
    for (const p of positions) {
      if (p.posicao > 3) continue;
      const key = p.grupo + ':' + p.ofertaId;
      if ((lastAppearance.get(key) ?? '') < date) lastAppearance.set(key, date);
    }
  };

  for (const p of history) {
    if (!p.dtRodada || (!isShoppingTheme(p.versaoTema ?? '') && p.versaoTema !== HISTORICAL_THEME) || p.celula !== 'TODAS' || !isTrue(p.ativa) || p.posicao < 1 || p.posicao > 6) continue;
    const round = rounds.get(p.dtRodada) ?? { positions: [], status: 'recorded', themeReady: true };
    round.positions.push(p);
    rounds.set(p.dtRodada, round);
    if (p.dtRodada < today) register([p], p.dtRodada);
  }

  const start = parseISO(today);
  for (let offset = 0; offset < FORECAST_DAYS; offset++) {
    const day = addDays(start, offset);
    const date = format(day, 'yyyy-MM-dd');
    const recorded = rounds.get(date);
    if (recorded) {
      register(recorded.positions, date);
      continue;
    }
    if (getDay(day) !== 1 && getDay(day) !== 5) continue;
    const eligible = offers.filter(row => validOn(row, date));
    const positions = GROUPS.flatMap(group => rankGroup(group, eligible, lastAppearance, date));
    rounds.set(date, { positions, status: 'forecast', themeReady: themes.filter(row => validOn(row, date)).length === 1 });
    // Project later rounds assuming the current plan is executed, even if the theme needs renewal.
    register(positions, date);
  }
  return rounds;
}

// Mirrors the selection in Q_VDV_08_POOL from POOL VISA AUTOMATIONS-v2.
function rankGroup(group: Group, offers: Row[], lastAppearance: Map<string, string>, date: string): Position[] {
  const brands = new Map<string, Row>();
  const compare = (a: Row, b: Row) =>
    (lastAppearance.get(group + ':' + a.ID) ?? '').localeCompare(lastAppearance.get(group + ':' + b.ID) ?? '')
    || (isoDate(a.FIM) || '2099-12-31').localeCompare(isoDate(b.FIM) || '2099-12-31')
    || a.ID.localeCompare(b.ID, 'en', { sensitivity: 'base' });

  const ranked = offers.filter(row => group === 'GENERICO' || row.GRUPO === group).sort(compare);
  for (const row of ranked) {
    const brand = row.MARCA.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!brands.has(brand)) brands.set(brand, row);
  }
  const versao = THEME + '_' + date.replace(/-/g, '');
  return [...brands.values()].slice(0, 6).map((row, index) => ({
    versao, grupo: group, celula: 'TODAS', posicao: index + 1, ofertaId: row.ID,
    ativa: 'True', motivo: group === 'GENERICO' ? 'COMPLETAR' : 'GRUPO',
    dtRodada: date, versaoTema: THEME,
  }));
}
