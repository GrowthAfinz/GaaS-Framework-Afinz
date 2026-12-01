const modes = {
  briefings: 'briefings',
  strategy: 'plano',
  reviews: 'revisoes',
  library: 'biblioteca',
  template: 'template',
  topo: 'topo',
  prompt: 'prompt',
} as const;

const fronts = {
  acquisition: 'aquisicao',
  lifecycle: 'ciclo',
  monetization: 'rentabilizacao',
} as const;

export type PlanLink = {
  mode: keyof typeof modes;
  front?: keyof typeof fronts;
  partner?: string;
  product?: string;
  ruler?: string;
  email?: string;
  section?: 'ficha' | 'reguas' | 'beneficios';
};

export function slugify(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function fromSlug<T extends string>(values: Record<T, string>, slug: string | null): T | undefined {
  return (Object.keys(values) as T[]).find((key) => values[key] === slug);
}

const fields = { partner: 'parceiro', product: 'produto', ruler: 'regua' } as const;

export function parsePlanLink(search: string): PlanLink {
  const params = new URLSearchParams(search);
  const mode = params.get('view') === 'comunicacoes-plano' ? 'strategy' : fromSlug(modes, params.get('fabrica')) ?? 'briefings';
  const result: PlanLink = { mode };
  if (mode !== 'strategy') return result;

  const front = fromSlug(fronts, params.get('frente'));
  if (front) result.front = front;
  for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
    const slug = slugify(params.get(fields[field]) ?? '');
    if (slug) result[field] = slug;
  }
  const email = params.get('email')?.trim();
  if (email) result.email = email;
  const section = params.get('secao');
  if (section === 'ficha' || section === 'reguas' || section === 'beneficios') result.section = section;
  return result;
}

export function buildPlanLink(state: PlanLink, search = ''): string {
  const params = new URLSearchParams(search);
  if (state.mode === 'strategy') {
    params.set('view', 'comunicacoes-plano');
    params.delete('fabrica');
  } else {
    if (!params.has('view') || params.get('view') === 'comunicacoes-plano') params.set('view', 'comunicacoes-email-dinamico');
    params.set('fabrica', modes[state.mode]);
  }
  for (const field of ['frente', ...Object.values(fields), 'email', 'secao']) params.delete(field);
  if (state.mode === 'strategy') {
    if (state.front) params.set('frente', fronts[state.front]);
    for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
      const slug = slugify(state[field] ?? '');
      if (slug) params.set(fields[field], slug);
    }
    if (state.section) params.set('secao', state.section);
    if (state.email?.trim()) params.set('email', state.email.trim());
  }
  return `?${params}`;
}
