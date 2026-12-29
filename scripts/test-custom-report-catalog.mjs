import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(new URL('../supabase/migrations/20261229181640_gaas_custom_reports_catalog.sql', import.meta.url), 'utf8');
const admin = '11111111-1111-4111-8111-111111111111';
const member = '22222222-2222-4222-8222-222222222222';
const outsider = '33333333-3333-4333-8333-333333333333';
const task = '44444444-4444-4444-8444-444444444444';
const mission = '55555555-5555-4555-8555-555555555555';

test('catalog reservation, access, publication and immutability', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema gaas_security; create schema storage;
      create table auth.users(id uuid primary key); insert into auth.users values ('${admin}'),('${member}'),('${outsider}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function gaas_security.is_approved_member() returns boolean language sql stable as $$select auth.uid() in ('${admin}'::uuid,'${member}'::uuid)$$;
      create function public.gaas_vault_is_admin() returns boolean language sql stable as $$select auth.uid()='${admin}'::uuid$$;
      create table public.growth_development_tasks(id uuid primary key); insert into public.growth_development_tasks values('${task}');
      create table public.growth_ai_missions(id uuid primary key,task_id uuid); insert into public.growth_ai_missions values('${mission}','${task}');
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text,metadata jsonb,primary key(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema auth,gaas_security,storage to authenticated,anon;
      grant select,insert,update,delete on storage.objects to authenticated,anon;
      create policy legacy_permissive on storage.objects for all to authenticated,anon using(true) with check(true);`);
    await db.exec(migration);
    const role = async (name, id = '') => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec('set role ' + name);
    };
    const begin = async (sha = 'a'.repeat(64), source = 'Synthetic source', taskId = task) => (await db.query(
      `select public.gaas_custom_report_begin('synthetic-report','Synthetic report','monetization','2026-01-01','2026-01-31','2026-02-02','example.xlsx',123,$1,$2,$3,$4) as v`, [sha, source, taskId, mission])).rows[0].v;
    const publish = async id => (await db.query('select public.gaas_custom_report_publish($1) as v', [id])).rows[0].v;
    const files = async () => (await db.query("select name from storage.objects where bucket_id='gaas-personalized-reports'")).rows;
    const upload = path => db.query("insert into storage.objects values('gaas-personalized-reports',$1,'{\"size\":123}')", [path]);
    await role('authenticated', member);
    await assert.rejects(begin(), /custom_report_access_denied/);
    await role('authenticated', admin);
    const v = await begin();
    assert.equal(v.status, 'draft');
    assert.equal((await begin()).id, v.id);
    await assert.rejects(begin('a'.repeat(64), 'Changed source'), /custom_report_replay_conflict/);
    await assert.rejects(begin('b'.repeat(64), 'Synthetic source', outsider), /custom_report_mission_task_mismatch/);
    await assert.rejects(publish(v.id), /custom_report_file_unverified/);
    await assert.rejects(upload('unreserved.xlsx'), /row-level security/);
    await role('authenticated', member);
    await assert.rejects(upload(v.storage_path), /row-level security/);
    await role('authenticated', admin);
    await upload(v.storage_path);
    await role('authenticated', member);
    assert.equal((await files()).length, 0);
    assert.equal((await db.query('select * from public.gaas_custom_report_versions')).rows.length, 0);
    await role('authenticated', admin);
    const published = await publish(v.id);
    assert.equal(published.status, 'available');
    assert.equal((await publish(v.id)).id, v.id);
    assert.equal((await db.query("delete from storage.objects where bucket_id='gaas-personalized-reports'")).affectedRows, 0);
    assert.equal((await db.query("update storage.objects set metadata='{}' where bucket_id='gaas-personalized-reports'")).affectedRows, 0);
    assert.equal((await files()).length, 1);
    assert.equal((await begin('b'.repeat(64))).version, 2);
    await role('authenticated', member);
    assert.equal((await files()).length, 1);
    assert.equal((await db.query('select * from public.gaas_custom_report_versions')).rows.length, 1);
    await role('authenticated', outsider);
    assert.equal((await files()).length, 0);
    await role('anon');
    assert.equal((await files()).length, 0);
  } finally { await db.close(); }
});
