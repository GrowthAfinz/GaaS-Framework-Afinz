import { supabase } from "../../services/supabaseClient";
import { toCrmDispatchRow, type CrmDispatchRow } from "./insuranceCrmModel";

export interface CrmRuleSet {
  ruleVersion: string;
  createdAt: string;
  sources: { file: string; sha256_prefix: string; use: string }[];
  journeys: { journey: string; kind: string; product: string | null; group: string }[];
  activities: { journey: string; activity: string; product: string; channel: string }[];
  prefixes: { prefix: string; product: string | null; group: string; origin: string }[];
}

export interface CrmLoad {
  rows: CrmDispatchRow[];
  rules: CrmRuleSet | null;
  fetchedAt: string;
}

const COLUMNS =
  "id,rule_version,status,criterio,product,product_group,journey,activity_name,channel,bu,dispatched_at,dispatch_date,base_sent,base_delivered,opens,clicks,channel_unit_cost,channel_cost,updated_at";

/** Leitura somente: CRM de Seguros já classificado pela view (uma linha por ID da fonte). */
export async function fetchInsuranceCrm(): Promise<CrmLoad> {
  // A view é recalculada a cada página; ler as páginas em paralelo corta o tempo de abertura.
  const pageSize = 1000;
  const head = await supabase.from("insurance_crm_dispatches").select("id", { count: "exact", head: true });
  if (head.error) throw new Error(`Não foi possível ler o CRM de Seguros: ${head.error.message}`);
  const pages = Math.max(1, Math.ceil((head.count ?? 0) / pageSize) + 1);
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      supabase
        .from("insurance_crm_dispatches")
        .select(COLUMNS)
        .order("id", { ascending: true })
        .range(i * pageSize, (i + 1) * pageSize - 1),
    ),
  );
  const raws: Record<string, unknown>[] = [];
  for (const { data, error } of results) {
    if (error) throw new Error(`Não foi possível ler o CRM de Seguros: ${error.message}`);
    raws.push(...((data ?? []) as unknown as Record<string, unknown>[]));
  }
  const ids = new Set<string>();
  for (const r of raws) {
    const id = String(r.id);
    if (ids.has(id)) throw new Error(`O vínculo devolveu o ID ${id} mais de uma vez. Nada foi agregado.`);
    ids.add(id);
  }
  return { rows: raws.map(toCrmDispatchRow), rules: await fetchRules(), fetchedAt: new Date().toISOString() };
}

async function fetchRules(): Promise<CrmRuleSet | null> {
  const set = await supabase
    .from("insurance_crm_rule_sets")
    .select("rule_version,created_at,sources")
    .eq("active", true)
    .maybeSingle();
  if (set.error) throw new Error(`Não foi possível ler as regras de Seguros: ${set.error.message}`);
  if (!set.data) return null;
  const v = set.data.rule_version as string;
  const [j, a, p] = await Promise.all([
    supabase.from("insurance_crm_journey_rules").select("journey_display,kind,product,product_group").eq("rule_version", v).order("journey_key"),
    supabase.from("insurance_crm_activity_rules").select("journey_display,activity_display,product,channel_ref").eq("rule_version", v).order("activity_key"),
    supabase.from("insurance_crm_prefix_rules").select("prefix_display,product,product_group,origin").eq("rule_version", v).order("prefix_key"),
  ]);
  for (const r of [j, a, p]) if (r.error) throw new Error(`Não foi possível ler as regras de Seguros: ${r.error.message}`);
  return {
    ruleVersion: v,
    createdAt: String(set.data.created_at),
    sources: (set.data.sources ?? []) as CrmRuleSet["sources"],
    journeys: (j.data ?? []).map((r) => ({ journey: r.journey_display, kind: r.kind, product: r.product, group: r.product_group })),
    activities: (a.data ?? []).map((r) => ({ journey: r.journey_display, activity: r.activity_display, product: r.product, channel: r.channel_ref })),
    prefixes: (p.data ?? []).map((r) => ({ prefix: r.prefix_display, product: r.product, group: r.product_group, origin: r.origin })),
  };
}
