import { useState, useMemo, useEffect, useRef, Component, ErrorInfo, ReactNode } from 'react';
import { Menu } from 'lucide-react';
import { CSVUpload } from './components/CSVUpload';
import { InlineFilterBar } from './components/InlineFilterBar';
import { LoginView } from './components/LoginView';
import { SetPasswordView } from './components/SetPasswordView';

import { ResultadosView } from './components/ResultadosView';
import { RelatorioView } from './components/RelatorioView';
import { InsuranceCrmWorkspace } from './components/insurance/InsuranceCrmWorkspace';
import { OfferPoolsWorkspace } from './components/pool-visa/OfferPoolsWorkspace';
import { GrowthLearningWorkspace } from './components/growth-learning/GrowthLearningWorkspace';
import { readTabFromSearch } from './services/tabNavigation';
import { useUserRole } from './context/UserRoleContext';
import { ReportLiveOutputCard } from './components/relatorio/ReportLiveOutputCard';
import { JornadaDisparosView } from './components/JornadaDisparosView';
import { FrameworkView } from './components/FrameworkView';
import { OrientadorView } from './components/OrientadorView';
import { ConfiguracoesView } from './components/ConfiguracoesView';
import { OriginacaoB2CView } from './components/OriginacaoB2CView';
import { FunilAquisicaoView } from './components/FunilAquisicaoView';
import { CommunicationsView } from './components/communications/CommunicationsView';
import { AppsFlyerAuditView } from './components/communications/appsflyer-audit/AppsFlyerAuditView';
import { DynamicEmailWorkspace, CommunicationPlanWorkspace } from './modules/dynamic-email/components/DynamicEmailWorkspace';
import { DisparoExplorer } from './components/explorer/DisparoExplorer';
import { useFrameworkData } from './hooks/useFrameworkData';
import { useAdvancedFilters } from './hooks/useAdvancedFilters';
import { useQuickViewTree } from './hooks/useQuickViewTree';
import { useCalendarFilter } from './hooks/useCalendarFilter';
import { useResultadosMetrics } from './hooks/useResultadosMetrics';
import { useAppStore } from './store/useAppStore';
import { usePeriod } from './contexts/PeriodContext';
import { useBU } from './contexts/BUContext';
import { endOfMonth, format, startOfMonth, subDays, subMonths } from 'date-fns';
import { MainLayout } from './components/layout/MainLayout';
import { FeedbackLauncher } from './components/feedback/FeedbackLauncher';
import { FEATURES } from './config/features';
import { LaunchPlanner } from './components/launch-planner/LaunchPlanner';
import PaidMediaAfinzApp from './modules/paid-media-afinz/PaidMediaAfinzApp';
import { AnimatePresence } from 'framer-motion';
import { PageTransition } from './components/layout/PageTransition';
import { PartialHistoryNotice } from './components/layout/PartialHistoryNotice';
import { MaturityNotice } from './components/layout/MaturityNotice';
import { ACQUISITION_TABS } from './components/layout/partialHistory';
import { summarizeMaturity } from './utils/maturity';
import './App.css';
import { useAuth } from './context/AuthContext';
import { FilterState } from './types/framework';

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary] Render error caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-full bg-slate-50 flex flex-col items-center justify-center gap-4 p-8">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-center">
            <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <span className="text-red-500 text-2xl">!</span>
            </div>
            <h2 className="text-lg font-bold text-slate-800 mb-2">Algo deu errado</h2>
            <p className="text-slate-500 text-sm mb-6">Ocorreu um erro inesperado. Clique abaixo para tentar novamente.</p>
            <button
              onClick={() => this.setState({ hasError: false, error: null })}
              className="px-6 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-medium text-sm transition-colors"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const { user, loading: authLoading } = useAuth();
  const [urlHash, setUrlHash] = useState(window.location.hash);
  const [isFilterDropOpen, setIsFilterDropOpen] = useState(false);
  const [isFilterMenuLocked, setIsFilterMenuLocked] = useState(false);
  const filterCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filterShellRef = useRef<HTMLDivElement | null>(null);

  const isTransitioning = useAppStore((s) => s.isTransitioning);
  const setTransitioning = useAppStore((s) => s.setTransitioning);

  const openFilterDrop = () => {
    if (filterCloseTimeoutRef.current) {
      clearTimeout(filterCloseTimeoutRef.current);
      filterCloseTimeoutRef.current = null;
    }
    setIsFilterDropOpen(true);
  };

  const scheduleCloseFilterDrop = () => {
    if (isFilterMenuLocked) return;
    if (filterCloseTimeoutRef.current) {
      clearTimeout(filterCloseTimeoutRef.current);
    }
    filterCloseTimeoutRef.current = setTimeout(() => {
      setIsFilterDropOpen(false);
      filterCloseTimeoutRef.current = null;
    }, 260);
  };

  useEffect(() => {
    if (isFilterMenuLocked && filterCloseTimeoutRef.current) {
      clearTimeout(filterCloseTimeoutRef.current);
      filterCloseTimeoutRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFilterMenuLocked]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!isFilterDropOpen) return;
      if (!filterShellRef.current) return;
      if (filterShellRef.current.contains(event.target as Node)) return;
      scheduleCloseFilterDrop();
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFilterDropOpen, isFilterMenuLocked]);

  useEffect(() => {
    const handleHashChange = () => {
      setUrlHash(window.location.hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    return () => {
      if (filterCloseTimeoutRef.current) {
        clearTimeout(filterCloseTimeoutRef.current);
      }
    };
  }, []);

  const handleApplyFilters = (nextFilters: Partial<FilterState>) => {
    setGlobalFilters(nextFilters);
  };

  const {
    viewSettings,
    updateActivity,
    setTab,
    setGlobalFilters
  } = useAppStore();

  useEffect(() => {
    if (isTransitioning) {
      const timer = setTimeout(() => {
        setTransitioning(false);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [viewSettings?.frente, isTransitioning, setTransitioning]);
  const storeFilters = viewSettings.filtrosGlobais;
  const activeTab = viewSettings.abaAtual;

  // A aba vem da URL (?view=): link aberto direto, nova aba do navegador e voltar/avançar.
  // A hidratação do store volta a aba pro Launch, por isso sincroniza de novo depois dela.
  useEffect(() => {
    const syncTabFromUrl = () => {
      const urlTab = readTabFromSearch(window.location.search);
      if (useAppStore.getState().viewSettings.abaAtual !== urlTab) setTab(urlTab);
    };
    syncTabFromUrl();
    const unsubscribeHydration = useAppStore.persist.onFinishHydration(syncTabFromUrl);
    window.addEventListener('popstate', syncTabFromUrl);
    return () => {
      unsubscribeHydration();
      window.removeEventListener('popstate', syncTabFromUrl);
    };
  }, [setTab]);

  // Aba Jornada & Disparos desligada por flag: o link antigo abre Relatórios › Evolução e anomalias.
  useEffect(() => {
    if (activeTab !== 'jornada' || FEATURES.jornadaDisparosTab) return;
    const params = new URLSearchParams(window.location.search);
    params.set('view', 'relatorio');
    params.set('report_mode', 'journey');
    window.history.replaceState({}, '', window.location.pathname + '?' + params + window.location.hash);
    setTab('relatorio');
  }, [activeTab, setTab]);

  // Link direto pra uma aba que o perfil não vê no menu cai no Launch.
  const { canSeeTab, loadingProfile } = useUserRole();
  const tabHiddenForRole = !loadingProfile && !canSeeTab(activeTab);
  useEffect(() => {
    if (tabHiddenForRole) setTab('launch');
  }, [tabHiddenForRole, setTab]);

  const { startDate, endDate, compareEnabled, compareMode } = usePeriod();
  const { selectedBUs } = useBU();

  const { data, rentabilizacaoData, loading, error, totalActivities, processCSV, loadSimulatedData } = useFrameworkData();

  // Frente ativa: nas abas em escopo (Launch, Relatórios, Resultados, Jornada),
  // Rentabilização troca a fonte para rentabilizacao_activities. Demais abas
  // sempre usam a frente de Aquisição (comportamento inalterado).
  const frente = viewSettings.frente;
  const sourceData = useMemo(() => {
    const FRENTE_SCOPED_TABS = new Set(['launch', 'relatorio', 'resultados', 'jornada', 'explorador', 'orientador', 'funil-aquisicao']);
    return frente === 'rentabilizacao' && FRENTE_SCOPED_TABS.has(activeTab)
      ? rentabilizacaoData
      : data;
  }, [frente, activeTab, data, rentabilizacaoData]);

  const filters = useMemo(() => ({
    ...storeFilters,
    dataInicio: format(startDate, 'yyyy-MM-dd'),
    dataFim: format(endDate, 'yyyy-MM-dd'),
    bu: selectedBUs
  }), [storeFilters, startDate, endDate, selectedBUs]);

  const isFrameworkView = activeTab === 'framework';
  const isMidiaPaga = activeTab === 'midia-paga';
  const shouldRunFilters = !isFrameworkView && !isMidiaPaga;

  const {
    filteredData: advancedFilteredData,
    availableCanais,
    availableJornadas,
    availableSegmentos,
    availableParceiros,
    availableSubgrupos,
    countByCanal,
    countByJornada,
    countBySegmento,
    countByParceiro,
    countBySubgrupo,
    totalRemainingDisparos
  } = useAdvancedFilters(
    shouldRunFilters ? sourceData : {},
    filters
  );

  const { filteredData } = useCalendarFilter(advancedFilteredData, filters);

  // Selo de maturação: quantos disparos do recorte ainda podem ganhar cartões.
  const maturitySummary = useMemo(
    () => (ACQUISITION_TABS.has(activeTab) ? summarizeMaturity(Object.values(filteredData).flat()) : { total: 0, emMaturacao: 0, maduroEm: null }),
    [activeTab, filteredData]
  );

  // O Explorador converte e reagrupa todas as linhas sempre que recebe um array novo.
  // Gerar o array dentro do JSX criava uma lista nova a cada render do App.
  const explorerActivities = useMemo(
    () => (activeTab === 'explorador' ? Object.values(advancedFilteredData).flat() : []),
    [activeTab, advancedFilteredData]
  );

  // Árvore das Visões Rápidas: respeita o período, ignora as demais seleções de
  // propósito — é ela que serve para trocar de recorte sem limpar filtros antes.
  const quickViewTree = useQuickViewTree(
    shouldRunFilters ? sourceData : {},
    { dataInicio: filters.dataInicio, dataFim: filters.dataFim }
  );

  const previousFilters = useMemo(() => {
    if (!compareMode) return null;

    if (compareMode === 'samePeriodLastMonth') {
      return {
        ...filters,
        dataInicio: format(subMonths(startDate, 1), 'yyyy-MM-dd'),
        dataFim: format(subMonths(endDate, 1), 'yyyy-MM-dd')
      };
    }

    // previousPeriod mode
    const isFullMonth =
      format(startDate, 'yyyy-MM-dd') === format(startOfMonth(startDate), 'yyyy-MM-dd') &&
      format(endDate, 'yyyy-MM-dd') === format(endOfMonth(startDate), 'yyyy-MM-dd');

    const prevStart = isFullMonth
      ? startOfMonth(subMonths(startDate, 1))
      : subDays(startDate, Math.abs(Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))) + 1);
    const prevEnd = isFullMonth
      ? endOfMonth(subMonths(startDate, 1))
      : subDays(startDate, 1);

    return {
      ...filters,
      dataInicio: format(prevStart, 'yyyy-MM-dd'),
      dataFim: format(prevEnd, 'yyyy-MM-dd')
    };
  }, [filters, startDate, endDate, compareMode]);

  const launchPlannerFilters = useMemo(() => ({
    ...storeFilters,
    bu: selectedBUs,
    ofertas: [],
    disparado: 'Todos' as const,
    dataInicio: '',
    dataFim: ''
  }), [storeFilters, selectedBUs]);

  const { filteredData: launchPlannerData } = useAdvancedFilters(
    activeTab === 'launch' ? sourceData : {},
    launchPlannerFilters,
    { computeFacets: false }
  );

  const { filteredData: previousAdvancedFilteredData } = useAdvancedFilters(
    (shouldRunFilters && previousFilters) ? sourceData : {},
    previousFilters || {},
    { computeFacets: false }
  );

  const { filteredData: previousFilteredData } = useCalendarFilter(
    (shouldRunFilters && previousFilters) ? previousAdvancedFilteredData : {},
    previousFilters || {}
  );

  const resultados = useResultadosMetrics(filteredData);

  const hasData = Object.keys(data).length > 0 || Object.keys(rentabilizacaoData).length > 0;
  const canRenderWithoutFrameworkData = activeTab === 'comunicacoes-plano' || activeTab === 'relatorio-seguros' || activeTab === 'relatorio-pool-visa' || activeTab === 'aprendizado-growth' || activeTab === 'operacao' || activeTab === 'comunicacoes' || activeTab === 'comunicacoes-cadastro' || activeTab === 'comunicacoes-fluxo';

  if (import.meta.env.DEV && urlHash === '#funil-preview') {
    return (
      <MainLayout>
        <FunilAquisicaoView />
      </MainLayout>
    );
  }

  if (import.meta.env.DEV && urlHash === '#appsflyer-audit-preview') {
    return <AppsFlyerAuditView />;
  }

  if (import.meta.env.DEV && urlHash === '#dynamic-email-preview') {
    return (
      <MainLayout>
        <DynamicEmailWorkspace />
      </MainLayout>
    );
  }

  if (import.meta.env.DEV && urlHash === '#growth-learning-preview') {
    return (
      <MainLayout>
        <GrowthLearningWorkspace periodStart={startDate} periodEnd={endDate} />
      </MainLayout>
    );
  }

  if (import.meta.env.DEV && urlHash === '#report-live-output-preview') {
    return (
      <MainLayout>
        <div className="mx-auto max-w-4xl px-6 py-10">
          <ReportLiveOutputCard
            periodStart={startDate}
            periodEnd={endDate}
            onOpenOperations={() => undefined}
          />
        </div>
      </MainLayout>
    );
  }

  if (authLoading) {
    return <div className="h-screen w-full bg-slate-50 text-slate-500 flex items-center justify-center">Carregando...</div>;
  }

  if (!user) return <LoginView />;

  const authFlow = new URLSearchParams(window.location.search).get('auth_flow');
  const hashFlow = new URLSearchParams(urlHash.slice(1)).get('type');
  const isRecoveryFlow = authFlow === 'recovery' || hashFlow === 'recovery';
  const isInviteFlow = authFlow === 'invite' || hashFlow === 'invite';

  if (user && (isRecoveryFlow || isInviteFlow)) {
    return <SetPasswordView />;
  }

  if (activeTab === 'midia-paga') {
    return (
      <AppErrorBoundary>
        <PaidMediaAfinzApp onBack={() => setTab('launch')} />
        <FeedbackLauncher />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      {isTransitioning && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/60 backdrop-blur-sm flex flex-col items-center justify-center transition-all duration-300">
          <div className="bg-white/95 px-8 py-6 rounded-2xl shadow-2xl flex flex-col items-center gap-4 border border-slate-100 max-w-sm mx-4">
            <div className="relative w-10 h-10">
              <div className="absolute inset-0 rounded-full border-4 border-slate-100" />
              <div className="absolute inset-0 rounded-full border-4 border-cyan-500 border-t-transparent animate-spin" />
            </div>
            <div className="text-center">
              <h3 className="text-sm font-bold text-slate-800">Carregando dados</h3>
              <p className="text-xs text-slate-400 mt-1">Atualizando painel operacional...</p>
            </div>
          </div>
        </div>
      )}
      <MainLayout
        onHeaderMouseEnter={openFilterDrop}
        onContentMouseEnter={scheduleCloseFilterDrop}
        isFilterDropOpen={isFilterDropOpen}
      >
      {hasData && activeTab !== 'aprendizado-growth' && activeTab !== 'operacao' && activeTab !== 'relatorio-seguros' && activeTab !== 'relatorio-pool-visa' && (
        <div className="sticky top-0 z-30" ref={filterShellRef}>
          <div
            className={`
              bg-afinz-ice/95 backdrop-blur-md border-b border-transparent transform-gpu origin-top
              transition-[max-height,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]
              ${isFilterDropOpen ? 'max-h-44 opacity-100 translate-y-0 overflow-visible' : 'max-h-0 opacity-0 -translate-y-3 overflow-hidden pointer-events-none'}
            `}
            onMouseEnter={openFilterDrop}
            onMouseMove={openFilterDrop}
          >
            <div className="px-6 py-3">
              <InlineFilterBar
                availableCanais={availableCanais}
                availableJornadas={availableJornadas}
                availableSegmentos={availableSegmentos}
                availableParceiros={availableParceiros}
                availableSubgrupos={availableSubgrupos}
                countByCanal={countByCanal}
                countByJornada={countByJornada}
                countBySegmento={countBySegmento}
                countByParceiro={countByParceiro}
                countBySubgrupo={countBySubgrupo}
                totalRemainingDisparos={totalRemainingDisparos}
                quickViewTree={quickViewTree}
                onMenuLockChange={setIsFilterMenuLocked}
                onApplyFilters={handleApplyFilters}
                isPending={false}
              />
            </div>
          </div>

          <div className="relative h-0">
            <button
              type="button"
              aria-label="Area de ativacao dos filtros"
              className={`absolute top-0 left-0 right-0 h-12 bg-transparent cursor-default z-10 ${isFilterDropOpen ? 'pointer-events-none' : 'pointer-events-auto'}`}
              onMouseEnter={openFilterDrop}
              onFocus={openFilterDrop}
            />
          </div>
        </div>
      )}

      <div className="flex-1 pb-10">
        <PartialHistoryNotice activeTab={activeTab} />
        <MaturityNotice summary={maturitySummary} />
        {loading && !hasData && !canRenderWithoutFrameworkData && (
          <div className="flex flex-col items-center justify-center h-[calc(var(--screen-h)-200px)]">
            <div className="text-center">
              <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto mb-6 animate-pulse">
                <Menu size={32} className="text-blue-400" />
              </div>
              <h2 className="text-xl font-bold text-slate-800 mb-2">Verificando dados...</h2>
              <p className="text-slate-500">Carregando informacoes do banco de dados</p>
            </div>
          </div>
        )}

        {!loading && !hasData && !canRenderWithoutFrameworkData && (
          <div className="flex flex-col items-center justify-center h-[calc(var(--screen-h)-200px)]">
            <div className="max-w-md w-full bg-white p-8 rounded-2xl border border-slate-200 text-center shadow-lg">
              <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                <Menu size={32} className="text-blue-400" />
              </div>
              <h2 className="text-xl font-bold text-slate-800 mb-2">Bem-vindo ao GaaS</h2>
              <p className="text-slate-500 mb-8">Faca upload do seu arquivo de dados para comecar a analise.</p>
              <CSVUpload
                onFileSelect={processCSV}
                onLoadSimulatedData={loadSimulatedData}
                loading={loading}
                error={error}
                totalActivities={totalActivities}
              />
            </div>
          </div>
        )}

        {(hasData || canRenderWithoutFrameworkData) && (
          <AnimatePresence mode="wait">
            <div className="h-full" key={activeTab}>
              {activeTab === 'launch' && (
                <PageTransition>
                  <LaunchPlanner
                    data={launchPlannerData}
                    onActivityUpdate={(id, newDate) => updateActivity(id, { dataDisparo: newDate })}
                  />
                </PageTransition>
              )}
              {activeTab === 'resultados' && (
                <PageTransition>
                  <ResultadosView
                    resultados={resultados}
                    data={filteredData}
                    selectedBU={selectedBUs.length === 1 ? selectedBUs[0] : undefined}
                  />
                </PageTransition>
              )}
              {activeTab === 'jornada' && FEATURES.jornadaDisparosTab && (
                <PageTransition>
                  <JornadaDisparosView
                    data={filteredData}
                    previousData={previousFilteredData}
                    selectedBU={selectedBUs.length === 1 ? selectedBUs[0] : undefined}
                    selectedCanais={filters.canais}
                    selectedSegmentos={filters.segmentos}
                    selectedParceiros={filters.parceiros}
                  />
                </PageTransition>
              )}
              {activeTab === 'explorador' && (
                <PageTransition>
                  <DisparoExplorer
                    filteredActivities={explorerActivities}
                    onNavigateToFramework={(f) => {
                      setTab('framework');
                      if (f?.bu || f?.segmento || f?.jornada) {
                        const patch: Record<string, string[]> = {};
                        if (f.bu) patch['bu'] = [f.bu];
                        if (f.segmento) patch['segmentos'] = [f.segmento];
                        if (f.jornada) patch['jornadas'] = [f.jornada];
                      }
                    }}
                  />
                </PageTransition>
              )}
              {activeTab === 'framework' && (
                <PageTransition>
                  <FrameworkView />
                </PageTransition>
              )}
              {activeTab === 'relatorio-seguros' && (
                <PageTransition><div className="p-4 md:p-6"><InsuranceCrmWorkspace /></div></PageTransition>
              )}
              {activeTab === 'relatorio-pool-visa' && (
                <PageTransition><div className="p-4 md:p-6"><OfferPoolsWorkspace /></div></PageTransition>
              )}
              {activeTab === 'relatorio' && (
                <PageTransition>
                  <RelatorioView
                    data={advancedFilteredData}
                    previousData={compareMode ? previousAdvancedFilteredData : undefined}
                    compareMode={compareMode}
                    selectedBU={selectedBUs.length === 1 ? selectedBUs[0] : undefined}
                    periodStart={startDate}
                    periodEnd={endDate}
                  />
                </PageTransition>
              )}
              {activeTab === 'aprendizado-growth' && (
                <PageTransition>
                  <GrowthLearningWorkspace key="learning" workspace="learning" periodStart={startDate} periodEnd={endDate} />
                </PageTransition>
              )}
              {activeTab === 'operacao' && (
                <PageTransition>
                  <GrowthLearningWorkspace key="operacao" workspace="operacao" periodStart={startDate} periodEnd={endDate} />
                </PageTransition>
              )}
              {activeTab === 'orientador' && (
                <PageTransition>
                  <OrientadorView activities={Object.values(advancedFilteredData).flat()} />
                </PageTransition>
              )}
              {activeTab === 'originacao-b2c' && (
                <PageTransition>
                  {frente === 'rentabilizacao' ? (
                    <div className="flex min-h-[60vh] items-center justify-center p-8">
                      <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                        <h2 className="text-xl font-bold text-slate-900">Originação B2C pertence à frente Aquisição</h2>
                        <p className="mt-2 text-sm text-slate-500">
                          Em Rentabilização, a leitura operacional termina em clique. Troque para Aquisição para consultar propostas, aprovações e emissões B2C.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <OriginacaoB2CView />
                  )}
                </PageTransition>
              )}
              {activeTab === 'funil-aquisicao' && (
                <PageTransition>
                  {frente === 'rentabilizacao' ? (
                    <div className="flex min-h-[60vh] items-center justify-center p-8">
                      <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                        <h2 className="text-xl font-bold text-slate-900">Funil de Aquisição pertence à frente Aquisição</h2>
                        <p className="mt-2 text-sm text-slate-500">Troque para Aquisição para acompanhar as etapas da jornada do app.</p>
                      </div>
                    </div>
                  ) : <FunilAquisicaoView />}
                </PageTransition>
              )}
              {activeTab === 'configuracoes' && (
                <PageTransition>
                  <ConfiguracoesView />
                </PageTransition>
              )}
              {(activeTab === 'comunicacoes' || activeTab === 'comunicacoes-cadastro') && (
                <PageTransition>
                  <CommunicationsView mode="cadastro" />
                </PageTransition>
              )}
              {activeTab === 'comunicacoes-fluxo' && (
                <PageTransition><CommunicationsView mode="fluxo" /></PageTransition>
              )}
              {activeTab === 'comunicacoes-performance' && (
                <PageTransition>
                  <CommunicationsView mode="performance" />
                </PageTransition>
              )}
              {activeTab === 'comunicacoes-appsflyer-auditoria' && (
                <PageTransition>
                  <CommunicationsView mode="appsflyer-audit" />
                </PageTransition>
              )}
              {activeTab === 'comunicacoes-plano' && <PageTransition><CommunicationPlanWorkspace /></PageTransition>}
              {activeTab === 'comunicacoes-email-dinamico' && (
                <PageTransition>
                  <DynamicEmailWorkspace />
                </PageTransition>
              )}
              {!['operacao', 'launch', 'resultados', 'jornada', 'framework', 'explorador', 'orientador', 'configuracoes', 'originacao-b2c', 'funil-aquisicao', 'midia-paga', 'relatorio', 'relatorio-seguros', 'relatorio-pool-visa', 'aprendizado-growth', 'comunicacoes', 'comunicacoes-cadastro', 'comunicacoes-performance', 'comunicacoes-fluxo', 'comunicacoes-appsflyer-auditoria', 'comunicacoes-email-dinamico', 'comunicacoes-plano'].includes(activeTab) && (
                <div className="flex items-center justify-center h-full text-slate-500">
                  <p>Aba desconhecida: {activeTab}. Redirecionando...</p>
                </div>
              )}
            </div>
          </AnimatePresence>
        )}
      </div>
    </MainLayout>
    <FeedbackLauncher />
    </AppErrorBoundary>
  );
}

export default App;
