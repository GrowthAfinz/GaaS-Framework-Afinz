import { supabase } from '../../services/supabaseClient';

export const PLURIX_CHANNELS = ['E-mail', 'SMS', 'WhatsApp'] as const;
const black = 'Black Friday';
const catalog = [
  { activity: 'plu_car_vis_rnt_wpp_atv_avenida_pontual', network: 'Avenida', campaign: black, channel: 'WhatsApp' },
  { activity: 'plu_car_vis_rnt_wpp_atv_boa_pontual', network: 'Boa', campaign: black, channel: 'WhatsApp' },
  { activity: 'plu_car_vis_rnt_wpp_atv_parana_pontual', network: 'Paraná', campaign: black, channel: 'WhatsApp' },
  { activity: 'plu_car_vis_rnt_sms_atv_domolivio_pontual', network: 'Dom Olívio', campaign: black, channel: 'SMS' },
  { activity: 'plu_car_plx_rnt_sms_atv_pooldeofertas_diario', network: 'Amigão', campaign: black, channel: 'SMS' },
  { activity: 'EMAIL OFERTAS DA SEMANA - Manual Plurix', network: 'Plurix', campaign: 'Ofertas da Semana', channel: 'E-mail' },
] as const;

export const NETWORKS = [...new Set(catalog.map((row) => row.network))];
export const CAMPAIGNS = [...new Set(catalog.map((row) => row.campaign))];

export const COUNTS = ['sent', 'delivered', 'reads', 'opens', 'clicks', 'entries'] as const;
export type Count = typeof COUNTS[number];
export type Counts = Record<Count, number | null>;
type Fact = Counts & { activity: string; measured_on: string };
export type PlurixRow = Counts & { activity: string; date: string | null; network: string; campaign: string; channel: string };

export function sumCounts(rows: Counts[]): Counts {
  const totals: Counts = { sent: null, delivered: null, reads: null, opens: null, clicks: null, entries: null };
  for (const row of rows) {
    for (const key of COUNTS) {
      const value = row[key];
      if (value !== null) totals[key] = (totals[key] ?? 0) + value;
    }
  }
  return totals;
}

export async function fetchPlurixPool() {
  const facts: Fact[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('offer_pool_daily')
      .select('activity, measured_on, sent, delivered, reads, opens, clicks, entries')
      .eq('partner', 'plurix')
      .order('measured_on').order('activity')
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const page = data as Fact[];
    facts.push(...page);
    if (page.length < pageSize) break;
  }
  const rows: PlurixRow[] = catalog.flatMap((item): PlurixRow[] => {
    const matches = facts.filter((fact) => fact.activity === item.activity);
    return matches.length
      ? matches.map(({ measured_on, ...fact }) => ({ ...item, ...fact, date: measured_on }))
      : [{ ...item, ...sumCounts([]), date: null }];
  });
  return rows;
}
