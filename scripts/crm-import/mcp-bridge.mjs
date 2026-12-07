import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveProject } from './common.mjs';
// expectedProjectId is the project the host connector is about to query. It must match the
// executor's mailbox and every request; the bridge never retargets SQL to another project.
export async function nextRequest(out, expectedProjectId) {
  const expected=resolveProject(expectedProjectId);
  let dir,active;
  try{active=JSON.parse(await fs.readFile(path.join(out,'mcp-active.json'),'utf8'));dir=active.directory;}catch(error){if(error.code==='ENOENT')return null;throw error;}
  if(active.projectId!==expected)throw new Error('Mailbox belongs to another Supabase project');
  if(!path.resolve(dir).startsWith(path.resolve(out)+path.sep))throw new Error('Invalid MCP mailbox directory');
  let files;
  try { files = await fs.readdir(dir); } catch (error) { if(error.code==='ENOENT') return null; throw error; }
  for (const name of files.filter(f => f.endsWith('.request.json')).sort()) {
    const response = name.replace('.request.json', '.response.json');
    if (files.includes(response)) continue;
    const request = JSON.parse(await fs.readFile(path.join(dir,name),'utf8'));
    if(request.projectId!==expected) throw new Error('Unexpected Supabase project');
    return { ...request, responsePath: path.join(dir,response).replaceAll('\\','/') };
  }
  return null;
}
