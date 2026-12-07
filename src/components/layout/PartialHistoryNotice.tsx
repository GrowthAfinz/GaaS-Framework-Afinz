import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useAppStore } from '../../store/useAppStore';
import { ACQUISITION_TABS, partialHistoryText, type DataCoverage } from './partialHistory';

/**
 * Aviso de histórico parcial da frente de Aquisição. Some sozinho quando a cobertura
 * gravada pela restauração deixa de ser parcial.
 */
export const PartialHistoryNotice: React.FC<{ activeTab: string }> = ({ activeTab }) => {
    const frente = useAppStore((s) => s.viewSettings.frente);
    const [coverage, setCoverage] = useState<DataCoverage | null>(null);

    useEffect(() => {
        let alive = true;
        supabase
            .from('gaas_data_coverage')
            .select('scope,status,snapshot_at,period_start,period_end,restored,pending,note')
            .eq('scope', 'aquisicao')
            .maybeSingle()
            .then(({ data, error }) => {
                if (alive && !error) setCoverage((data as DataCoverage | null) ?? null);
            });
        return () => { alive = false; };
    }, []);

    const text = partialHistoryText(coverage);
    if (!text || frente === 'rentabilizacao' || !ACQUISITION_TABS.has(activeTab)) return null;

    return (
        <div role="status" data-testid="partial-history-notice" className="mx-6 mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
            <p><span className="font-semibold">{text.title}.</span> {text.body}</p>
        </div>
    );
};
