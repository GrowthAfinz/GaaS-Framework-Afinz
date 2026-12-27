import { describe, expect, it } from 'vitest';
import { EMOJIS, LINE_ICONS, letterIcon, lineIcon, matchWords, parseIcon, typedEmoji } from './pageIcons';
import { renewDefaults, taskPageDefs, taskScopePage } from './tasksAdapter';
import type { NotionPage } from '../types/notion';

describe('ícone de página', () => {
  it('lê emoji, ícone, letra e imagem', () => {
    expect(parseIcon('🧑‍💻')).toEqual({ kind: 'emoji', value: '🧑‍💻' });
    expect(parseIcon(lineIcon('board', '#0e7490'))).toMatchObject({ kind: 'line', name: 'board', color: '#0e7490' });
    expect(parseIcon(letterIcon('#0284c7', 'aquisição'))).toEqual({ kind: 'letter', color: '#0284c7', letter: 'A' });
    expect(parseIcon('data:image/png;base64,AAAA').kind).toBe('image');
  });
  it('não mostra código cru nem aceita endereço externo', () => {
    for (const v of ['', undefined, 'i:naoexiste', 'sq:vermelho:A', 'https://exemplo.com/x.png', 'data:text/html,x']) expect(parseIcon(v).kind).toBe('none');
  });
  it('acha por palavra sem acento e reconhece emoji colado', () => {
    expect(EMOJIS.filter(e => matchWords(e.words, 'Cartão')).map(e => e.emoji)).toContain('💳');
    expect(LINE_ICONS.filter(i => matchWords(i.words, 'jornada')).map(i => i.name)).toEqual(['route']);
    expect(typedEmoji(' 🦜 ')).toBe('🦜');
    expect(typedEmoji('🇧🇷')).toBe('🇧🇷');
    expect(typedEmoji('foguete')).toBe('');
    expect(typedEmoji('12')).toBe('');
  });
  it('não repete emoji nem nome de ícone', () => {
    expect(new Set(EMOJIS.map(e => e.emoji)).size).toBe(EMOJIS.length);
    expect(new Set(LINE_ICONS.map(i => i.name)).size).toBe(LINE_ICONS.length);
  });
});

describe('páginas de frente', () => {
  const def = taskPageDefs([{ key: 'aq', name: 'Aquisição', color: '#0284c7', archived: false}])[0];
  const stored = (p: Partial<NotionPage>) => ({ id: def.id, parentId: null, createdAt: '', updatedAt: '', blockIds: [], title: 'Tarefas | Aquisição', icon: '🚀', ...p }) as NotionPage;
  it('nasce com a letra na cor da frente', () => expect(def).toMatchObject({ title: 'Aquisição', icon: 'sq:#0284c7:A' }));
  it('troca só o padrão antigo', () => expect(taskScopePage(def, stored({}))).toMatchObject({ title: 'Aquisição', icon: 'sq:#0284c7:A' }));
  it('preserva o que o time escolheu', () => {
    expect(taskScopePage(def, stored({ iconSet: true }))).toMatchObject({ icon: '🚀' });
    expect(taskScopePage(def, stored({ icon: '🌵', title: 'Nossa aquisição' }))).toMatchObject({ icon: '🌵', title: 'Nossa aquisição' });
    expect(taskScopePage(def, stored({ icon: '', iconSet: true })).icon).toBe('');
  });
  it('renewDefaults não mexe em página sem o padrão antigo', () => {
    const p = stored({ title: 'Minha', icon: '🌵' });
    expect(renewDefaults(p, { title: 'Quadro', icon: 'i:board' }, ['x'], '✅')).toEqual(p);
  });
});
