import React, { useMemo } from 'react';
import { Activity } from '../../types/framework';
import { Info } from 'lucide-react';

import { B2CDataRow } from '../../types/b2c';
import { useAppStore } from '../../store/useAppStore';
import { useBU } from '../../contexts/BUContext';
import { VariationBadge } from '../ui/VariationBadge';
import { Variation, VariationPolarity, computeVariation } from '../../utils/monthComparison';

interface KPIOverviewProps {
    activities: Activity[];
    previousActivities?: Activity[];
    b2cData?: B2CDataRow[];
    previousB2CData?: B2CDataRow[];
    /** Texto do tooltip da variação, ex.: "vs out/26 · até dia 27". */
    comparisonLabel?: string;
}

const emptyMetrics = () => ({
    baseEnviada: 0, baseEntregue: 0, taxaEntrega: 0, aberturas: 0, taxaAbertura: 0, cliques: 0,
    taxaClique: 0, propostas: 0, taxaPropostas: 0, aprovados: 0, taxaAprovacao: 0, emissoes: 0,
    taxaEmissao: 0, convBase: 0, cac: 0, custoTotal: 0,
});

type MetricKey = keyof ReturnType<typeof emptyMetrics>;

// CAC menor é melhor; custo e volume enviado não são bons nem ruins por si.
const POLARITY: Partial<Record<MetricKey, VariationPolarity>> = {
    cac: 'lower-better',
    custoTotal: 'neutral',
    baseEnviada: 'neutral',
    baseEntregue: 'neutral',
};

