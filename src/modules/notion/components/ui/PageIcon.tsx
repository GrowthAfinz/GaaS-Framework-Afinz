import React from 'react';
import { FileText } from 'lucide-react';
import { parseIcon } from '../../gaas/pageIcons';

/**
 * Ícone de página, igual em todo lugar (barra lateral, título, busca, lixeira, janela).
 * Aceita emoji, ícone de linha, letra no quadrado e imagem (ver gaas/pageIcons.ts).
 * Sem ícone, mostra o espaço reservado, ou a folha quando `fallback` está ligado.
 */
export function PageIcon({ icon, size = 16, className = '', placeholder = true, fallback = false }: {
  icon?: string | null; size?: number; className?: string; placeholder?: boolean; fallback?: boolean;
}) {
  const parsed = parseIcon(icon);
  const box: React.CSSProperties = { width: size + 2, height: size + 2 };
  const wrap = `inline-grid shrink-0 place-items-center leading-none ${className}`;
  switch (parsed.kind) {
    case 'emoji': return <span className={wrap} style={{ ...box, fontSize: size * 0.92 }} aria-hidden="true">{parsed.value}</span>;
    case 'line': return <span className={wrap} style={box} aria-hidden="true"><parsed.Icon size={size} strokeWidth={1.8} color={parsed.color || 'currentColor'} /></span>;
    case 'letter': return <span className={`${wrap} font-bold text-white`} style={{ ...box, background: parsed.color, borderRadius: size * 0.3, fontSize: size * 0.64 }} aria-hidden="true">{parsed.letter}</span>;
    case 'image': return <img src={parsed.src} alt="" className={`${wrap} object-contain`} style={{ ...box, borderRadius: size * 0.2 }} />;
    default:
      if (fallback) return <span className={wrap} style={box} aria-hidden="true"><FileText size={size} strokeWidth={1.8} /></span>;
      return placeholder ? <span className={wrap} style={box} aria-hidden="true" /> : null;
  }
}
