import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';

vi.mock('../../../services/supabaseClient', () => ({ supabase: {} }));

import { buildPrivateSkillZip, parsePrivateSkillFiles, parsePrivateWikiSkill } from './privateWikiSkills';

const note = [
  '# Skill interna de exemplo',
  '<!-- gaas-skill-file: SKILL.md -->',
  '~~~~',
  '---',
  'name: exemplo',
  '---',
  'Instruções de exemplo.',
  '```',
  'comando',
  '```',
  '~~~~',
  '<!-- gaas-skill-file-end -->',
  '<!-- gaas-skill-file: references/fluxo.md -->',
  '~~~~~',
  'Um exemplo de cerca ~~~~',
  '~~~~~',
  '<!-- gaas-skill-file-end -->',
].join('\n');

const row = {
  relative_path: '09-Inteligencia-IA/Skills/Skill-exemplo.md',
  content_markdown: note,
  content_hash: 'fixture',
  frontmatter: {
    skill_distribution: 'wiki-private', skill_id: 'exemplo', skill_version: 'snapshot-2026-12-27',
    skill_description: 'Exemplo sintético.', skill_process: ['Produto'], skill_agents: ['codex'], skill_file_count: 2,
  },
};

describe('skills internas da Wiki', () => {
  it('reconstrói todos os arquivos do pacote sem perder cercas internas', () => {
    const skill = parsePrivateWikiSkill(row);
    const zip = unzipSync(buildPrivateSkillZip(skill.id, skill.privateFiles));
    expect(Object.keys(zip)).toEqual(['exemplo/SKILL.md', 'exemplo/references/fluxo.md']);
    expect(strFromU8(zip['exemplo/SKILL.md'])).toContain('```\ncomando\n```\n');
    expect(strFromU8(zip['exemplo/references/fluxo.md'])).toBe('Um exemplo de cerca ~~~~\n');
  });

  it('normaliza CRLF de forma compatível com exportação no Windows', () => {
    expect(parsePrivateSkillFiles(note.replace(/\n/g, '\r\n'))).toEqual(parsePrivateSkillFiles(note));
  });

  it('recusa caminho fora do pacote, identificação divergente e pacote truncado', () => {
    expect(() => parsePrivateSkillFiles(note.replace('references/fluxo.md', '../fluxo.md'))).toThrow('Arquivo inválido');
    expect(() => parsePrivateWikiSkill({ ...row, relative_path: 'outro.md' })).toThrow('Identidade inválida');
    expect(() => parsePrivateWikiSkill({ ...row, frontmatter: { ...row.frontmatter, skill_file_count: 3 } })).toThrow('Quantidade');
    expect(() => parsePrivateSkillFiles(note.replace(/<!-- gaas-skill-file-end -->$/, ''))).toThrow('incompleto');
  });
});
