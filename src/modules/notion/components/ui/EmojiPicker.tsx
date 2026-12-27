import React, { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { EMOJIS, ICON_COLORS, LINE_ICONS, imageIcon, letterIcon, lineIcon, matchWords, parseIcon, typedEmoji } from '../../gaas/pageIcons';
import { PageIcon } from './PageIcon';

interface EmojiPickerProps {
  currentIcon?: string;
  /** Sugere a letra do quadrado (título da página). */
  title?: string;
  onSelect: (icon: string) => void;
  onClose: () => void;
}
type Tab = 'emoji' | 'icone' | 'letra' | 'imagem';
const TABS: { id: Tab; label: string }[] = [{ id: 'emoji', label: 'Emoji' }, { id: 'icone', label: 'Ícone' }, { id: 'letra', label: 'Letra' }, { id: 'imagem', label: 'Imagem' }];

/** Seletor de ícone de qualquer página: emoji (inclusive colado), ícone de linha com cor, letra no quadrado ou imagem própria. */
export const EmojiPicker: React.FC<EmojiPickerProps> = ({ currentIcon, title = '', onSelect, onClose }) => {
  const current = parseIcon(currentIcon);
  const [tab, setTab] = useState<Tab>(current.kind === 'line' ? 'icone' : current.kind === 'letter' ? 'letra' : current.kind === 'image' ? 'imagem' : 'emoji');
  const [query, setQuery] = useState('');
  const [color, setColor] = useState((current.kind === 'line' || current.kind === 'letter') && current.color ? current.color : ICON_COLORS[1]);
  const [letter, setLetter] = useState(current.kind === 'letter' ? current.letter : title.trim().slice(0, 1).toUpperCase());
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outside = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    // Espera o clique que abriu terminar, para não fechar na hora.
    const t = setTimeout(() => document.addEventListener('mousedown', outside), 0);
    document.addEventListener('keydown', esc, true);
    return () => { clearTimeout(t); document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc, true); };
  }, [onClose]);

  const choose = (icon: string) => { onSelect(icon); onClose(); };
  const pasted = typedEmoji(query);
  const emojis = query && !pasted ? EMOJIS.filter(e => matchWords(e.words, query)) : EMOJIS;
  const lines = query ? LINE_ICONS.filter(i => matchWords(`${i.words} ${i.name}`, query)) : LINE_ICONS;
  const palette = (
    <div className="flex items-center gap-1.5 pt-2">
      {ICON_COLORS.map(c => <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} className="h-5 w-5 rounded-full" style={{ background: c, boxShadow: c === color ? `0 0 0 2px var(--notion-card), 0 0 0 4px ${c}` : undefined }} />)}
    </div>
  );
  const cell = 'grid h-9 place-items-center rounded-md hover:bg-[var(--notion-hover)]';

  return (
    <div ref={box} role="dialog" aria-label="Escolher ícone" onClick={e => e.stopPropagation()} className="absolute z-50 mt-1 w-80 rounded-xl border border-[var(--notion-border)] bg-[var(--notion-card)] p-3 text-left text-sm font-normal text-[var(--notion-text)] shadow-xl">
      <div className="mb-2.5 flex items-center gap-1">
        {TABS.map(t => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => { setTab(t.id); setQuery(''); }} className={`rounded-md px-2 py-1 text-[12.5px] ${tab === t.id ? 'nt-on font-semibold' : 'text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)]'}`}>{t.label}</button>)}
        {current.kind !== 'none' && <button type="button" onClick={() => choose('')} className="ml-auto rounded-md px-2 py-1 text-[12.5px] text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)]">Remover</button>}
      </div>

      {(tab === 'emoji' || tab === 'icone') && (
        <input autoFocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && tab === 'emoji') { if (pasted) choose(pasted); else if (query && emojis[0]) choose(emojis[0].emoji); } }}
          placeholder={tab === 'emoji' ? 'Buscar ou colar qualquer emoji' : 'Buscar ícone'} aria-label={tab === 'emoji' ? 'Buscar ou colar emoji' : 'Buscar ícone'}
          className="mb-2 h-8 w-full rounded-lg border border-[var(--notion-border)] bg-transparent px-2.5 text-[13px] outline-none focus:border-[#0e7490]" />
      )}

      {tab === 'emoji' && (
        <div className="max-h-56 overflow-y-auto">
          {pasted && <button type="button" onClick={() => choose(pasted)} className="mb-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--notion-hover)]"><span className="text-xl">{pasted}</span>Usar este</button>}
          <div className="grid grid-cols-8">{emojis.map(e => <button key={e.emoji} type="button" title={e.words} onClick={() => choose(e.emoji)} className={`${cell} text-xl`}>{e.emoji}</button>)}</div>
          {!emojis.length && <p className="px-1 py-3 text-[12.5px] text-[var(--notion-text-muted)]">Nada com esse nome. Cole o emoji aqui em cima.</p>}
        </div>
      )}
      {tab === 'icone' && (
        <>
          <div className="grid max-h-52 grid-cols-8 overflow-y-auto">
            {lines.map(i => <button key={i.name} type="button" title={i.words} aria-label={i.words} onClick={() => choose(lineIcon(i.name, color))} className={cell}><i.Icon size={18} strokeWidth={1.8} color={color} /></button>)}
          </div>
          {!lines.length && <p className="px-1 py-3 text-[12.5px] text-[var(--notion-text-muted)]">Nenhum ícone com esse nome.</p>}
          {palette}
        </>
      )}
      {tab === 'letra' && (
        <>
          <div className="flex items-center gap-3">
            <PageIcon icon={letterIcon(color, letter || '?')} size={38} />
            <input autoFocus value={letter} onChange={e => setLetter(Array.from(e.target.value).slice(-1).join('').toUpperCase())} aria-label="Letra ou número" className="h-9 w-14 rounded-lg border border-[var(--notion-border)] bg-transparent text-center text-base outline-none focus:border-[#0e7490]" />
            <button type="button" disabled={!letter.trim()} onClick={() => choose(letterIcon(color, letter))} className="ml-auto h-8 rounded-lg bg-[#0e7490] px-3 text-[13px] font-semibold text-white disabled:opacity-40">Usar</button>
          </div>
          {palette}
        </>
      )}
      {tab === 'imagem' && (
        <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-dashed border-[var(--notion-border)] px-3 py-6 text-[13px] hover:bg-[var(--notion-hover)]">
          <Upload size={18} aria-hidden="true" />
          Escolher imagem
          <span className="text-[12px] text-[var(--notion-text-muted)]">PNG, JPG, WebP, GIF ou SVG até 5 MB</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="sr-only" onChange={e => {
            const file = e.target.files?.[0]; if (!file) return;
            setError(''); imageIcon(file).then(choose).catch((x: Error) => setError(x.message));
          }} />
        </label>
      )}
      {error && <p role="alert" className="pt-2 text-[12.5px] text-red-700">{error}</p>}
    </div>
  );
};
