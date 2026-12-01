import React from 'react';
import type { EmailStrategy, SuggestedCopy } from '../domain/management';

/** Converte o texto da sugestão (só <b> e <br>) em nós React, sem HTML cru. */
export const richText = (value: string | undefined): React.ReactNode[] => {
  const text = (value ?? '').replace(/%%=v\(@FirstName\)=%%/g, 'Maria');
  const nodes: React.ReactNode[] = [];
  text.split(/<br\s*\/?>/i).forEach((line, lineIndex) => {
    if (lineIndex > 0) nodes.push(<br key={`br-${lineIndex}`}/>);
    line.split(/(<b>[\s\S]*?<\/b>)/i).forEach((part, partIndex) => {
      if (!part) return;
      const bold = /^<b>([\s\S]*)<\/b>$/i.exec(part);
      const clean = (bold ? bold[1] : part).replace(/<[^>]+>/g, '');
      nodes.push(bold ? <b key={`${lineIndex}-${partIndex}`}>{clean}</b> : <React.Fragment key={`${lineIndex}-${partIndex}`}>{clean}</React.Fragment>);
    });
  });
  return nodes;
};

const normalize = (value?: string) => (value ?? '').trim().toLocaleLowerCase('pt-BR').replace(/[.\s]+$/g, '');

/** O papel na régua do plano bate com o papel da sugestão? */
export const roleAlignment = (strategy: EmailStrategy): 'aligned' | 'diverges' | 'none' => {
  const suggested = strategy.suggestedCopy?.role;
  if (!suggested || !strategy.roleInRuler) return 'none';
  return normalize(suggested) === normalize(strategy.roleInRuler) ? 'aligned' : 'diverges';
};

const Button = ({ label, color }: { label?: string; color: string }) => label
  ? <div className="my-3 text-center"><span className="inline-block rounded-full px-6 py-2 text-xs font-bold text-white" style={{ background: color }}>{label}</span></div>
  : null;

/** Mock do e-mail no estilo do PPT de referência: header do parceiro, cartão, copy, CTAs e nota legal. */
export const SuggestedEmailMock = ({ copy }: { copy: SuggestedCopy }) => {
  const theme = copy.theme ?? {};
  const background = theme.background ?? '#07595b';
  const accent = theme.accent ?? '#00C6CC';
  const cta = theme.cta ?? accent;
  return <div className="overflow-hidden rounded-lg border border-slate-200 bg-white text-left shadow-sm" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
    <div className="flex items-center justify-between px-4 py-2.5 text-white" style={{ background }}>
      <span className="text-sm font-extrabold">{theme.network ?? ''}</span>
      <span className="text-[10px] font-bold tracking-wide">Nosso Pay · <i>VISA</i></span>
    </div>
    <div className="flex items-center gap-3 px-4 pb-4 pt-1" style={{ background }}>
      <div className="flex-1 text-lg font-extrabold leading-tight text-white">{copy.title1}</div>
      {theme.card && <div className="relative h-16 w-28 shrink-0 rounded-lg p-2 text-[9px] font-bold leading-tight text-white" style={{ background: `linear-gradient(135deg, ${accent}, ${background})`, border: `1.5px solid ${theme.cardLine ?? '#FFFFFF'}` }}>
        {theme.card}<span className="absolute bottom-1.5 right-2 text-[11px] italic">VISA</span>
      </div>}
    </div>
    <div className="px-4 pt-3 text-xs leading-relaxed text-slate-800">{richText(copy.copy1)}</div>
    {copy.showcase && copy.showcase.length > 0 && <div className="grid gap-1.5 px-4 pt-2" style={{ gridTemplateColumns: `repeat(${copy.showcase.length}, minmax(0, 1fr))` }}>
      {copy.showcase.map((item) => <div key={item} className="whitespace-pre-line rounded-md px-1 py-2 text-center text-[10px] font-bold text-white" style={{ background }}>{item}</div>)}
    </div>}
    <Button label={copy.cta1} color={cta}/>
    {copy.title2 && <div className="px-4 text-sm font-extrabold" style={{ color: theme.title ?? background }}>{copy.title2}</div>}
    {copy.copy2 && <div className="px-4 pt-1 text-xs leading-relaxed text-slate-800">{richText(copy.copy2)}</div>}
    <Button label={copy.cta2} color={cta}/>
    {copy.legal && <p className="px-4 pb-3 text-[9px] leading-snug text-slate-500">{copy.legal}</p>}
    <div className="h-2" style={{ background }}/>
  </div>;
};

/** Aba "Sugestão": assuntos, pré-cabeçalho, preview e checagem do papel na régua. */
export const SuggestedEmailPanel = ({ strategy }: { strategy: EmailStrategy }) => {
  const copy = strategy.suggestedCopy;
  if (!copy) return <p className="p-4 text-xs text-slate-500">Este e-mail ainda não tem copy sugerida.</p>;
  const alignment = roleAlignment(strategy);
  const [subjectA, subjectB] = copy.subjects;
  return <div className="grid gap-4 p-3 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
    <figure className="m-0">
      <SuggestedEmailMock copy={copy}/>
      <figcaption className="mt-1.5 text-center text-[10px] text-slate-400">Preview de referência · {strategy.sequence ?? 'E-mail'}</figcaption>
    </figure>
    <dl className="space-y-3 text-sm">
      {copy.role && <div>
        <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Para que serve</dt>
        <dd className="mt-0.5 text-slate-800">{copy.role}</dd>
        {alignment === 'aligned' && <dd className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Papel igual ao do plano</dd>}
        {alignment === 'diverges' && <dd className="mt-1 text-[11px] text-amber-800">O papel no plano está diferente: “{strategy.roleInRuler}”.</dd>}
      </div>}
      {subjectA && <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Assunto A</dt><dd className="mt-0.5 font-semibold text-slate-900">{subjectA}</dd></div>}
      {subjectB && <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Assunto B</dt><dd className="mt-0.5 font-semibold text-slate-900">{subjectB}</dd></div>}
      {copy.preheader && <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Pré-cabeçalho</dt><dd className="mt-0.5 text-slate-800">{copy.preheader}</dd></div>}
      {(copy.cta1 || copy.cta2) && <div><dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500">CTA</dt><dd className="mt-0.5 text-slate-800">{[copy.cta1, copy.cta2].filter(Boolean).join(' / ')}</dd></div>}
      <p className="text-[11px] text-slate-400">Sugestão de referência para o marketing. Copy e layout finais são definidos por eles.</p>
    </dl>
  </div>;
};
