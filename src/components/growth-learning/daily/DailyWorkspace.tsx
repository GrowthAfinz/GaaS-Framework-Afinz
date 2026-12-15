import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  ArrowDownUp, CalendarArrowUp, CalendarDays, CalendarSearch, Copy, CornerDownRight, CreditCard, Database, FolderInput, FolderKanban, KanbanSquare, Layers, Link2, Pencil, Plus,
  Presentation, Rows3, Search, Send, Settings2, Trash2,
  Ellipsis,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { toLocalPx } from '../../../context/UIScaleContext';
import { BoardMiniMap, BoardZoomBar, useBoardChrome } from '../structure/BoardNav';
import { BoardColorButton } from '../structure/BoardBackground';
import { useBoardViewport } from '../structure/useBoardViewport';
import '../structure/structure.css';
import './daily.css';
import {
  dailyTopicColor, WEEKDAYS, addDays, brDate, crmForDay, emptyDailyFilters, entryVisible, fmtInt, friendlyDailyError, groupEntries, monthEnd,
  monthKey, monthStart, nextWorkday, previousMonthKey, projectMonthStats, recentProjects, saoPauloToday, staleProjects, toggleIsolate, weekRange, weekday, workdaysBetween,
  type B2cDay, type CrmCell, type DailyEntry, type DailyFilters, type DailyFrente, type DailyGroup, type DailyPartner, type DailyPerson, type DailyProject,
  type DailySort, type DailyTag, type DailyView, type FilterKey,
} from './dailyModel';
import { loadEntry,
  loadB2c, loadCrm, loadDailyConfig, loadEarliestDay, loadEntries, loadFreshness, mergeProjects, saveEntry, saveOption, saveProject, saveWorkPerson, linkWorkPerson, createSubWork,
  type DailyLoad, loadBoardCampaigns, loadEntriesLite, loadInitiativesFull, loadWorkMentions, loadWorks, saveWork,
  type DailyInitiative, type DailyWork, type EntryLite,
} from './dailyService';
import { DailyCalendar, type CalendarMode, type DayPin } from './DailyCalendar';
import { useDailyDispatches } from './dailyDispatchesModel';
import { DailyDayModal } from './DailyDayModal';
import { DailyKanbanModal, WorkPicker, boardName, dailyBoards, statusLabel } from './DailyKanban';
import { workspaceLabel, type Workspace } from '../development/workModel';
import { DailyEntries, type Draft } from './DailyEntries';
import { TaskModal } from '../development/TaskModal';
import { DailyProjectDrawer } from './DailyProjectDrawer';
import { DailyConfigModal, type ConfigTab } from './DailyConfigModal';
import { DayPicker, MenuList, MultiFilter, PeoplePicker, Popover, ProjectPicker, TagPicker, anchorOf, type Anchor, type FilterOption } from './DailyPopovers';

interface Prefs { mode: CalendarMode; compact: boolean; mini: boolean; group: DailyGroup; sort: DailySort; view: DailyView }
const PREFS_KEY = 'gaas.visao-daily.prefs';
const DEFAULT_PREFS: Prefs = { mode: 'topics', compact: false, mini: true, group: 'day', sort: 'asc', view: 'all' };
/**
 * Decisão do Pablo (13/11/2026): a tela sempre abre com os mais antigos primeiro e os dias recolhidos;
 * trocar a ordem vale só até sair. "Que eu acompanho" saiu da barra, então preferência antiga vira "Tudo".
 */
