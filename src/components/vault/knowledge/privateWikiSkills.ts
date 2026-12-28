import { strToU8, zipSync } from 'fflate';
import { supabase } from '../../../services/supabaseClient';

interface WikiSkillNote {
  relative_path: string;
  content_markdown: string;
  frontmatter: Record<string, unknown>;
  content_hash: string;
}

export interface PrivateWikiSkill {
  id: string;
  name: string;
  description: string;
  kind: 'owned';
  process: string[];
  agents: string[];
  version: string;
  origin: string;
  license: string;
  source_url: string;
  wiki_path: string;
  note: string;
  last_validated: null;
  entry_tokens: number;
  suggested_context_tokens: number;
  privateFiles: Record<string, string>;
}

const distribution = 'wiki-private';
const fileMarker = /^<!-- gaas-skill-file: (.+) -->$/;
const endMarker = '<!-- gaas-skill-file-end -->';
const skillId = /^[a-z0-9][a-z0-9_-]*$/;

function validFilePath(value: string): boolean {
  return /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(value)
    && !value.split('/').some(part => part === '.' || part === '..' || part.startsWith('.env'));
}

export function parsePrivateSkillFiles(markdown: string): Record<string, string> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const files: Record<string, string> = Object.create(null);
  for (let i = 0; i < lines.length; i++) {
    const match = fileMarker.exec(lines[i]);
    if (!match) continue;
    const path = match[1];
    const fence = lines[++i];
    if (!validFilePath(path) || Object.prototype.hasOwnProperty.call(files, path) || !/^~{4,}$/.test(fence || '')) {
      throw new Error('Arquivo inválido no pacote interno.');
    }
    const start = ++i;
    while (i < lines.length && lines[i] !== fence) i++;
    if (i === lines.length || lines[i + 1] !== endMarker) {
      throw new Error('Pacote interno incompleto.');
    }
    files[path] = lines.slice(start, i).join('\n') + '\n';
    i++;
  }
  if (!files['SKILL.md']) throw new Error('SKILL.md ausente no pacote interno.');
  return files;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

export function parsePrivateWikiSkill(row: WikiSkillNote): PrivateWikiSkill {
  const fm = row.frontmatter;
  const id = String(fm.skill_id || '');
  if (fm.skill_distribution !== distribution || !skillId.test(id) || row.relative_path !== `09-Inteligencia-IA/Skills/Skill-${id}.md`) {
    throw new Error('Identidade inválida da skill interna.');
  }
  const files = parsePrivateSkillFiles(row.content_markdown);
  if (Object.keys(files).length !== Number(fm.skill_file_count)) throw new Error('Quantidade de arquivos divergente.');
  const process = stringArray(fm.skill_process);
  const agents = stringArray(fm.skill_agents);
  const version = String(fm.skill_version || '');
  if (!process.length || !agents.length || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version) || typeof fm.skill_description !== 'string') {
    throw new Error('Metadados incompletos da skill interna.');
  }
  return {
    id, name: id, description: fm.skill_description, kind: 'owned', process, agents, version,
    origin: 'Wiki Growth autenticada', license: 'Uso interno do time autorizado', source_url: '',
    wiki_path: row.relative_path, note: row.relative_path, last_validated: null,
    entry_tokens: Math.ceil(files['SKILL.md'].length / 4),
    suggested_context_tokens: Math.ceil(Object.entries(files).filter(([path]) => path.endsWith('.md')).reduce((sum, [, content]) => sum + content.length, 0) / 4),
    privateFiles: files,
  };
}

export async function listPrivateWikiSkills(): Promise<{ skills: PrivateWikiSkill[]; invalid: number }> {
  // The same authenticated RLS as reading the Wiki applies; no package is fetched from public Pages.
  const { data, error } = await supabase.from('gaas_vault_notes')
    .select('relative_path,content_markdown,frontmatter,content_hash')
    .eq('vault_key', 'afinz-crm-midia')
    .eq('frontmatter->>skill_distribution', distribution)
    .is('deleted_at', null)
    .order('relative_path');
  if (error) throw new Error('Não foi possível carregar as skills internas da Wiki.');
  const skills: PrivateWikiSkill[] = [];
  let invalid = 0;
  for (const row of data || []) {
    try { skills.push(parsePrivateWikiSkill(row as WikiSkillNote)); }
    catch { invalid++; }
  }
  return { skills, invalid };
}

export function buildPrivateSkillZip(id: string, files: Record<string, string>): Uint8Array {
  if (!skillId.test(id) || !files['SKILL.md']) throw new Error('Pacote inválido.');
  const entries = Object.entries(files).map(([path, content]) => {
    if (!validFilePath(path)) throw new Error('Caminho de arquivo inválido.');
    return [`${id}/${path}`, strToU8(content)] as const;
  });
  return zipSync(Object.fromEntries(entries));
}

export function downloadPrivateSkill(skill: Pick<PrivateWikiSkill, 'id' | 'version' | 'privateFiles'>): void {
  const bytes = buildPrivateSkillZip(skill.id, skill.privateFiles);
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${skill.id}-${skill.version}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
