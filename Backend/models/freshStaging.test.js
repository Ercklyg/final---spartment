import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('fresh staging applies the complete post-snapshot migration chain without importing operational records',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema extensions; create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
      create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id));
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
      create function auth.role() returns text language sql as $$select current_setting('request.jwt.role',true)$$;
      create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
      grant usage on schema auth,storage to anon,authenticated;
      grant execute on all functions in schema auth to anon,authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
      grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql as $$select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1]$$;`);
    await db.exec(await readFile(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
    const directory=new URL('../supabase/migrations/',import.meta.url);
    const files=(await readdir(directory)).filter(name=>/^\d{12}_.+\.sql$/.test(name)&&name.slice(0,12)>'202609140003').sort();
    for(const file of files){
      try {await db.exec(await readFile(new URL(file,directory),'utf8'));}
      catch(error){throw new Error('Fresh migration failed: '+file,{cause:error});}
    }
    assert.ok(files.includes('202612090001_system_revisions.sql'));
    assert.ok(files.includes('202612090002_payment_risk_boundaries.sql'));
    for(const table of ['profiles','tenant_assignments','rooms','leases','bills','payments'])
      assert.equal((await db.query(`select count(*)::int total from public.${table}`)).rows[0].total,0,table);
    assert.equal((await db.query("select public from storage.buckets where id='maintenance-attachments'")).rows[0].public,false);
    const missing=(await db.query("select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity")).rows;
    assert.deepEqual(missing,[]);
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from public.forecast_payment_history()'),/permission denied/);
  } finally {await db.close();}
});
