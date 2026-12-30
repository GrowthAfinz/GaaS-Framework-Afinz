import React, { useState } from 'react';
import { GROUP_LABEL, benefit, br, daysUntil, isoDate, toPositions, versionDate, versionsOf, type Snapshot, type Row } from './model';

export function plannedQueue(group: string, briefing: Row[]) {
  return briefing
    .filter(row => row.TIPO === 'OFERTA' && (group === 'GENERICO' || row.GRUPO === group))
    .sort((a, b) => a.MARCA.localeCompare(b.MARCA, 'pt-BR') || a.ID.localeCompare(b.ID))
    .map(row => ({ id: row.ID, brand: row.MARCA, date: isoDate(row.FIM), row }));
}

const input = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
export function Rotation({ onOpen, fixedGroup: group, reference: after, source: snapshot, clicks, coverage, briefing }: {
  onOpen: (id: string) => void;
  fixedGroup: string;
  reference: string;
  source: Snapshot;
  briefing: Row[];
  clicks: Map<string, number>;
  coverage: string;
}) {
  const versions = versionsOf(snapshot);
  const referenceIndex = versions.indexOf(after);
  const [before, setBefore] = useState(versions[Math.max(0, referenceIndex - 1)] ?? after);
  const all = toPositions(snapshot);
  const positions = (version: string, key: string) => all.filter(p => p.versao === version && p.grupo === key).sort((a,b) => a.posicao-b.posicao);
  const round = (v: string) => br(versionDate(v));
  const offerName = (id: string) => briefing.find(row => row.ID === id)?.MARCA || id;
  const selected = new Map(positions(after, group).map(p => [p.ofertaId, p.posicao]));
  const recorded = all
    .filter(p => p.grupo === group && p.dtRodada <= versionDate(after))
    .sort((a, b) => b.dtRodada.localeCompare(a.dtRodada));
  const queue = plannedQueue(group, briefing);
  const plannedIds = new Set(queue.map(({ id }) => id));
  const pastOnly = [...new Set(recorded.map(p => p.ofertaId))].filter(id => !plannedIds.has(id));

  return <div className="space-y-4">
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div><h2 className="text-lg font-bold">Fila de ofertas</h2><p className="text-xs text-slate-600">{GROUP_LABEL[group]} · {queue.length} ofertas no briefing</p></div>
        <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-800">Catálogo · posição na rodada de referência</span>
      </header>
      <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-700"><tr>{['Posição', 'Oferta', 'Validade no briefing', 'Última seleção SFMC', 'Cliques na LP'].map(label => <th scope="col" className="px-4 py-3" key={label}>{label}</th>)}</tr></thead>
        <tbody>{queue.map(({ id, brand: name, date, row }) => {
          const last = recorded.find(p => p.ofertaId === id);
          const position = selected.get(id);
          const logo = row.LOGO;
          const copy = [benefit(row), row.COMPLEMENTO].filter(Boolean).join(' ');
          const remaining = daysUntil(date);
          return <React.Fragment key={id}>
            <tr className={`border-b border-slate-100 hover:bg-slate-50 ${position && position <= 3 ? 'bg-cyan-50/30' : ''}`}>
              <td className="px-4 py-2"><span className={`inline-flex min-w-9 justify-center rounded-lg px-2 py-1 font-semibold tabular-nums ${position && position <= 3 ? 'bg-cyan-800 text-white' : 'bg-slate-100 text-slate-700'}`}>{position ? position + 'ª' : '—'}</span></td>
              <td className="px-4 py-2"><div className="flex items-center gap-3 text-left">
                {logo && <img src={logo} alt="" loading="lazy" className="h-9 w-9 rounded-lg border border-slate-100 object-contain" />}
                <span><strong className="text-slate-900">{row ? <button className="hover:underline" onClick={() => onOpen(id)}>{name}</button> : name}</strong><small className="block text-slate-600">{copy}</small></span>
              </div></td>
              <td className="px-4 py-2"><span className={remaining !== null && remaining <= 5 ? 'rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-900' : 'text-slate-600'}>{date ? br(date) : 'Sem data'}</span>
                {remaining !== null && remaining < 0 && <small className="block text-amber-900">Vencida</small>}</td>
              <td className="px-4 py-2 text-slate-700">{last ? `${br(last.dtRodada)} · ${last.posicao}ª` : '—'}
                {position !== undefined && <small className="block font-medium text-cyan-800">{position <= 3 ? 'Na seleção de referência' : 'Reserva na referência'}</small>}</td>
              <td className="px-4 py-2 font-semibold tabular-nums">{clicks.get(id) ?? '—'}</td>
            </tr>
          </React.Fragment>;
        })}</tbody>
      </table></div>
      <footer className="px-5 py-3 text-xs text-slate-600">{coverage} · cliques acumulados por oferta · — indica ausência de registro.</footer>
      {pastOnly.length > 0 && <details className="border-t border-slate-100 px-5 py-3"><summary className="cursor-pointer text-sm font-semibold">Seleções anteriores fora da fila ({pastOnly.length})</summary>
        <ul className="mt-2 divide-y divide-slate-100">{pastOnly.map(id => <li key={id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
          <button onClick={() => onOpen(id)} className="text-cyan-800">{offerName(id)}</button>
          <span>{br(recorded.find(p => p.ofertaId === id)!.dtRodada)} · {clicks.get(id) ?? '—'} cliques</span>
        </li>)}</ul>
      </details>}
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-bold">Comparação de posições</h2>
      <p className="mt-1 text-xs text-slate-600">Referência de {round(after)} · extração de {br(snapshot.fileDate)}</p>
      <div className="my-4 flex flex-wrap gap-3">
        <label className="text-xs">Comparar com <select className={input} value={before} onChange={e=>setBefore(e.target.value)}>{versions.map(v=><option key={v} value={v}>{round(v)}</option>)}</select></label>
      </div>
      <details><summary className="cursor-pointer text-sm font-bold text-cyan-800">Comparar posições entre seleções</summary><div className="mt-3">{[group].map(g=>{
        const a=positions(before,g), b=positions(after,g);
        const row=(n:number)=>{
          const left=a.find(p=>p.posicao===n), right=b.find(p=>p.posicao===n);
          const previous=right && a.find(p=>p.ofertaId===right.ofertaId);
          return <div key={n} className="grid grid-cols-3 gap-2 border-t border-slate-100 p-2 text-sm">
            <span>{n}ª posição</span>
            {left ? <button className="text-left text-cyan-800" onClick={()=>onOpen(left.ofertaId)}>{offerName(left.ofertaId)}</button> : <span>—</span>}
            {right ? <button className="text-left text-cyan-800" onClick={()=>onOpen(right.ofertaId)}>{offerName(right.ofertaId)}{before!==after && <small className="block text-slate-500">{previous ? previous.posicao===n ? 'Mesma posição' : `Veio da ${previous.posicao}ª posição` : 'Entrou na seleção'}</small>}</button> : <span>—</span>}
          </div>;
        };
        return <article key={g} className="rounded-xl border border-slate-200 p-3">
          <h3 className="mb-2 font-bold">{GROUP_LABEL[g]}</h3>
          <div className="grid grid-cols-3 gap-2 p-2 text-xs font-bold text-slate-600"><span>Ordem</span><span>{round(before)}</span><span>{round(after)}</span></div>
          {[1,2,3].map(row)}
          {[...a,...b].some(p=>p.posicao>3) && <details><summary className="cursor-pointer p-2 text-xs text-cyan-800">Reservas</summary>{[4,5,6].map(row)}</details>}
        </article>;
      })}</div></details>
    </section>
  </div>;
}
