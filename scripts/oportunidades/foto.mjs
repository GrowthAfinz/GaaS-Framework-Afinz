/** Transforma a leitura do banco na foto que o detector entende. Função pura, para poder testar. */
import { mapStates } from './detector.mjs';

/** Feriados nacionais (e Carnaval), para contar dias úteis. Acrescentar o ano seguinte em dezembro. */
export const HOLIDAYS = ['2026-12-25', '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-26', '2027-04-21', '2027-05-01', '2027-05-27', '2027-09-07', '2027-10-12', '2027-11-02', '2027-11-15', '2027-11-20', '2027-12-25'];

/** `versions` liga versões do mesmo ativo: { id, atual, proxima?, confirmada?, anteriores? }. Sem ligação, cada linha é um ativo. */
export function buildSnapshot(read, versions, app) {
  if (read.today.slice(0, 4) > HOLIDAYS.at(-1).slice(0, 4)) throw new Error('Atualize a lista de feriados.');
  const linked = new Set(versions.flatMap(v => [v.atual, v.proxima, ...(v.anteriores || [])].filter(Boolean)));
  const proof = new Map();
  for (const c of read.confirmations || []) { const id = decodeURIComponent(c.entity); if (!proof.has(id)) proof.set(id, []); proof.get(id).push(c); }
  const rows = (read.bases || []).map(r => ({ ...r, updated_at: read.today, closures: proof.get(r.id) || [] }));
  const byId = new Map(rows.map(r => [r.id, r]));
  const assets = [
    ...versions.map(v => ({ id: v.id, name: byId.get(v.atual)?.name || v.id, front_key: 'aq', current: v.atual, next: v.proxima || null, confirmed: v.confirmada === true, previous: v.anteriores || [] })),
    ...rows.filter(r => !linked.has(r.id)).map(r => ({ id: r.id.replace(/[^A-Za-z0-9_.-]/g, '_').slice(-80), name: r.name || 'Base sem nome', front_key: 'aq', current: r.id, next: null })),
  ];
  const group = read.open_group || [], seen = new Map((read.dispatches || []).map(d => [d.bu + '|' + d.name, { name: d.name, bu: d.bu, recent_records: Number(d.n) }]));
  // Jornada do card aberto que parou de disparar continua na foto, com zero.
  for (const id of group) if (!seen.has(id)) { const cut = id.indexOf('|'); seen.set(id, { bu: id.slice(0, cut), name: id.slice(cut + 1), recent_records: 0 }); }
  const journeys = mapStates({ journeys: [...seen.values()], links: read.links || [], rules: read.rules || [], cards: read.cards || [] }, app);
  return {
    source_ok: true, snapshot_id: 'gaas-' + new Date(read.at).toISOString(), snapshot_at: new Date(read.at).toISOString(), business_cutoff: read.cut, today: read.today, window_start: read.window_start,
    front_key: 'aq', holidays: HOLIDAYS, open_group: group, rows, assets, journeys, expected: { 'base.renovacao': assets.length, 'mapa.jornada_sem_campanha': journeys.length },
  };
}
