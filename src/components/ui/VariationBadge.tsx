import React from 'react';
import { Variation, formatVariationPct } from '../../utils/monthComparison';

const TONE_CLASS: Record<Variation['tone'], string> = {
    good: 'text-emerald-600',
    bad: 'text-rose-600',
    neutral: 'text-slate-500',
    muted: 'text-slate-400',
};

interface VariationBadgeProps {
    variation: Variation | null;
    /** Texto curto depois do %, ex.: "vs out/26". */
    suffix?: string;
    title?: string;
    className?: string;
}

/** Seta + % de variação. Cor diz se melhorou (verde) ou piorou (vermelho). */
export const VariationBadge: React.FC<VariationBadgeProps> = ({ variation, suffix, title, className = '' }) => {
    if (!variation) return null;
    const arrow = variation.direction === 'up' ? '▲' : variation.direction === 'down' ? '▼' : '=';
    const sample = variation.tone === 'muted' ? ' · amostra pequena no mês anterior' : '';
    return (
        <span
            className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold tabular-nums ${TONE_CLASS[variation.tone]} ${className}`}
            title={title ? `${title}${sample}` : undefined}
        >
            <span aria-hidden="true" className="text-[8px]">{arrow}</span>
            {variation.direction === 'flat' ? 'estável' : formatVariationPct(variation.pct)}
            {suffix && <span className="font-medium text-slate-400">{suffix}</span>}
        </span>
    );
};