const readPrefs = (): Prefs => {
  let stored: Partial<Prefs> = {};
  try { stored = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { /* preferência local */ }
  // "metric" (Emissões B2C | Cartões CRM) virou "mode" (Tópicos | Resultados) em 16/11/2026.
  const { metric: _old, ...rest } = stored as Partial<Prefs> & { metric?: string };
  const prefs: Prefs = { ...DEFAULT_PREFS, ...rest, sort: DEFAULT_PREFS.sort };
  if (prefs.mode !== 'topics' && prefs.mode !== 'dispatches' && prefs.mode !== 'results') prefs.mode = 'topics';
  return prefs.view === 'mine' ? { ...prefs, view: 'all' } : prefs;
};

type Pop =
  | { kind: 'filter'; key: FilterKey; anchor: Anchor } | { kind: 'sort'; anchor: Anchor } | { kind: 'group'; anchor: Anchor }
  | { kind: 'project' | 'tag' | 'people' | 'menu' | 'more' | 'move' | 'copy' | 'work' | 'partners'; entryId: string; anchor: Anchor } | { kind: 'add'; day: string; anchor: Anchor }
  | { kind: 'create'; entryId: string; parentId: string | null; anchor: Anchor };
type Toast = { text: string; undo?: () => Promise<void> } | null;
const FILTER_LABELS: [FilterKey, string][] = [['frentes', 'Frente'], ['projects', 'Projeto'], ['partners', 'Parceiro'], ['people', 'Pessoa'], ['tags', 'Tag']];

export function DailyWorkspace() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const today = useMemo(saoPauloToday, []);
  const [cfg, setCfg] = useState<DailyLoad | null>(null);
  const [loadError, setLoadError] = useState('');
  const [ym, setYm] = useState({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) });
  const [selected, setSelected] = useState(today);
  const [byMonth, setByMonth] = useState<Record<string, DailyEntry[]>>({});
  /** Janela da Tarefa aberta por cima da Daily (a mesma de Tarefas e acompanhamento). */
  const [taskOpen, setTaskOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get('task'));
  const [b2c, setB2c] = useState<Map<string, B2cDay>>(new Map());
  const [crm, setCrm] = useState<Map<string, CrmCell[]>>(new Map());
  const loaded = useRef(new Set<string>());
  const [listMonths, setListMonths] = useState<string[]>([monthKey(today)]);
  const [earliest, setEarliest] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ b2c: string | null; crm: string | null }>({ b2c: null, crm: null });
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  const showDispatches = prefs.mode === 'dispatches';
  const dispatch = useDailyDispatches(showDispatches, ym.y, ym.m, today);
  const [filters, setFilters] = useState<DailyFilters>(emptyDailyFilters);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [allCollapsed, setAllCollapsed] = useState(true);
  const [hoverProject, setHoverProject] = useState<string | null>(null);
  const [tip, setTip] = useState<{ day: string; x: number; y: number } | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [drawerKey, setDrawerKey] = useState(0);
  const [config, setConfig] = useState<ConfigTab | null>(null);
  // Nome das campanhas do board ligadas aos projetos (Estrutura CRM).
  const [campaigns, setCampaigns] = useState<Map<string, string>>(new Map());
  useEffect(() => { void loadBoardCampaigns().then(cs => setCampaigns(new Map(cs.map(c => [c.id, c.title])))); }, []);
  const [toast, setToast] = useState<Toast>(null);
  // Destaque de um dia só, modal do dia e kanban (16/11/2026).
  const [pin, setPin] = useState<DayPin | null>(null);
  const [dayModal, setDayModal] = useState<DayPin | null>(null);
  const [kanban, setKanban] = useState<{ boardId: string; focusWorkId: string | null } | null>(null);
  const [works, setWorks] = useState<DailyWork[]>([]);
  const [initiativeList, setInitiativeList] = useState<DailyInitiative[]>([]);
  const [mentionsRaw, setMentionsRaw] = useState<EntryLite[]>([]);
  const [recentRaw, setRecentRaw] = useState<EntryLite[]>([]);
  const reloadWorks = useCallback(async () => {
    const [w, i, m] = await Promise.all([loadWorks().catch(() => [] as DailyWork[]), loadInitiativesFull().catch(() => [] as DailyInitiative[]), loadWorkMentions().catch(() => [] as EntryLite[])]);
    setWorks(w); setInitiativeList(i); setMentionsRaw(m);
  }, []);
  useEffect(() => { void reloadWorks(); void loadEntriesLite(addDays(today, -90), today).then(setRecentRaw).catch(() => undefined); }, [reloadWorks, today]);
  const [scrollTo, setScrollTo] = useState<{ day: string; key: number } | null>(null);
  const [present, setPresent] = useState(false);
  const [calHeight, setCalHeight] = useState(760);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const dragging = useRef<{ ids: string[]; from: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const calRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number>();
  const vp = useBoardViewport('gaas.visao-daily.view', Boolean(cfg));
  const mini = useBoardChrome(vp, { ready: Boolean(cfg), mini: prefs.mini && !present, deps: [prefs.compact, present] });

  useEffect(() => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* preferência local */ } }, [prefs]);
  const showToast = useCallback((text: string, undo?: () => Promise<void>) => {
    setToast({ text, undo }); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  /* ---------- carga ---------- */
  const reloadConfig = useCallback(async () => {
    try { setCfg(await loadDailyConfig()); setLoadError(''); }
    catch { setLoadError('Não foi possível carregar a Visão Daily. Confira a conexão e tente de novo.'); }
  }, []);
  const ensureMonth = useCallback(async (mk: string, force = false) => {
    if (!force && loaded.current.has(mk)) return;
    loaded.current.add(mk);
    const [y, m] = mk.split('-').map(Number), start = monthStart(y, m), end = monthEnd(y, m);
    try {
      const [entries, b, c] = await Promise.all([loadEntries(start, end), loadB2c(start, end).catch(() => []), loadCrm(start, end).catch(() => [])]);
      setByMonth(prev => ({ ...prev, [mk]: entries }));
      setB2c(prev => { const n = new Map(prev); b.forEach(d => n.set(d.day, d)); return n; });
      setCrm(prev => { const n = new Map(prev); for (const k of [...n.keys()]) if (monthKey(k) === mk) n.delete(k); c.forEach(cell => n.set(cell.day, [...(n.get(cell.day) || []), cell])); return n; });
    } catch { loaded.current.delete(mk); showToast('Não foi possível carregar os registros desse mês.'); }
  }, [showToast]);
  useEffect(() => {
    void reloadConfig();
    void loadEarliestDay().then(setEarliest);
    void loadFreshness().then(setFresh).catch(() => undefined);
  }, [reloadConfig]);
  const calMonth = `${ym.y}-${String(ym.m).padStart(2, '0')}`;
  useEffect(() => { void ensureMonth(calMonth); }, [calMonth, ensureMonth]);
  // A comparação com o mesmo dia da semana olha até 4 semanas para trás: carrega o mês anterior também.
  useEffect(() => { if (prefs.mode === 'results') void ensureMonth(previousMonthKey(calMonth)); }, [prefs.mode, calMonth, ensureMonth]);
  useEffect(() => {
    if (!pin || dayModal || kanban) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPin(null); };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, [pin, dayModal, kanban]);
  useEffect(() => { listMonths.forEach(mk => void ensureMonth(mk)); }, [listMonths, ensureMonth]);
  const reloadEntries = useCallback(async () => {
    const months = [...loaded.current]; loaded.current.clear();
    await Promise.all(months.map(mk => ensureMonth(mk, true)));
    setDrawerKey(k => k + 1);
  }, [ensureMonth]);
  const fail = useCallback((e: unknown) => {
    showToast(friendlyDailyError(e));
    const msg = String((e as { message?: string })?.message || e);
    if (msg.includes('revision_conflict')) { void reloadConfig(); void reloadEntries(); }
  }, [reloadConfig, reloadEntries, showToast]);

  /* ---------- derivados ---------- */
  const projects = useMemo(() => new Map((cfg?.projects || []).map(p => [p.id, p])), [cfg]);
  const frentes = useMemo(() => new Map((cfg?.frentes || []).map(f => [f.key, f])), [cfg]);
  const partners = useMemo(() => new Map((cfg?.partners || []).map(p => [p.key, p])), [cfg]);
  const tags = useMemo(() => new Map((cfg?.tags || []).map(t => [t.key, t])), [cfg]);
  const people = useMemo(() => new Map((cfg?.people || []).map(p => [p.id, p])), [cfg]);
  const canEdit = Boolean(cfg?.canEdit);
  const all = useMemo(() => Object.values(byMonth).flat(), [byMonth]);
  const ctx = useMemo(() => ({ projects, filters, view: prefs.view, today, me }), [projects, filters, prefs.view, today, me]);
  const calendarEntries = useMemo(() => all.filter(e => entryVisible(e, ctx, true)), [all, ctx]);
  const inList = useMemo(() => all.filter(e => listMonths.includes(monthKey(e.day))), [all, listMonths]);
  const listEntries = useMemo(() => inList.filter(e => entryVisible(e, ctx)), [inList, ctx]);
  const frenteOrder = useMemo(() => (cfg?.frentes || []).map(f => f.key), [cfg]);
  const groups = useMemo(() => groupEntries(listEntries, prefs.group, prefs.sort, projects, frenteOrder), [listEntries, prefs.group, prefs.sort, projects, frenteOrder]);
  const prevMonth = useMemo(() => { const p = previousMonthKey(listMonths[listMonths.length - 1]); return earliest && p >= monthKey(earliest) ? p : null; }, [listMonths, earliest]);
  const projectColor = dailyTopicColor;
  const projectNames = useMemo(() => new Map([...projects.values()].map(p => [p.id, p.name])), [projects]);
  const monthStats = useMemo(() => projectMonthStats(all, calMonth, projectNames), [all, calMonth, projectNames]);
  const worksById = useMemo(() => new Map(works.map(w => [w.id, w])), [works]);
  const initiatives = useMemo(() => new Map(initiativeList.map(i => [i.id, i])), [initiativeList]);
  const boards = useMemo(() => dailyBoards(initiativeList, cfg?.projects || []), [initiativeList, cfg]);
  /** Registros leves recentes + o que já está carregado (que vale mais, porque reflete as edições da sessão). */
  const mergeLite = useCallback((raw: EntryLite[], filter: (e: DailyEntry) => boolean) => {
    const m = new Map(raw.map(e => [e.id, e]));
    for (const e of all) { if (filter(e)) m.set(e.id, { id: e.id, day: e.day, project_id: e.project_id, body: e.body, work_ids: e.work_ids || [] }); else m.delete(e.id); }
    return [...m.values()];
  }, [all]);
  const mentions = useMemo(() => mergeLite(mentionsRaw, e => (e.work_ids || []).length > 0), [mergeLite, mentionsRaw]);
  const stale = useMemo(() => staleProjects(cfg?.projects || [], works, mergeLite(recentRaw, () => true), today), [cfg, works, mergeLite, recentRaw, today]);
  const monthB2c = useMemo(() => [...b2c.values()].filter(d => monthKey(d.day) === calMonth).reduce((a, d) => a + (d.emissions || 0), 0), [b2c, calMonth]);
  const monthCrm = useMemo(() => [...crm.entries()].filter(([d]) => monthKey(d) === calMonth).reduce((a, [, cells]) => a + (crmForDay(cells, cfg?.partners || [], filters.partners) || 0), 0), [crm, calMonth, cfg, filters.partners]);
  const staleOutside = useMemo(() => [...stale.entries()].filter(([id]) => !monthStats.some(s => s.projectId === id) && projects.has(id)), [stale, monthStats, projects]);
  const monthFrentes = useMemo(() => new Set(monthStats.map(s => projects.get(s.projectId)?.frente_key).filter(Boolean)).size, [monthStats, projects]);

  useLayoutEffect(() => {
    const el = calRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setCalHeight(el.offsetHeight)); ro.observe(el); return () => ro.disconnect();
  }, [cfg]);

  /* ---------- navegação ---------- */
  const goToDay = useCallback((day: string) => {
    setSelected(day);
    setPrefs(p => {
      const [ws, we] = weekRange(today);
      const keep = p.view === 'all' || p.view === 'mine' || (p.view === 'today' && day === today) || (p.view === 'week' && day >= ws && day <= we);
      return { ...p, group: 'day', view: keep ? p.view : 'all' };
    });
    const mk = monthKey(day);
    setListMonths(prev => {
      if (prev.includes(mk)) return prev;
      const out = [...prev];
      if (mk > out[0]) { let k = out[0]; while (k < mk) { k = nextMonthKey(k); out.unshift(k); } }
      else { let k = out[out.length - 1]; while (k > mk) { k = previousMonthKey(k); out.push(k); } }
      return out;
    });
    setCollapsed(c => ({ ...c, [day]: false }));
    setScrollTo({ day, key: Date.now() });
  }, [today]);
  // Link direto para um dia (?day=aaaa-mm-dd), usado pela triagem de registros em Tarefas.
  useEffect(() => {
    const d = new URLSearchParams(window.location.search).get('day');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) goToDay(d);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const moveMonth = (delta: number | 'today') => {
    if (delta === 'today') { setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }); goToDay(today); return; }
    setYm(({ y, m }) => { const t = m + delta; return { y: y + Math.floor((t - 1) / 12), m: ((t - 1) % 12 + 12) % 12 + 1 }; });
  };

  /* ---------- mutações ---------- */
  const putEntry = useCallback((saved: DailyEntry) => setByMonth(prev => {
    const next: Record<string, DailyEntry[]> = {};
    for (const [k, list] of Object.entries(prev)) next[k] = list.filter(e => e.id !== saved.id);
    if (!saved.deleted_at) { const mk = monthKey(saved.day); next[mk] = [...(next[mk] || []), saved]; }
    return next;
  }), []);
  const patchEntry = useCallback(async (e: DailyEntry, body: Record<string, unknown>, label: string) => {
    const raw = e as unknown as Record<string, unknown>;
    const before = Object.fromEntries(Object.keys(body).map(k => [k, raw[k]]));
    try {
      const saved = await saveEntry(e.id, e.revision, body);
      putEntry(saved); setDrawerKey(k => k + 1);
      showToast(label, async () => { try { putEntry(await saveEntry(saved.id, saved.revision, before)); setToast(null); setDrawerKey(k => k + 1); } catch (err) { fail(err); } });
    } catch (err) { fail(err); }
  }, [fail, putEntry, showToast]);
  const deleteEntry = useCallback(async (e: DailyEntry) => {
    try {
      putEntry(await saveEntry(e.id, e.revision, { deleted: true }));
      showToast('Registro excluído', async () => {
        try { putEntry(await saveEntry(null, null, { day: e.day, project_id: e.project_id, body: e.body, tag_keys: e.tag_keys, responsible_id: e.responsible_id, follower_ids: e.follower_ids, position: e.position, partner_keys: e.partner_keys || [], work_ids: e.work_ids || [] })); setToast(null); }
        catch (err) { fail(err); }
      });
    } catch (err) { fail(err); }
  }, [fail, putEntry, showToast]);
  /* ---------- arrastar entre dias ---------- */
  const dropEntries = useCallback(async (ids: string[], from: string, day: string, copy: boolean) => {
    const list = ids.map(id => all.find(e => e.id === id)).filter((e): e is DailyEntry => Boolean(e));
    if (!list.length || (!copy && day === from)) return;
    void ensureMonth(monthKey(day));
    const label = (n: number, verb: string) => `${n} ${n === 1 ? 'registro' : 'registros'} ${verb} para ${WEEKDAYS[weekday(day)]}, ${brDate(day)}`;
    try {
      if (copy) {
        const created: DailyEntry[] = [];
        for (const e of list) {
          const saved = await saveEntry(null, null, { day, project_id: e.project_id, body: e.body, tag_keys: e.tag_keys, responsible_id: e.responsible_id, follower_ids: e.follower_ids, partner_keys: e.partner_keys || [] });
          putEntry(saved); created.push(saved);
        }
        showToast(label(created.length, created.length === 1 ? 'copiado' : 'copiados'), async () => {
          try { for (const c of created) putEntry(await saveEntry(c.id, c.revision, { deleted: true })); setToast(null); } catch (err) { fail(err); }
        });
      } else {
        const moved: [DailyEntry, string][] = [];
        for (const e of list) { const saved = await saveEntry(e.id, e.revision, { day }); putEntry(saved); moved.push([saved, e.day]); }
        showToast(label(moved.length, moved.length === 1 ? 'movido' : 'movidos'), async () => {
          try { for (const [m, back] of moved) putEntry(await saveEntry(m.id, m.revision, { day: back })); setToast(null); } catch (err) { fail(err); }
        });
      }
      setSelected(day); setDrawerKey(k => k + 1);
    } catch (err) { fail(err); }
  }, [all, ensureMonth, fail, putEntry, showToast]);
  const startDrag = (ids: string[], from: string, e: React.DragEvent) => {
    if (!canEdit || !ids.length) { e.preventDefault(); return; }
    dragging.current = { ids, from }; setTip(null); setPop(null);
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', ids.join(','));
    (e.currentTarget as HTMLElement).classList.add('dragging');
  };
  const overDay = (day: string, e: React.DragEvent) => {
    if (!dragging.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.ctrlKey || e.altKey || e.metaKey ? 'copy' : 'move';
    if (dropDay !== day) setDropDay(day);
  };
  const dropOnDay = (day: string, e: React.DragEvent) => {
    const d = dragging.current; if (!d) return;
    e.preventDefault(); dragging.current = null; setDropDay(null);
    void dropEntries(d.ids, d.from, day, e.ctrlKey || e.altKey || e.metaKey);
  };
  const endDrag = () => { dragging.current = null; setDropDay(null); document.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging')); };

  /** Copia um registro para outro dia e já abre o texto da cópia para editar. */
  const copyEntry = useCallback(async (e: DailyEntry, day: string) => {
    try {
      const saved = await saveEntry(null, null, { day, project_id: e.project_id, body: e.body, tag_keys: e.tag_keys, responsible_id: e.responsible_id, follower_ids: e.follower_ids, partner_keys: e.partner_keys || [] });
      putEntry(saved); goToDay(day); setDrawerKey(k => k + 1);
      // A cópia nunca leva o vínculo com Tarefas: duplicar não pode criar trabalho nem citação por acidente.
      const linked = (e.work_ids || []).length ? ' (sem o vínculo com a Tarefa; vincule de novo se for o mesmo trabalho)' : '';
      showToast(`Registro copiado para ${WEEKDAYS[weekday(day)]}, ${brDate(day)}${linked}`, async () => {
        try { putEntry(await saveEntry(saved.id, saved.revision, { deleted: true })); setToast(null); } catch (err) { fail(err); }
      });
      // A linha da cópia só existe depois que o dia abre na lista (às vezes um mês novo carrega antes).
      let tries = 0;
      const edit = () => {
        const el = document.querySelector<HTMLElement>(`[data-entry="${saved.id}"] .txt`);
        if (el) { el.click(); return; }
        if (++tries < 20) window.setTimeout(edit, 100);
      };
      window.setTimeout(edit, 60);
    } catch (err) { fail(err); }
  }, [fail, goToDay, putEntry, showToast]);
  const createEntry = useCallback(async (d: Draft, text: string) => {
    try {
      const saved = await saveEntry(null, null, { day: d.day, project_id: d.projectId, body: text, responsible_id: me, follower_ids: [],
        ...(d.workIds?.length ? { work_ids: d.workIds } : {}), ...(d.partnerKeys?.length ? { partner_keys: d.partnerKeys } : {}) });
      putEntry(saved); setDraft(null); setPin(null);
      setYm({ y: Number(saved.day.slice(0, 4)), m: Number(saved.day.slice(5, 7)) });
      goToDay(saved.day); setDrawerKey(k => k + 1); showToast(d.workIds?.length ? 'Registro salvo, vinculado às mesmas Tarefas' : 'Registro salvo');
    } catch (err) { fail(err); }
  }, [fail, goToDay, me, putEntry, showToast]);
  /** Renomeia, arquiva ou cria pessoa só com nome (aba Pessoas da configuração). */
  const savePersonProps = useCallback(async (person: DailyPerson | null, body: Record<string, unknown>) => {
    try {
      const saved = await saveWorkPerson(person?.id ?? null, person?.revision ?? null, body);
      setCfg(c => c && { ...c, people: saved.archived ? c.people.map(x => (x.id === saved.id ? { ...x, archived: true, revision: saved.revision } : x))
        : (c.people.some(x => x.id === saved.id) ? c.people.map(x => (x.id === saved.id ? { ...x, name: saved.name, revision: saved.revision, archived: false } : x)) : [...c.people, { id: saved.id, name: saved.name, has_account: false, revision: saved.revision }]) });
    } catch (err) {
      const m = String((err as { message?: string })?.message || '');
      showToast(m.includes('person_name_taken') ? 'Já existe alguém com esse nome na lista.' : m.includes('revision_conflict') ? 'Alguém mudou essa pessoa antes de você. Reabra a configuração.' : 'Não foi possível salvar a pessoa.');
    }
  }, [showToast]);
  /** Quando a pessoa ganha conta: registros e Tarefas passam a apontar para a conta. */
  const linkPerson = useCallback(async (person: DailyPerson, memberId: string) => {
    try {
      const r = await linkWorkPerson(person.id, memberId);
      setCfg(c => c && { ...c, people: c.people.filter(x => x.id !== person.id) });
      await reloadEntries(); void reloadWorks();
      showToast(`${person.name} ligada à conta: ${r.daily_entries} registro(s) e ${r.tasks} Tarefa(s) atualizados`);
    } catch (err) { showToast(String((err as { message?: string })?.message || '').includes('person_archived') ? 'Essa pessoa está arquivada. Desarquive antes de ligar à conta.' : 'Não foi possível ligar a pessoa à conta.'); }
  }, [showToast, reloadWorks, reloadEntries]);
  /** Pessoa só com nome: entra na lista na hora e já pode ser responsável ou seguidora. */
  const createPerson = useCallback(async (name: string): Promise<string | null> => {
    try {
      const saved = await saveWorkPerson(null, null, { name });
      setCfg(c => c && { ...c, people: [...c.people, { id: saved.id, name: saved.name, has_account: false, revision: saved.revision }].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) });
      showToast(`${saved.name} entrou na lista (sem conta no GaaS)`);
      return saved.id;
    } catch (err) {
      showToast(String((err as { message?: string })?.message || '').includes('person_name_taken') ? 'Já existe alguém com esse nome na lista.' : 'Não foi possível adicionar a pessoa.');
      return null;
    }
  }, [showToast]);
  const putProject = (saved: DailyProject) => setCfg(c => c && { ...c, projects: c.projects.some(p => p.id === saved.id) ? c.projects.map(p => (p.id === saved.id ? saved : p)) : [...c.projects, saved] });
  const createProject = useCallback(async (name: string): Promise<string | null> => {
    const frente = cfg?.frentes.find(f => !f.archived);
    if (!frente) { showToast('Crie uma frente antes do primeiro projeto.'); setConfig('frente'); return null; }
    try { const saved = await saveProject(null, null, { name, frente_key: frente.key }); putProject(saved); showToast(`Projeto criado em ${frente.name}. Troque a frente na página do projeto.`); return saved.id; }
    catch (err) { fail(err); return null; }
  }, [cfg, fail, showToast]);
  const saveProjectProps = useCallback(async (p: DailyProject | null, body: Record<string, unknown>) => {
    try { putProject(await saveProject(p?.id ?? null, p?.revision ?? null, body)); }
    catch (err) { fail(err); }
  }, [fail]);
  const merge = useCallback(async (from: DailyProject, into: DailyProject) => {
    try { const r = await mergeProjects(from.id, into.id); await reloadConfig(); await reloadEntries(); showToast(`${r.moved} registros passaram para ${into.name}`); }
    catch (err) { fail(err); }
  }, [fail, reloadConfig, reloadEntries, showToast]);
  const saveOpt = useCallback(async (kind: 'frente' | 'partner' | 'tag', key: string | null, body: Record<string, unknown>): Promise<string | null> => {
    try {
      const saved = await saveOption<DailyFrente | DailyPartner | DailyTag>(kind, key, body);
      const field = kind === 'frente' ? 'frentes' : kind === 'partner' ? 'partners' : 'tags';
      setCfg(c => {
        if (!c) return c;
        const list = c[field] as (DailyFrente | DailyPartner | DailyTag)[];
        const next = list.some(x => x.key === saved.key) ? list.map(x => (x.key === saved.key ? saved : x)) : [...list, saved];
        return { ...c, [field]: next };
      });
      return saved.key;
    } catch (err) { fail(err); return null; }
  }, [fail]);

  /* ---------- destaque, modal do dia e kanban ---------- */
  /** Mostra um tópico de um dia no calendário (só aquele dia). Clicar de novo no mesmo tópico desliga. */
  const pinTopic = useCallback((day: string, projectId: string) => {
    setPin(cur => (cur && cur.day === day && cur.projectId === projectId ? null : { day, projectId }));
    setYm({ y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)) });
    setSelected(day);
  }, []);
  const openDay = useCallback((day: string, projectId: string) => {
    void ensureMonth(monthKey(day));
    setTip(null); setPop(null); setDayModal({ day, projectId }); setPin({ day, projectId });
    setYm({ y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)) });
  }, [ensureMonth]);
  const closeDay = useCallback(() => { setDayModal(null); setPin(null); }, []);
  const openKanban = useCallback((boardId: string, focusWorkId: string | null) => { setPop(null); setKanban({ boardId, focusWorkId }); }, []);
  const saveWorkFromBoard = useCallback(async (w: DailyWork | null, body: Record<string, unknown>) => {
    const saved = await saveWork(w?.id ?? null, w?.revision ?? null, body);
    setWorks(list => (list.some(x => x.id === saved.id) ? list.map(x => (x.id === saved.id ? { ...x, ...saved } : x)) : [saved, ...list]));
    showToast(w ? `"${saved.title}" foi para ${statusLabel(saved.status)}` : `Tarefa "${saved.title}" criada`);
    return saved;
  }, [showToast]);
  const toggleWork = useCallback((e: DailyEntry, workId: string) => {
    const cur = e.work_ids || [], on = cur.includes(workId), w = worksById.get(workId);
    void patchEntry(e, { work_ids: on ? cur.filter(x => x !== workId) : [...cur, workId] }, on ? 'Registro desvinculado da Tarefa' : `Registro vinculado a "${w?.title || 'Tarefa'}"`);
  }, [patchEntry, worksById]);
  /** Título sugerido pelo registro (primeira linha); a pessoa revisa na janelinha antes de confirmar. */
  const titleFromEntry = (e: DailyEntry) => {
    const first = e.body.split('\n')[0].replace(/\s+/g, ' ').trim();
    return first.length > 120 ? first.slice(0, 117).trimEnd() + '…' : first;
  };
  /** Campos que a Tarefa herda do registro: projeto, frente, BU/parceiro, responsável e a origem. */
  const inheritFromEntry = (e: DailyEntry) => {
    const pr = projects.get(e.project_id);
    return {
      front_key: pr?.frente_key, project_ids: pr ? [pr.id] : [], partner_keys: (e.partner_keys || []).length ? e.partner_keys : pr?.partner_keys || [],
      owner_label: e.responsible_id ? people.get(e.responsible_id)?.name || null : null,
      details: { origin_entry_id: e.id, origin_day: e.day },
    };
  };
  /** Vincula a Tarefa recém-criada ao registro; se o registro mudou no meio, relê e tenta de novo (a Tarefa não fica órfã). */
  const attachWork = async (e: DailyEntry, workId: string) => {
    try { putEntry(await saveEntry(e.id, e.revision, { work_ids: [...new Set([...(e.work_ids || []), workId])] })); }
    catch (err) {
      if (!String((err as { message?: string })?.message || '').includes('revision_conflict')) throw err;
      const fresh = await loadEntry(e.id);
      putEntry(await saveEntry(fresh.id, fresh.revision, { work_ids: [...new Set([...(fresh.work_ids || []), workId])] }));
    }
  };
  /** Cria Tarefa nova (card próprio no Kanban da frente) a partir do registro e já vincula os dois. */
  const createWorkFromEntry = useCallback(async (e: DailyEntry, title: string) => {
    setPop(null);
    const pr = projects.get(e.project_id), ini = pr?.initiative_id ? initiatives.get(pr.initiative_id) : undefined;
    try {
      const saved = await saveWork(null, null, {
        title, ...inheritFromEntry(e), ...(ini ? { initiative_id: ini.id, area: workspaceLabel(ini.workspace as Workspace) } : {}),
        description: `Criada a partir do registro de ${brDate(e.day)} na Visão Daily (${pr?.name}).`,
      });
      setWorks(list => [saved, ...list]);
      await attachWork(e, saved.id);
      showToast(`Tarefa criada${ini ? ` em ${ini.title}` : ''} e vinculada ao registro`);
    } catch (err) { fail(err); }
  }, [fail, initiatives, people, projects, putEntry, showToast]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Cria Sub Tarefa numa Tarefa existente a partir do registro e já vincula o registro a ela. */
  const createSubFromEntry = useCallback(async (e: DailyEntry, parentId: string, title: string) => {
    setPop(null);
    const parent = worksById.get(parentId);
    try {
      const { owner_label, details } = inheritFromEntry(e);
      const sub = await createSubWork(parentId, { title, owner_label, details });
      setWorks(list => [sub, ...list]);
      await attachWork(e, sub.id);
      showToast(`Sub Tarefa criada em "${parent?.title || 'Tarefa'}" e vinculada ao registro`);
    } catch (err) { fail(err); }
  }, [fail, people, projects, putEntry, showToast, worksById]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- popovers ---------- */
  const entryOf = (id: string) => all.find(e => e.id === id);
  const openAdd = (day: string, el: HTMLElement, projectId?: string) => {
    if (!canEdit) return;
    if (projectId) { setDraft({ day, projectId }); return; }
    setPop({ kind: 'add', day, anchor: anchorOf(el) });
  };
  const filterOptions = (key: FilterKey): FilterOption[] => {
    if (key === 'frentes') return (cfg?.frentes || []).filter(f => !f.archived).map(f => ({ key: f.key, label: f.name, color: f.color }));
    if (key === 'projects') return (cfg?.projects || []).filter(p => !p.archived).map(p => ({ key: p.id, label: p.name, color: projectColor(p.id) }));
    if (key === 'partners') return (cfg?.partners || []).filter(p => !p.archived).map(p => ({ key: p.key, label: p.name, color: p.color }));
    if (key === 'people') return (cfg?.people || []).filter(p => !p.archived).map(p => ({ key: p.id, label: p.name + (p.id === me ? ' (você)' : ''), color: '#0e7490' }));
    return (cfg?.tags || []).filter(t => !t.archived).map(t => ({ key: t.key, label: '#' + t.name, color: t.color }));
  };
  const filterLabels = useMemo(() => FILTER_LABELS.map(([key, label]) => ({
    key, label, names: new Map<string, string>(key === 'frentes' ? [...frentes.values()].map(f => [f.key, f.name]) : key === 'projects' ? [...projects.values()].map(p => [p.id, p.name])
      : key === 'partners' ? [...partners.values()].map(p => [p.key, p.name]) : key === 'people' ? [...people.values()].map(p => [p.id, p.name]) : [...tags.values()].map(t => [t.key, '#' + t.name])),
  })), [frentes, projects, partners, people, tags]);

  const renderPop = () => {
    if (!pop || !cfg) return null;
    const close = () => setPop(null);
    if (pop.kind === 'filter') {
      return <Popover anchor={pop.anchor} onClose={close}><MultiFilter label={FILTER_LABELS.find(f => f[0] === pop.key)![1]} options={filterOptions(pop.key)} selected={filters[pop.key]}
        onToggle={k => setFilters(f => ({ ...f, [pop.key]: f[pop.key].includes(k) ? f[pop.key].filter(x => x !== k) : [...f[pop.key], k] }))} onClear={() => setFilters(f => ({ ...f, [pop.key]: [] }))} /></Popover>;
    }
    if (pop.kind === 'sort') return <Popover anchor={pop.anchor} width={230} onClose={close}><MenuList items={([['desc', 'Mais recentes primeiro'], ['asc', 'Mais antigos primeiro']] as [DailySort, string][]).map(([k, l]) => ({ icon: <ArrowDownUp />, label: l, current: prefs.sort === k, onClick: () => { setPrefs(p => ({ ...p, sort: k })); close(); } }))} /></Popover>;
    if (pop.kind === 'group') {
      return <Popover anchor={pop.anchor} width={260} onClose={close}><MenuList title="Agrupar registros" items={([['day', 'Dia', 'Como a daily acontece', <CalendarDays key="d" />], ['project', 'Projeto', 'A evolução de cada projeto no tempo', <FolderKanban key="p" />], ['frente', 'Frente', 'Tudo de uma frente junto', <Layers key="f" />]] as [DailyGroup, string, string, React.ReactNode][])
        .map(([k, l, h, i]) => ({ icon: i, label: l, hint: h, current: prefs.group === k, onClick: () => { setPrefs(p => ({ ...p, group: k })); setCollapsed({}); close(); } }))} /></Popover>;
    }
    if (pop.kind === 'add') {
      return <Popover anchor={pop.anchor} width={300} onClose={close}>
        <label className="dv-topic-date">
          <span>Data do tópico</span>
          <input type="date" value={pop.day} required onChange={event => {
            const day = event.currentTarget.value;
            if (day) setPop({ ...pop, day });
          }} />
        </label>
        <ProjectPicker projects={cfg.projects} frentes={frentes} recent={recentProjects(all, pop.day)}
        onPick={id => { setDraft({ day: pop.day, projectId: id }); close(); }}
        onCreate={async name => { const id = await createProject(name); if (id) setDraft({ day: pop.day, projectId: id }); close(); }}
        onConfig={() => { close(); setConfig('project'); }} /></Popover>;
    }
    const e = entryOf(pop.entryId); if (!e) return null;
    if (pop.kind === 'project') {
      return <Popover anchor={pop.anchor} width={300} onClose={close}><ProjectPicker projects={cfg.projects} frentes={frentes} recent={recentProjects(all, e.day)} current={e.project_id}
        onPick={id => { close(); if (id !== e.project_id) void patchEntry(e, { project_id: id }, `Movido para ${projects.get(id)?.name}`); }}
        onCreate={async name => { close(); const id = await createProject(name); if (id) void patchEntry(e, { project_id: id }, `Movido para ${name}`); }}
        onConfig={() => { close(); setConfig('project'); }} /></Popover>;
    }
    if (pop.kind === 'tag') {
      return <Popover anchor={pop.anchor} width={260} onClose={close}><TagPicker tags={cfg.tags} selected={e.tag_keys}
        onToggle={k => void patchEntry(e, { tag_keys: e.tag_keys.includes(k) ? e.tag_keys.filter(x => x !== k) : [...e.tag_keys, k] }, 'Tags atualizadas')}
        onCreate={async name => { const k = await saveOpt('tag', null, { name }); if (k) void patchEntry(e, { tag_keys: [...e.tag_keys, k] }, `Tag #${name} criada`); }}
        onConfig={() => { close(); setConfig('tag'); }} /></Popover>;
    }
    if (pop.kind === 'work') {
      const ini = projects.get(e.project_id)?.initiative_id || null;
      return <Popover anchor={pop.anchor} width={340} onClose={close}><WorkPicker works={works} initiativeId={ini} initiatives={initiatives} selected={e.work_ids || []} today={today}
        onToggle={id => toggleWork(e, id)} onCreate={canEdit ? () => setPop({ kind: 'create', entryId: e.id, parentId: null, anchor: pop.anchor }) : undefined} onCreateSub={canEdit ? id => setPop({ kind: 'create', entryId: e.id, parentId: id, anchor: pop.anchor }) : undefined} /></Popover>;
    }
    if (pop.kind === 'create') {
      const pr = projects.get(e.project_id), parent = pop.parentId ? worksById.get(pop.parentId) : undefined, parentId = pop.parentId;
      return <Popover anchor={pop.anchor} width={340} onClose={close}><CreateFromEntry key={e.id + (parentId || '')} suggestion={titleFromEntry(e)}
        what={parent ? `Sub Tarefa em "${parent.title}"` : 'card a partir do registro'} where={[frentes.get(pr?.frente_key || '')?.name, pr?.name].filter(Boolean).join(' › ')}
        onCancel={close} onCreate={title => void (parentId ? createSubFromEntry(e, parentId, title) : createWorkFromEntry(e, title))} /></Popover>;
    }
    if (pop.kind === 'people') {
      return <Popover anchor={pop.anchor} width={330} onClose={close}><PeoplePicker people={cfg.people.filter(p => !p.archived)} me={me} responsible={e.responsible_id} followers={e.follower_ids} subject={e.body}
        onChange={(r, f) => void patchEntry(e, { responsible_id: r, follower_ids: f }, 'Pessoas atualizadas')}
        onCreate={createPerson} /></Popover>;
    }
    if (pop.kind === 'move') {
      return <Popover anchor={pop.anchor} width={260} onClose={close}><DayPicker value={e.day} title="Mover para o dia" shortcuts={[['Hoje', today], ['Próximo dia útil', nextWorkday(e.day)], ['+1 semana', addDays(e.day, 7)]]}
        onPick={day => { close(); if (day !== e.day) { void patchEntry(e, { day }, `Movido para ${brDate(day)}`); goToDay(day); } }} /></Popover>;
    }
    if (pop.kind === 'partners') {
      const pr = projects.get(e.project_id);
      const keys = pr?.partner_keys?.length ? pr.partner_keys : (cfg.partners || []).filter(x => !x.archived).map(x => x.key);
      const options = (cfg.partners || []).filter(x => keys.includes(x.key) || (e.partner_keys || []).includes(x.key)).map(x => ({ key: x.key, label: x.name, color: x.color }));
      const cur = e.partner_keys || [];
      return <Popover anchor={pop.anchor} width={260} onClose={close}><MultiFilter label="BU/parceiro do registro" options={options} selected={cur}
        onToggle={k => void patchEntry(e, { partner_keys: cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k] }, 'BU/parceiro do registro atualizado')}
        onClear={() => void patchEntry(e, { partner_keys: [] }, 'Registro vale para o projeto todo')} /></Popover>;
    }
    if (pop.kind === 'copy') {
      return <Popover anchor={pop.anchor} width={260} onClose={close}><DayPicker value={e.day} title="Copiar para o dia" shortcuts={[['Hoje', today], ['Próximo dia útil', nextWorkday(e.day)], ['+1 semana', addDays(e.day, 7)]]}
        confirmLabel="Copiar para" onPick={day => { close(); void copyEntry(e, day); }} /></Popover>;
    }
    return (
      <Popover anchor={pop.anchor} width={250} onClose={close}>
        {pop.kind === 'more' ? (
          <MenuList title="Mais ações" items={[
            { icon: <FolderInput />, label: 'Mover para outro projeto', onClick: () => setPop({ kind: 'project', entryId: e.id, anchor: pop.anchor }) },
            { icon: <CalendarArrowUp />, label: 'Mudar o dia', onClick: () => setPop({ kind: 'move', entryId: e.id, anchor: pop.anchor }) },
            { icon: <CornerDownRight />, label: 'Continuar no próximo dia útil', onClick: () => { close(); setDraft({ day: nextWorkday(e.day), projectId: e.project_id, workIds: e.work_ids || [], partnerKeys: e.partner_keys || [] }); } },
            ...(canEdit ? [{ icon: <Layers />, label: 'BU/parceiro do registro…', hint: 'Vazio = vale o do projeto', onClick: () => setPop({ kind: 'partners', entryId: e.id, anchor: pop.anchor }) }] : []),
            { icon: <FolderKanban />, label: 'Abrir projeto', onClick: () => { close(); setDrawer(e.project_id); } },
            ...(projects.get(e.project_id)?.initiative_id ? [{ icon: <KanbanSquare />, label: 'Abrir kanban da iniciativa', onClick: () => { close(); openKanban(projects.get(e.project_id)!.initiative_id as string, (e.work_ids || [])[0] || null); } }] : []),
          ]} />
        ) : (
          <MenuList items={[
            { icon: <CalendarSearch />, label: 'Abrir detalhes', onClick: () => { close(); openDay(e.day, e.project_id); } },
            { icon: <Pencil />, label: 'Editar', onClick: () => { close(); window.setTimeout(() => (document.querySelector(`[data-entry="${e.id}"] .txt`) as HTMLElement | null)?.click(), 0); } },
            ...(canEdit ? [{ icon: <Copy />, label: 'Duplicar', hint: 'Escolha o dia da cópia', onClick: () => setPop({ kind: 'copy', entryId: e.id, anchor: pop.anchor }) }] : []),
            ...(canEdit ? [{ icon: <Link2 />, label: 'Vincular a Tarefa…', onClick: () => setPop({ kind: 'work', entryId: e.id, anchor: pop.anchor }) }] : []),
            { icon: <Trash2 />, label: 'Excluir', danger: true, onClick: () => { close(); void deleteEntry(e); } },
            { icon: <Ellipsis />, label: 'Mais ações', onClick: () => setPop({ kind: 'more', entryId: e.id, anchor: pop.anchor }) },
          ]} />
        )}
      </Popover>
    );
  };

  /* ---------- apresentação ---------- */
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setPresent(false); };
    document.addEventListener('fullscreenchange', onFs); return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const togglePresent = () => {
    const next = !present; setPresent(next);
    if (next && rootRef.current?.requestFullscreen) void rootRef.current.requestFullscreen().catch(() => undefined);
    if (!next && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    window.setTimeout(() => vp.fit(), 120);
  };

  if (loadError && !showDispatches) return <div className="cs-root" style={{ padding: 24, fontSize: 14 }}>{loadError} <button className="cs-btn" onClick={() => void reloadConfig()}>Tentar de novo</button></div>;

  const tipEntries = tip ? calendarEntries.filter(e => e.day === tip.day) : [];
  const tipByProject = tipEntries.reduce<Map<string, DailyEntry[]>>((m, e) => m.set(e.project_id, [...(m.get(e.project_id) || []), e]), new Map());
  const freshLabel = `B2C ${fresh.b2c ? brDate(fresh.b2c) : 'n/d'} · CRM ${fresh.crm ? brDate(fresh.crm) : 'n/d'}`;

  return (
    <div ref={rootRef} className={`cs-root${present ? ' dv-present' : ''}`} style={present ? { height: '100vh', display: 'flex', flexDirection: 'column' } : undefined}>
      <div className="cs-bar">
        <h2>Visão Daily</h2>
        <span className="cs-sep" />
        <span className="cs-stat" title="Emissões totais B2C no mês do calendário (originação)"><CreditCard /><b>{fmtInt(monthB2c)}</b><span className="lb">emissões B2C</span></span>
        <span className="cs-stat" title="Cartões gerados pelos disparos CRM no mês do calendário"><Send /><b>{fmtInt(monthCrm)}</b><span className="lb">CRM</span></span>
        <span className="cs-stat"><FolderKanban /><b>{monthStats.length}</b><span className="lb">projetos no mês</span></span>
        <span className="cs-stat"><Layers /><b>{monthFrentes}</b><span className="lb">frentes</span></span>
        <span className="cs-stat dv-hide-present" title="Última data com dado em cada fonte"><Database />{freshLabel}</span>
        <span className="cs-grow" />
        {cfg && !canEdit && <span className="cs-readonly">Somente leitura</span>}
        <label className="cs-search dv-hide-present"><Search size={14} /><input type="search" placeholder={showDispatches ? 'Buscar campanha, jornada ou activity' : 'Buscar projeto ou registro'}
          aria-label={showDispatches ? 'Buscar campanha, jornada ou activity' : 'Buscar projeto ou registro'}
          value={showDispatches ? dispatch.filters.search : filters.q}
          onChange={e => showDispatches ? dispatch.setSearch(e.target.value) : setFilters(f => ({ ...f, q: e.target.value }))} /></label>
        <span className="dv-hide-present"><BoardColorButton /></span>
        <button className="cs-btn" onClick={togglePresent}><Presentation />{present ? 'Sair da apresentação' : 'Apresentar'}</button>
        {canEdit && <button className="cs-btn pri dv-hide-present" onClick={e => openAdd(selected || today, e.currentTarget)}><Plus />Novo tópico</button>}
      </div>

      <div ref={vp.canvasRef} className={`cs-canvas${vp.panning ? ' panning' : ''}`} style={{ ...vp.gridStyle, ...(present ? { flex: 1 } : {}) }} {...vp.handlers}>
        <div ref={vp.stageRef} className="cs-stage dv-stage" style={{ transform: `translate(${Math.round(vp.view.x)}px,${Math.round(vp.view.y)}px) scale(${vp.view.z})` }}>
          <section className="dv-P dv-leg" style={{ ['--pacc' as string]: '#64748b' }} data-nopan data-mini="#94a3b8">
            <h5><FolderKanban />Projetos do mês
              <button className="dv-ib sm" style={{ marginLeft: 'auto' }} title="Configurar projetos, frentes, parceiros e tags" onClick={() => setConfig('project')}><Settings2 /></button>
            </h5>
            <div className="dv-hint">Clique isola · Shift+clique soma · número = dias com registro</div>
            {!cfg ? <div className="dv-empty">Carregando…</div> : !cfg.frentes.length ? (
              <div className="dv-empty">Ainda não há frentes. <button className="dv-link" onClick={() => setConfig('frente')}>Configurar frentes</button></div>
            ) : monthStats.length ? monthStats.map(s => {
              const pr = projects.get(s.projectId); if (!pr) return null;
              const on = filters.projects.includes(s.projectId), off = filters.projects.length > 0 && !on;
              const st = stale.get(s.projectId), idle = s.last <= today ? workdaysBetween(s.last, today) : 0;
              return (
                <button key={s.projectId} className={`dv-lg${on ? ' on' : off ? ' off' : ''}`} onMouseEnter={() => setHoverProject(s.projectId)} onMouseLeave={() => setHoverProject(null)}
                  onClick={e => setFilters(f => ({ ...f, projects: toggleIsolate(f.projects, s.projectId, e.shiftKey || e.ctrlKey || e.metaKey) }))}>
                  <span className="dv-sw" style={{ background: projectColor(s.projectId) }} />
                  <span style={{ minWidth: 0 }}><b>{pr.name}</b>
                    <span className="s">último registro {brDate(s.last)}{!st && idle > 3 ? ` · há ${idle} dias úteis` : ''}</span>
                    {st && <span className="dv-stale" title={`${st.active} Tarefa(s) em execução e nenhum registro há ${st.idle} dias úteis`}>parado há {st.idle} dias úteis</span>}
                  </span>
                  <span className="c">{s.days}d</span>
                </button>
              );
            }) : <div className="dv-empty">Nenhum registro neste mês.</div>}
            {staleOutside.length > 0 && <div className="dv-sec">Parados fora do mês</div>}
            {staleOutside.map(([id, st]) => (
              <button key={id} className="dv-lg" onClick={() => setDrawer(id)} title="Abrir projeto">
                <span className="dv-sw" style={{ background: projectColor(id) }} />
                <span style={{ minWidth: 0 }}><b>{projects.get(id)!.name}</b><span className="dv-stale">parado há {st.idle} dias úteis</span></span>
              </button>
            ))}
            {boards.length > 0 && <div className="dv-sec">Kanban por frente</div>}
            {boards.map(b => {
              const open = works.filter(w => w.initiative_id === b.id && !['concluida', 'cancelada'].includes(w.status)).length;
              return <button key={b.id} className="dv-lg" onClick={() => openKanban(b.id, null)} title={b.title}><KanbanSquare size={13} style={{ color: '#64748b', flex: 'none' }} /><b>{boardName(b)}</b><span className="c">{open}</span></button>;
            })}
            {cfg && cfg.frentes.length > 0 && <div className="dv-sec">Frentes</div>}
            {cfg?.frentes.filter(f => !f.archived).map(f => {
              const n = new Set(monthStats.filter(s => projects.get(s.projectId)?.frente_key === f.key).map(s => s.projectId)).size;
              const on = filters.frentes.includes(f.key), off = filters.frentes.length > 0 && !on;
              return (
                <button key={f.key} className={`dv-lg${on ? ' on' : off ? ' off' : ''}`} onClick={e => setFilters(x => ({ ...x, frentes: toggleIsolate(x.frentes, f.key, e.shiftKey || e.ctrlKey || e.metaKey) }))}>
                  <span className="dv-sw" style={{ background: f.color, borderRadius: 999 }} /><b>{f.name}</b><span className="c">{n} proj.</span>
                </button>
              );
            })}
          </section>

          <div ref={calRef}>
            <DailyCalendar y={ym.y} m={ym.m} today={today} selected={showDispatches ? dispatch.chosenDay : selected} entries={calendarEntries} projects={projects}
              partners={cfg?.partners || []} partnerFilter={filters.partners} b2c={b2c} crm={crm} mode={prefs.mode} compact={prefs.compact} hoverProject={hoverProject} pin={pin}
              dispatch={showDispatches ? dispatch : undefined}
              onMonth={delta => { if (showDispatches) dispatch.moveMonth(delta === 'today' ? today : ''); moveMonth(delta); }} onMode={mode => setPrefs(p => ({ ...p, mode }))}
              onSelectDay={day => { if (showDispatches) dispatch.chooseDay(day); else { setPin(null); goToDay(day); } }} onAddDay={canEdit ? openAdd : undefined} onTopic={openDay} onHoverProject={setHoverProject}
              onHoverDay={(day, e) => { if (!dragging.current) setTip(day && e ? { day, x: toLocalPx(e.clientX), y: toLocalPx(e.clientY) } : null); }}
              canDrag={canEdit} dropDay={dropDay} onDragOverDay={overDay} onDropDay={dropOnDay} onDragEnd={endDrag}
              onDragBar={(pid, day, e) => startDrag(calendarEntries.filter(x => x.day === day && x.project_id === pid).map(x => x.id), day, e)} />
          </div>

          <div style={{ height: calHeight, display: 'flex' }}>
            <DailyEntries dispatch={showDispatches ? dispatch : undefined} groups={groups} group={prefs.group} sort={prefs.sort} view={prefs.view} filters={filters} shown={listEntries.length} total={inList.length}
              monthsLoaded={listMonths} prevMonth={prevMonth} isCollapsed={k => (collapsed[k] !== undefined ? collapsed[k] : allCollapsed)} today={today} canEdit={canEdit} draft={draft}
              projects={projects} frentes={frentes} partners={partners} tags={tags} people={people} b2c={b2c} filterLabels={filterLabels} campaigns={campaigns}
              scrollToDay={scrollTo?.day || null} flashKey={scrollTo?.key || 0}
              onView={view => setPrefs(p => ({ ...p, view }))} onFilterPop={(key, el) => setPop({ kind: 'filter', key, anchor: anchorOf(el) })}
              onRemoveFilter={(key, v) => setFilters(f => ({ ...f, [key]: f[key].filter(x => x !== v) }))} onClear={() => setFilters(emptyDailyFilters())}
              onSortPop={el => setPop({ kind: 'sort', anchor: anchorOf(el) })} onGroupPop={el => setPop({ kind: 'group', anchor: anchorOf(el) })}
              onToggle={k => setCollapsed(c => ({ ...c, [k]: !(c[k] !== undefined ? c[k] : allCollapsed) }))}
              onAll={c => { setAllCollapsed(c); setCollapsed({}); }} onMore={() => prevMonth && setListMonths(m => [...m, prevMonth])}
              onAdd={openAdd} onDraftDayChange={day => setDraft(current => current && { ...current, day })} onDraftSave={text => draft && void createEntry(draft, text)} onDraftCancel={() => setDraft(null)}
              onEditBody={(e, text) => void patchEntry(e, { body: text }, 'Registro atualizado')}
              onProjectPop={(e, el) => setPop({ kind: 'project', entryId: e.id, anchor: anchorOf(el) })}
              onTagPop={(e, el) => setPop({ kind: 'tag', entryId: e.id, anchor: anchorOf(el) })}
              onRemoveTag={(e, k) => void patchEntry(e, { tag_keys: e.tag_keys.filter(x => x !== k) }, 'Tag removida')}
              onPeoplePop={(e, el) => setPop({ kind: 'people', entryId: e.id, anchor: anchorOf(el) })}
              onMenu={(e, el) => setPop({ kind: 'menu', entryId: e.id, anchor: anchorOf(el) })}
              onContinue={e => setDraft({ day: nextWorkday(e.day), projectId: e.project_id, workIds: e.work_ids || [], partnerKeys: e.partner_keys || [] })}
              onOpenProject={setDrawer} onHoverProject={setHoverProject}
              pin={pin} onPin={pinTopic} works={worksById} onOpenWork={w => setTaskOpen(w.id)}
              onWorkPop={(e, el) => setPop({ kind: 'work', entryId: e.id, anchor: anchorOf(el) })}
              dropDay={dropDay} onDragEntry={(e, ev) => startDrag([e.id], e.day, ev)} onDragOverDay={overDay} onDropDay={dropOnDay} onDragEnd={endDrag} />
          </div>
        </div>
        <BoardZoomBar vp={vp} showMini={prefs.mini} onToggleMini={() => setPrefs(p => ({ ...p, mini: !p.mini }))}>
          <button className={`cs-zb${prefs.compact ? ' on' : ''}`} title="Células mais baixas" onClick={() => setPrefs(p => ({ ...p, compact: !p.compact }))}><Rows3 />Compacto</button>
        </BoardZoomBar>
        {prefs.mini && !present && <BoardMiniMap vp={vp} mini={mini} />}
      </div>

      {tip && tipByProject.size > 0 && (
        <div className="dv-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <div className="h">{WEEKDAYS[weekday(tip.day)]}, {brDate(tip.day)} · {tipByProject.size} {tipByProject.size === 1 ? 'projeto' : 'projetos'}</div>
          {[...tipByProject.entries()].map(([pid, list]) => (
            <div key={pid}>
              <div className="p"><span className="dv-sw" style={{ background: projectColor(pid) }} />{projects.get(pid)?.name}</div>
              {list.map(e => <div key={e.id} className="e">{e.body}</div>)}
            </div>
          ))}
        </div>
      )}
      {renderPop()}
      {drawer && projects.get(drawer) && cfg && (
        <DailyProjectDrawer project={projects.get(drawer)!} frentes={cfg.frentes} partners={cfg.partners} people={people} canEdit={canEdit} refreshKey={drawerKey}
          onSave={body => saveProjectProps(projects.get(drawer)!, body)} onClose={() => setDrawer(null)}
          onAddToday={() => { setDraft({ day: today, projectId: drawer }); setDrawer(null); }}
          onOpenWiki={note => window.open(`${window.location.pathname}?view=learning&section=vault&wiki_path=${encodeURIComponent(note)}`, '_blank', 'noopener')} />
      )}
      {dayModal && cfg && (
        <DailyDayModal day={dayModal.day} focusProject={dayModal.projectId} today={today} entries={all.filter(e => e.day === dayModal.day || entryVisible(e, ctx, true))}
          projects={projects} frentes={frentes} partners={partners} tags={tags} people={people} works={worksById} initiatives={initiatives} stale={stale}
          b2c={b2c.get(dayModal.day)} crm={crm.get(dayModal.day) || []} canEdit={canEdit}
          onClose={closeDay} onDay={openDay} onFocus={pid => setPin({ day: dayModal.day, projectId: pid })}
          onKanban={openKanban} onOpenProject={id => setDrawer(id)}
          onLinkWork={(e, el) => setPop({ kind: 'work', entryId: e.id, anchor: anchorOf(el) })} onCreateWork={(e, el) => setPop({ kind: 'create', entryId: e.id, parentId: null, anchor: anchorOf(el) })}  onOpenTask={id => setTaskOpen(id)} onCheckWork={wk => saveWorkFromBoard(wk, { status: 'concluida' }).catch(fail)} onAddEntry={(d, el) => openAdd(d, el)}/>
      )}
      {kanban && (
        <DailyKanbanModal boards={boards.some(b => b.id === kanban.boardId) ? boards : [...boards, ...initiativeList.filter(i => i.id === kanban.boardId)]}
          boardId={kanban.boardId} focusWorkId={kanban.focusWorkId} works={works} mentions={mentions} projects={projects} partners={cfg?.partners || []} today={today} canEdit={canEdit}
          onBoard={id => setKanban({ boardId: id, focusWorkId: null })} onClose={() => { setKanban(null); void reloadWorks(); }} onSave={saveWorkFromBoard}
          onOpenDay={(day, pid) => { setKanban(null); openDay(day, pid); }} onOpenTask={id => setTaskOpen(id)} />
      )}
      {taskOpen && <TaskModal taskId={taskOpen} onClose={() => setTaskOpen(null)} onChanged={() => void reloadWorks()}
        onOpenDay={(day, pid) => { setTaskOpen(null); setKanban(null); openDay(day, pid); }} />}
      {config && cfg && (
        <DailyConfigModal tab={config} projects={cfg.projects} frentes={cfg.frentes} partners={cfg.partners} tags={cfg.tags} canEdit={canEdit}
          onTab={setConfig} onClose={() => setConfig(null)} onSaveProject={saveProjectProps} onMerge={merge}
          onSaveOption={async (kind, key, body) => { await saveOpt(kind, key, body); }}
          people={cfg.people.filter(p => !p.archived)} onSavePerson={savePersonProps} onLinkPerson={linkPerson} />
      )}
      {toast && <div className="cs-toast">{toast.text}{toast.undo && <button onClick={() => void toast.undo?.()}>Desfazer</button>}</div>}
    </div>
  );
}

