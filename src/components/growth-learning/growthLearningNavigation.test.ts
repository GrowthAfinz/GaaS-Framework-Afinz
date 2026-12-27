import { describe, expect, it } from 'vitest';
import {
  buildGrowthLearningSearch,
  buildResultsWikiSearch,
  buildGrowthLearningItemSearch,
  buildGrowthLearningSectionItemSearch,
  buildGrowthBetSourceContextSearch,
  buildCloseGrowthBetSourceContextSearch,
  buildReportsOutputSearch,
  GROWTH_LEARNING_SECTIONS,
  hasGrowthLearningRouteContext,
  isGrowthLearningView,
  readGrowthLearningSection,
  readGrowthLearningItem,
  readGrowthBetSourceContext,
  readGrowthBetSourceContextFromBeliefSnapshot,
  OPERATION_SECTIONS,
  workspaceOfSearch,
  readTaskScreen,
  buildTaskScreenSearch,
} from './growthLearningNavigation';

describe('growth learning navigation contract', () => {
  it('opens a report-linked Wiki note without treating that note as a feed item', () => {
    expect(readGrowthLearningItem('?view=learning&section=vault&wiki_note=insurance-note')).toBe('insurance-note');
    expect(readGrowthLearningItem('?view=learning&section=feed&wiki_note=insurance-note')).toBeNull();
    expect(readGrowthLearningItem('?view=learning&section=vault&wiki_note=old-note&item=current-note')).toBe('current-note');
  });
  it('does not carry a development task into an existing CRM investigation link', () => {
    const params=new URLSearchParams(buildGrowthLearningSectionItemSearch('investigations','crm-1','?view=learning&section=investigations&dev_task=dev-1&task_view=development'));
    expect(params.get('item')).toBe('crm-1');
    expect(params.has('dev_task')).toBe(false);
    expect(params.has('task_view')).toBe(false);
  });
  it('places Wiki next to the queue and preserves the operational sequence', () => {
    expect(GROWTH_LEARNING_SECTIONS).toEqual(['feed', 'vault', 'daily', 'structure', 'corrections', 'investigations', 'report-live', 'bets', 'outcomes', 'memory']);
  });
  it('defaults an absent or invalid section to Visão Daily in Operação and to the Wiki in the Loop', () => {
    expect(readGrowthLearningSection('')).toBe('daily');
    expect(readGrowthLearningSection('?view=operacao')).toBe('daily');
    expect(readGrowthLearningSection('?view=learning&section=unknown')).toBe('vault');
    expect(readGrowthLearningSection('?view=learning')).toBe('vault');
  });
  it('keeps each workspace inside its own sections', () => {
    expect(OPERATION_SECTIONS).toEqual(['feed', 'daily', 'structure', 'investigations']);
    expect(readGrowthLearningSection('?view=learning&section=daily', 'learning')).toBe('vault');
    expect(readGrowthLearningSection('?view=operacao&section=vault', 'operacao')).toBe('daily');
    expect(readGrowthLearningSection('?view=learning&section=feed', 'operacao')).toBe('feed');
    expect(workspaceOfSearch('?view=learning&section=structure')).toBe('operacao');
    expect(workspaceOfSearch('?view=learning&section=records')).toBe('learning');
    expect(workspaceOfSearch('?view=launch')).toBeNull();
  });
  it('leva os links da antiga Fila para Meu trabalho e guarda o Roadmap na URL', () => {
    expect(readTaskScreen('?view=learning&section=feed&item=event-1')).toBe('meu');
    expect(readTaskScreen('?view=operacao&section=investigations')).toBeNull();
    expect(readTaskScreen('?view=operacao&section=daily&tela=roadmap')).toBeNull();
    const road = buildTaskScreenSearch('roadmap', '?view=operacao&section=feed&item=event-1&bu=B2C');
    expect(readTaskScreen(road)).toBe('roadmap');
    expect(new URLSearchParams(road).has('item')).toBe(false);
    expect(new URLSearchParams(road).get('bu')).toBe('B2C');
    expect(readTaskScreen(buildTaskScreenSearch(null, road))).toBeNull();
    expect(readTaskScreen(buildGrowthLearningSearch('investigations', road))).toBeNull();
    expect(readTaskScreen(buildGrowthLearningItemSearch('event-1', road))).toBe('meu');
  });
  it('builds Operação links with their own view', () => {
    expect(new URLSearchParams(buildGrowthLearningSearch('daily', '?view=learning&section=vault')).get('view')).toBe('operacao');
    expect(new URLSearchParams(buildGrowthLearningItemSearch('event-1', '?view=learning&section=vault')).get('view')).toBe('operacao');
    expect(new URLSearchParams(buildGrowthLearningSectionItemSearch('investigations', 'crm-1', '')).get('view')).toBe('operacao');
    expect(new URLSearchParams(buildGrowthLearningSearch('vault', '?view=operacao&section=daily')).get('view')).toBe('learning');
  });
  it('keeps the Estrutura CRM view only while the link stays in Estrutura CRM', () => {
    const current = '?view=operacao&section=structure&estrutura=sfmc';
    expect(new URLSearchParams(buildGrowthLearningSearch('structure', current)).get('estrutura')).toBe('sfmc');
    expect(new URLSearchParams(buildGrowthLearningSearch('daily', current)).has('estrutura')).toBe(false);
  });
  it('redirects old results links into the Wiki rather than another workspace', () => {
    expect(readGrowthLearningSection('?view=learning&section=results')).toBe('vault');
    const params=new URLSearchParams(buildResultsWikiSearch('?section=results&result_domain=crm&result_month=2026-09&item=old&bu=B2C'));
    expect(params.get('section')).toBe('vault');
    expect(params.get('wiki_topic')).toBe('results');
    expect(params.get('bu')).toBe('B2C');
    expect(params.has('item')).toBe(false);
    expect(params.has('result_domain')).toBe(false);
  });

  it('recognizes every governed section', () => {
    expect(readGrowthLearningSection('?view=learning&section=bets')).toBe('bets');
    expect(readGrowthLearningSection('?view=learning&section=outcomes')).toBe('outcomes');
    expect(readGrowthLearningSection('?view=learning&section=memory')).toBe('memory');
    expect(readGrowthLearningSection('?view=learning&section=report-live')).toBe('report-live');
    expect(readGrowthLearningSection('?view=learning&section=vault')).toBe('vault');
  });

  it('preserves unrelated query context and clears a previously opened item', () => {
    const result = buildGrowthLearningSearch('report-live', '?bu=B2C&item=old');
    const params = new URLSearchParams(result);
    expect(params.get('bu')).toBe('B2C');
    expect(params.get('view')).toBe('learning');
    expect(params.get('section')).toBe('report-live');
    expect(params.has('item')).toBe(false);
  });

  it('returns to report consumption without deleting unrelated query context', () => {
    const result = buildReportsOutputSearch('?view=learning&section=memory&item=123&bu=Plurix');
    const params = new URLSearchParams(result);
    expect(params.get('bu')).toBe('Plurix');
    expect(params.has('view')).toBe(false);
    expect(params.has('section')).toBe(false);
    expect(params.has('item')).toBe(false);
  });

  it('only treats view=learning as the Growth workspace', () => {
    expect(isGrowthLearningView('?view=learning&section=feed')).toBe(true);
    expect(isGrowthLearningView('?view=reports')).toBe(false);
  });

  it('does not treat unrelated item or section parameters as Growth navigation state', () => {
    expect(hasGrowthLearningRouteContext('?item=campaign-42')).toBe(false);
    expect(hasGrowthLearningRouteContext('?section=settings')).toBe(false);
    expect(hasGrowthLearningRouteContext('?section=memory')).toBe(true);
  });

  it('opens and closes a feed item without losing filters', () => {
    const opened = buildGrowthLearningItemSearch('event-42', '?view=learning&section=feed&front=paid_media&sort=recent');
    expect(readGrowthLearningItem(opened)).toBe('event-42');
    const closed = buildGrowthLearningItemSearch(null, opened);
    const params = new URLSearchParams(closed);
    expect(params.has('item')).toBe(false);
    expect(params.get('front')).toBe('paid_media');
    expect(params.get('sort')).toBe('recent');
  });

  it('deep-links an operational item in its own section', () => {
    const opened = buildGrowthLearningSectionItemSearch('bets', 'bet-42', '?view=learning&section=feed&bu=B2C');
    const params = new URLSearchParams(opened);
    expect(params.get('section')).toBe('bets');
    expect(params.get('item')).toBe('bet-42');
    expect(params.get('bu')).toBe('B2C');
  });

  it('transports a validated analytic context without losing unrelated query state', () => {
    const context = {
      front: 'crm_acquisition' as const,
      sourceSurface: 'reports_monthly' as const,
      sourceRoute: 'reports:monthly',
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      filters: { bu: ['B2C'], canais: ['WhatsApp'] },
      entityKey: 'crm:bu:B2C',
      visualRef: 'reports:monthly:workspace',
      title: 'Relatório mensal de Aquisição',
      verificationView: 'reports:monthly',
    };
    const search = buildGrowthBetSourceContextSearch(context, '?compare=previous');
    const params = new URLSearchParams(search);
    expect(params.get('compare')).toBe('previous');
    expect(params.get('section')).toBe('bets');
    expect(params.get('create')).toBe('contextual-bet');
    expect(readGrowthBetSourceContext(search)).toEqual(context);

    const closed = new URLSearchParams(buildCloseGrowthBetSourceContextSearch(search));
    expect(closed.get('compare')).toBe('previous');
    expect(closed.has('create')).toBe(false);
    expect(closed.has('growth_context')).toBe(false);
  });

  it('rejects malformed, unsupported and inverted contextual deep-links', () => {
    expect(readGrowthBetSourceContext('?create=contextual-bet&growth_context=%7Bbroken')).toBeNull();
    const invalid = buildGrowthBetSourceContextSearch({
      front: 'crm_acquisition',
      sourceSurface: 'reports_overview',
      sourceRoute: 'reports:overview',
      periodStart: '2026-09-30',
      periodEnd: '2026-09-01',
      filters: {},
      title: 'Overview',
      verificationView: 'reports:overview',
    }, '');
    expect(readGrowthBetSourceContext(invalid)).toBeNull();
  });

  it('reconstructs the camel-case navigation contract from the immutable SQL snapshot', () => {
    expect(readGrowthBetSourceContextFromBeliefSnapshot({
      source_context: {
        front: 'paid_media',
        source_surface: 'acquisition_funnel',
        source_route: 'funnels:paid-media',
        period_start: '2026-08-01',
        period_end: '2026-08-31',
        filters: { funnel: 'paid-media' },
        entity_key: 'funnel:paid-media',
        visual_ref: 'funnels:paid-media:workspace',
        title: 'Funil de Aquisição',
        verification_view: 'funnels:paid-media',
      },
    })).toEqual({
      front: 'paid_media',
      sourceSurface: 'acquisition_funnel',
      sourceRoute: 'funnels:paid-media',
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      filters: { funnel: 'paid-media' },
      entityKey: 'funnel:paid-media',
      metricName: undefined,
      visualRef: 'funnels:paid-media:workspace',
      title: 'Funil de Aquisição',
      verificationView: 'funnels:paid-media',
    });
    expect(readGrowthBetSourceContextFromBeliefSnapshot({ source_context: { source_route: 'unknown' } })).toBeNull();
  });
});