export const KPIOverview: React.FC<KPIOverviewProps> = ({
    activities,
    previousActivities = [],
    b2cData = [],
    previousB2CData = [],
    comparisonLabel = 'vs período anterior',
}) => {
    const { viewSettings } = useAppStore();
    const rentab = viewSettings.frente === 'rentabilizacao';
    const { selectedBUs } = useBU();
    const perspective = viewSettings.perspective;

    const showB2C = perspective === 'total' || perspective === 'b2c';
    const showCRM = perspective === 'total' || perspective === 'crm';
    const isOnlySeguros = selectedBUs.length === 1 && selectedBUs[0] === 'Seguros';

    const calculateMetrics = (acts: Activity[], b2c: B2CDataRow[] = []) => {
        let baseEnviada = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.baseEnviada || 0), 0) : 0;
        let baseEntregue = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.baseEntregue || 0), 0) : 0;
        let aberturas = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.aberturas || 0), 0) : 0;
        let cliques = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.cliques || 0), 0) : 0;
        let propostas = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.propostas || 0), 0) : 0;
        let aprovados = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.aprovados || 0), 0) : 0;
        let emissoes = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.emissoes || 0), 0) : 0;
        let custoTotal = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.custoTotal || 0), 0) : 0;
        let cartoes = showCRM ? acts.reduce((sum, a) => sum + (a.kpis?.cartoes || 0), 0) : 0;

        const hasGranularFilters = viewSettings.filtrosGlobais.segmentos.length > 0 ||
            viewSettings.filtrosGlobais.parceiros.length > 0 ||
            viewSettings.filtrosGlobais.jornadas.length > 0 ||
            viewSettings.filtrosGlobais.canais.length > 0;

        if (showB2C && b2c.length > 0 && !hasGranularFilters && !isOnlySeguros) {
            const b2cPropostas = b2c.reduce((sum, d) => sum + (Number(d.propostas_b2c_total) || 0), 0);
            const b2cEmissoes = b2c.reduce((sum, d) => sum + (Number(d.emissoes_b2c_total) || 0), 0);

            propostas += b2cPropostas;
            emissoes += b2cEmissoes;
            cartoes += b2cEmissoes;
            aprovados += b2cEmissoes;
        }

        const taxaEntrega = baseEnviada > 0 ? (baseEntregue / baseEnviada) * 100 : 0;
        const taxaAbertura = baseEntregue > 0 ? (aberturas / baseEntregue) * 100 : 0;
        const taxaClique = aberturas > 0 ? (cliques / aberturas) * 100 : 0;
        const taxaPropostas = baseEntregue > 0 ? (propostas / baseEntregue) * 100 : 0;
        const taxaAprovacao = propostas > 0 ? (aprovados / propostas) * 100 : 0;
        const taxaEmissao = propostas > 0 ? (emissoes / propostas) * 100 : 0;
        const cac = cartoes > 0 ? custoTotal / cartoes : 0;
        const convBase = baseEnviada > 0 ? (cartoes / baseEnviada) * 100 : 0;

        return {
            baseEnviada,
            baseEntregue,
            taxaEntrega,
            aberturas,
            taxaAbertura,
            cliques,
            taxaClique,
            propostas,
            taxaPropostas,
            aprovados,
            taxaAprovacao,
            emissoes,
            taxaEmissao,
            convBase,
            cac,
            custoTotal
        };
    };

    const currentMetrics = useMemo(() => calculateMetrics(activities, b2cData), [activities, b2cData, perspective, viewSettings.filtrosGlobais, isOnlySeguros]);
    const previousMetrics = useMemo(() => calculateMetrics(previousActivities, previousB2CData), [previousActivities, previousB2CData, perspective, viewSettings.filtrosGlobais, isOnlySeguros]);

    const hasComparison = previousActivities.length > 0 || previousB2CData.length > 0;
    const previousSample = previousB2CData.length > 0 ? Number.POSITIVE_INFINITY : previousActivities.length;
    const variations = Object.fromEntries(
        (Object.keys(emptyMetrics()) as MetricKey[]).map((key) => [
            key,
            hasComparison
                ? computeVariation(currentMetrics[key], previousMetrics[key], POLARITY[key] ?? 'higher-better', previousSample)
                : null,
        ]),
    ) as Record<MetricKey, Variation | null>;

    const formatPrevious = (key: MetricKey, value: number) => {
        if (key === 'cac' || key === 'custoTotal') return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (key.startsWith('taxa') || key === 'convBase') return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}%`;
        return value.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
    };
    const variationTitle = (key: MetricKey) => `${comparisonLabel}: ${formatPrevious(key, previousMetrics[key])}`;

    const KPICard = ({ label, value, variation, variationKey, prefix = '', suffix = '', isCurrency = false, highlight = false, decimals = 1 }: any) => (
        <div className={`
            relative rounded-lg p-2 flex flex-col justify-between min-h-[55px] transition-all group
            ${highlight
                ? 'bg-cyan-50 border border-cyan-200'
                : 'bg-white border border-slate-200 hover:border-slate-300'
            }
        `}>
            <div className="flex items-center justify-between mb-0.5">
                <div className="flex items-center gap-1.5 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    {label}
                    <Info size={12} className="cursor-help text-slate-400 hover:text-cyan-600 transition-colors" strokeWidth={2.5} />
                </div>
                <VariationBadge variation={variation ?? null} title={variationKey ? variationTitle(variationKey) : undefined} />
            </div>

            <div className="flex flex-col">
                <span className={`text-base font-bold leading-none ${highlight ? 'text-cyan-800' : 'text-slate-800'}`}>
                    {prefix}
                    {isCurrency
                        ? new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
                        : new Intl.NumberFormat('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value)
                    }
                    {suffix}
                </span>

                {suffix === '%' && (
                    <div className="w-full h-0.5 bg-slate-200 rounded-full overflow-hidden mt-1">
                        <div
                            className={`h-full rounded-full ${highlight ? 'bg-cyan-500' : 'bg-slate-400'}`}
                            style={{ width: `${Math.min(value, 100)}%` }}
                        />
                    </div>
                )}
            </div>
        </div>
    );

    if (rentab) {
        return (
            <div className="grid grid-cols-4 gap-2 mb-2">
                <KPICard label="Base Enviada" value={currentMetrics.baseEnviada} variation={variations.baseEnviada} variationKey="baseEnviada" decimals={0} />
                <KPICard label="Base Entregue" value={currentMetrics.baseEntregue} variation={variations.baseEntregue} variationKey="baseEntregue" decimals={0} />
                <KPICard label="% Entrega" value={currentMetrics.taxaEntrega} suffix="%" variation={variations.taxaEntrega} variationKey="taxaEntrega" />
                <KPICard label="Aberturas" value={currentMetrics.aberturas} variation={variations.aberturas} variationKey="aberturas" decimals={0} />
                <KPICard label="% Abertura" value={currentMetrics.taxaAbertura} suffix="%" variation={variations.taxaAbertura} variationKey="taxaAbertura" />
                <KPICard label="Cliques" value={currentMetrics.cliques} variation={variations.cliques} variationKey="cliques" decimals={0} highlight />
                <KPICard label="% Clique" value={currentMetrics.taxaClique} suffix="%" variation={variations.taxaClique} variationKey="taxaClique" highlight />
                <KPICard label="Custo Total" value={currentMetrics.custoTotal} prefix="R$ " isCurrency variation={variations.custoTotal} variationKey="custoTotal" />
            </div>
        );
    }

    return (
        <div className="grid grid-cols-6 gap-2 mb-2">
            <KPICard label="Base Enviada" value={currentMetrics.baseEnviada} variation={variations.baseEnviada} variationKey="baseEnviada" decimals={0} />
            <KPICard label="Base Entregue" value={currentMetrics.baseEntregue} variation={variations.baseEntregue} variationKey="baseEntregue" decimals={0} />
            <KPICard label="% Entrega" value={currentMetrics.taxaEntrega} suffix="%" variation={variations.taxaEntrega} variationKey="taxaEntrega" />
            <KPICard label="Propostas" value={currentMetrics.propostas} variation={variations.propostas} variationKey="propostas" decimals={0} />
            <KPICard label="% Propostas" value={currentMetrics.taxaPropostas} suffix="%" variation={variations.taxaPropostas} variationKey="taxaPropostas" />
            <KPICard label="Aprovados" value={currentMetrics.aprovados} variation={variations.aprovados} variationKey="aprovados" decimals={0} />

            <KPICard label="% Aprovados" value={currentMetrics.taxaAprovacao} suffix="%" variation={variations.taxaAprovacao} variationKey="taxaAprovacao" />
            <KPICard label="Emissoes" value={currentMetrics.emissoes} variation={variations.emissoes} variationKey="emissoes" decimals={0} />
            <KPICard label="% Finalizacao" value={currentMetrics.taxaEmissao} suffix="%" variation={variations.taxaEmissao} variationKey="taxaEmissao" />

            <KPICard
                label="% Conv. Base"
                value={currentMetrics.convBase}
                suffix="%"
                variation={variations.convBase} variationKey="convBase"
                highlight={true}
                decimals={3}
            />

            <KPICard label="CAC" value={currentMetrics.cac} prefix="R$ " isCurrency variation={variations.cac} variationKey="cac" />
            <KPICard label="Custo Total" value={currentMetrics.custoTotal} prefix="R$ " isCurrency variation={variations.custoTotal} variationKey="custoTotal" />
        </div>
    );
};