function nextMonthKey(key: string): string { const [y, m] = key.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; }

/** Janelinha de criar card ou Sub Tarefa a partir do registro (no lugar da caixa de texto do navegador). */
function CreateFromEntry({ suggestion, what, where, onCancel, onCreate }: { suggestion: string; what: string; where: string; onCancel: () => void; onCreate: (title: string) => void }) {
  const [title, setTitle] = useState(suggestion);
  const ok = title.trim().length >= 5;
  return (
    <form style={{ padding: 12, display: 'grid', gap: 8 }} onSubmit={ev => { ev.preventDefault(); if (ok) onCreate(title.trim()); }}>
      <b style={{ fontSize: 13 }}>Criar {what}</b>
      <input autoFocus value={title} maxLength={180} onChange={ev => setTitle(ev.target.value)} aria-label="Título" onFocus={ev => ev.currentTarget.select()} />
      {where && <span style={{ fontSize: 11.5, color: '#64748b' }}>Vai para {where}, já vinculado ao registro</span>}
      {!ok && <span style={{ fontSize: 11.5, color: '#b45309' }}>O título precisa de pelo menos 5 letras.</span>}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button type="button" className="cs-btn" onClick={onCancel}>Cancelar</button>
        <button className="cs-btn pri" disabled={!ok}>Criar e vincular</button>
      </div>
    </form>
  );
}
