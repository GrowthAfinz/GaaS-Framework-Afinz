import type { CSSProperties, ReactNode } from "react";
import { fmtBRL, fmtN, fmtPct } from "../relatorio/reportFormatters";
import type { FunnelRow } from "./insuranceFunnelModel";

// Mesma linguagem visual da AggregateTable de Relatórios | Aquisição.
const HIGHLIGHT_BORDER = "#7CD7DD";
const HIGHLIGHT_BG = "#F4FBFC";
const HIGHLIGHT_HEADER = "#DFF7F8";
const HIGHLIGHT_TOTAL = "#C8F1F4";

export const WAITING_IN = "aguardando IN";

type Cell = { text: ReactNode; csv: string; muted?: boolean };
interface Col { key: string; label: string; highlight?: boolean; value: (r: FunnelRow) => Cell }

const num = (v: number | null): Cell => ({ text: v == null ? "—" : fmtN(v), csv: v == null ? "" : String(v) });
const brl = (v: number | null): Cell => ({ text: v == null ? "—" : fmtBRL(v), csv: v == null ? "" : v.toFixed(2) });
const pct = (a: number | null, b: number | null): Cell =>
  a == null || !b ? { text: "—", csv: "" } : { text: fmtPct(a / b), csv: (a / b).toFixed(4) };
const waiting = (has: boolean): Cell => (has ? { text: WAITING_IN, csv: WAITING_IN, muted: true } : { text: "—", csv: "" });

export function funnelColumns(contractsOk: boolean): Col[] {
  const contracts = (r: FunnelRow): Cell => (contractsOk ? num(r.contracts) : waiting(r.forms != null || r.contracts != null));
  return [
    { key: "sent", label: "Base enviada", value: (r) => num(r.sent) },
    { key: "delivered", label: "Base entregue", value: (r) => num(r.delivered) },
    { key: "deliveryRate", label: "% Entrega", value: (r) => pct(r.delivered, r.sent) },
    {
      key: "sessions", label: "Sessões LP", highlight: true,
      value: (r) => ({
        text: r.sessions == null ? "—" : (<>{fmtN(r.sessions)}{r.sessionsPartial && <span className="ml-1 text-[10px] font-medium text-slate-400">parcial</span>}</>),
        csv: r.sessions == null ? "" : String(r.sessions) + (r.sessionsPartial ? " (parcial)" : ""),
      }),
    },
    { key: "forms", label: "Preenchimentos", highlight: true, value: (r) => num(r.forms) },
    { key: "formRate", label: "% Preench.", highlight: true, value: (r) => pct(r.forms, r.sessions) },
    { key: "contracts", label: "Contratações", highlight: true, value: contracts },
    { key: "contractRate", label: "% Contratação", highlight: true, value: (r) => (contractsOk ? pct(r.contracts, r.forms) : waiting(r.forms != null)) },
    { key: "crmCost", label: "Custo CRM", value: (r) => brl(r.crmCost) },
    { key: "media", label: "Mídia", value: (r) => brl(r.media) },
    { key: "cost", label: "Custo Total", value: (r) => brl(r.crmCost == null && r.media == null ? null : (r.crmCost ?? 0) + (r.media ?? 0)) },
    {
      key: "cpc", label: "Custo / Contratação",
      value: (r) => {
        if (r.crmCost == null && r.media == null) return { text: "—", csv: "" };
        if (!contractsOk) return waiting(true);
        return r.contracts ? brl(((r.crmCost ?? 0) + (r.media ?? 0)) / r.contracts) : { text: "—", csv: "" };
      },
    },
  ];
}

function highlightStyle(cols: Col[], col: Col, total: boolean): CSSProperties | undefined {
  if (!col.highlight) return undefined;
  const hl = cols.filter((c) => c.highlight);
  const i = hl.indexOf(col);
  return {
    background: total ? HIGHLIGHT_TOTAL : HIGHLIGHT_BG,
    borderLeft: i === 0 ? `2px solid ${HIGHLIGHT_BORDER}` : `1px solid ${HIGHLIGHT_BORDER}`,
    borderRight: i === hl.length - 1 ? `2px solid ${HIGHLIGHT_BORDER}` : undefined,
  };
}

export type RowColor = { bg: string; border: string };

export function InsuranceFunnelTable({
  firstLabel, rows, total, columns, rowColor, onRowClick,
}: {
  firstLabel: string;
  rows: FunnelRow[];
  total: FunnelRow;
  columns: Col[];
  rowColor?: (r: FunnelRow) => RowColor | undefined;
  onRowClick?: (r: FunnelRow) => void;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-b-xl shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr style={{ background: "#1E293B" }} className="text-white">
              <th className="text-left px-4 py-3 font-semibold whitespace-nowrap min-w-[160px]">{firstLabel}</th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={`text-right px-3 py-3 whitespace-nowrap ${c.highlight ? "font-bold text-slate-900" : "font-semibold"}`}
                  style={c.highlight ? { ...highlightStyle(columns, c, false), background: HIGHLIGHT_HEADER } : undefined}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const color = rowColor?.(r);
              return (
                <tr
                  key={r.key}
                  onClick={onRowClick ? () => onRowClick(r) : undefined}
                  title={onRowClick ? "Aplicar no filtro" : undefined}
                  className={`border-t border-slate-100 hover:brightness-95 transition-all ${onRowClick ? "cursor-pointer" : ""}`}
                  style={{ background: color?.bg ?? (i % 2 ? "#F8FAFC" : "#FFFFFF") }}
                >
                  <td className="px-4 py-2.5 font-semibold text-slate-700 whitespace-nowrap" style={color ? { borderLeft: `4px solid ${color.border}` } : undefined}>
                    {r.label}
                  </td>
                  {columns.map((c) => {
                    const v = c.value(r);
                    return (
                      <td
                        key={c.key}
                        className={`text-right whitespace-nowrap tabular-nums ${c.highlight ? "px-3 py-2.5 font-semibold text-slate-800" : "px-4 py-3 text-slate-600"} ${v.muted ? "!font-medium italic !text-slate-400" : ""}`}
                        style={highlightStyle(columns, c, false)}
                      >
                        {v.text}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="border-t-2 border-amber-300" style={{ background: "#FFFBCC" }}>
              <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap border-l-4 border-amber-400">Total Geral</td>
              {columns.map((c) => (
                <td key={c.key} className={`text-right whitespace-nowrap tabular-nums font-bold text-slate-900 ${c.highlight ? "px-3 py-2.5" : "px-4 py-2.5"}`} style={highlightStyle(columns, c, true)}>
                  {c.value(total).text}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function funnelCsv(name: string, firstLabel: string, rows: FunnelRow[], total: FunnelRow, columns: Col[]) {
  const lines = [[firstLabel, ...columns.map((c) => c.label)], ...[...rows, total].map((r) => [r.label, ...columns.map((c) => c.value(r).csv)])]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + lines], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
